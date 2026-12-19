import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import type { ReaderWebState } from '../../src/contracts/backend'

const state = vi.hoisted(() => ({
  proxyAttempts: 0,
  proxyFailRemaining: 0,
  partitionFailures: {} as Record<string, number>,
  partitionAttempts: {} as Record<string, number>,
  partitionApplied: [] as Array<{ partition: string; config: Record<string, unknown> }>,
  loadedUrls: [] as string[],
  addChildViewCalls: 0,
  sent: [] as Array<{ channel: string; state: ReaderWebState }>,
}))

vi.mock('electron', () => {
  class WebContentsView {
    setVisible = vi.fn()
    setBounds = vi.fn()
    webContents = Object.assign(new EventEmitter(), {
      isDestroyed: () => false,
      getURL: () => state.loadedUrls.at(-1) ?? '',
      getTitle: () => 'Article',
      setWindowOpenHandler: vi.fn(),
      setAudioMuted: vi.fn(),
      navigationHistory: { canGoBack: () => false, canGoForward: () => false },
      loadURL: vi.fn(async (url: string) => { state.loadedUrls.push(url) }),
      reload: vi.fn(),
      close: vi.fn(),
      stopFindInPage: vi.fn(),
    })
  }
  return {
    WebContentsView,
    app: { getPath: () => '' },
    nativeTheme: { shouldUseDarkColors: false },
    safeStorage: { isEncryptionAvailable: () => false },
    Notification: class { static isSupported() { return false } },
    session: {
      fromPartition: (partition: string) => ({
        setProxy: async (config: Record<string, unknown>) => {
          if (partition === 'persist:reader-web') {
            state.proxyAttempts += 1
            if (state.proxyFailRemaining > 0) {
              state.proxyFailRemaining -= 1
              throw new Error('reader setProxy failed')
            }
            return
          }
          state.partitionAttempts[partition] = (state.partitionAttempts[partition] ?? 0) + 1
          const remaining = state.partitionFailures[partition] ?? 0
          if (remaining > 0) {
            state.partitionFailures[partition] = remaining - 1
            throw new Error('backend setProxy failed')
          }
          state.partitionApplied.push({ partition, config })
        },
        closeAllConnections: async () => {},
      }),
    },
  }
})

const { createReaderWebController } = await import('../../electron/reader-webview')
const { applyBackendProxyConfig } = await import('../../electron/backend/net-client')
const { applyUpdaterProxyConfig } = await import('../../electron/updater-service')

const bounds = { x: 0, y: 0, width: 800, height: 600 }
const proxyUrl = 'http://127.0.0.1:7890'

function fixture() {
  const win = {
    isDestroyed: () => false,
    contentView: { addChildView: vi.fn(() => { state.addChildViewCalls += 1 }) },
    webContents: {
      isDestroyed: () => false,
      send: (channel: string, payload: ReaderWebState) => { state.sent.push({ channel, state: payload }) },
    },
  }
  return createReaderWebController(() => win as unknown as Electron.BrowserWindow)
}

describe('R27 W2 · E-01/C-02 代理失败 fail-closed 与缓存顺序', () => {
  it('原貌阅读代理失败重试一次后上报 proxy-failed 并拒绝打开，恢复后 reload 可重新打开', async () => {
    state.proxyAttempts = 0
    state.proxyFailRemaining = 2
    state.loadedUrls = []
    state.addChildViewCalls = 0
    state.sent = []
    const reader = fixture()
    await reader.applyProxy(proxyUrl)
    expect(state.proxyAttempts).toBe(2)
    expect(state.sent.at(-1)?.state.error).toBe('proxy-failed')

    const blocked = await reader.open('https://example.org/article', bounds)
    expect(blocked.error).toBe('proxy-failed')
    expect(state.addChildViewCalls).toBe(0)
    expect(state.loadedUrls).toEqual([])

    // 失败后不提前缓存同值：再次 applyProxy 仍会真正重试（首次失败 + 重试成功）。
    state.proxyFailRemaining = 1
    await reader.applyProxy(proxyUrl)
    expect(state.proxyAttempts).toBe(4)
    expect(state.sent.at(-1)?.state.error).toBeUndefined()

    // 成功后再调用同值不重复 setProxy。
    await reader.applyProxy(proxyUrl)
    expect(state.proxyAttempts).toBe(4)

    // 新的失败场景验证 reload 的恢复路径。
    const reader2 = fixture()
    state.proxyFailRemaining = 2
    await reader2.applyProxy(proxyUrl)
    state.loadedUrls = []
    await reader2.open('https://example.org/retry', bounds)
    expect(state.loadedUrls).toEqual([])
    state.proxyFailRemaining = 0
    expect(reader2.reload()).toBe(true)
    await vi.waitFor(() => expect(state.loadedUrls).toContain('https://example.org/retry'))
    expect(state.sent.at(-1)?.state.error).toBeUndefined()
  })

  it('C-02 后端代理 setProxy 成功后才写缓存并重试一次', async () => {
    vi.stubEnv('VITEST', '')
    try {
      state.partitionAttempts = {}
      state.partitionFailures = { 'glassnews-net': 2 }
      state.partitionApplied = []
      await applyBackendProxyConfig(proxyUrl)
      expect(state.partitionAttempts['glassnews-net']).toBe(2)
      expect(state.partitionApplied.filter((entry) => entry.partition === 'glassnews-net')).toEqual([])
      // 失败不提前缓存：下一次仍会真正尝试并成功。
      await applyBackendProxyConfig(proxyUrl)
      expect(state.partitionAttempts['glassnews-net']).toBe(3)
      expect(state.partitionApplied.filter((entry) => entry.partition === 'glassnews-net').at(-1)).toMatchObject({
        partition: 'glassnews-net',
        config: { mode: 'fixed_servers', proxyRules: proxyUrl, proxyBypassRules: '<local>' },
      })
      // 成功后同值早退。
      await applyBackendProxyConfig(proxyUrl)
      expect(state.partitionAttempts['glassnews-net']).toBe(3)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('C-02 更新器代理 setProxy 失败不提前缓存同值', async () => {
    let failures = 2
    const attempts: Array<Record<string, unknown>> = []
    const fakeUpdater = {
      netSession: {
        setProxy: async (config: Record<string, unknown>) => {
          attempts.push(config)
          if (failures > 0) {
            failures -= 1
            throw new Error('updater setProxy failed')
          }
        },
        closeAllConnections: async () => {},
      },
    } as never
    await applyUpdaterProxyConfig(proxyUrl, fakeUpdater)
    expect(attempts).toHaveLength(2)
    await applyUpdaterProxyConfig(proxyUrl, fakeUpdater)
    expect(attempts).toHaveLength(3)
    expect(attempts.at(-1)).toMatchObject({ mode: 'fixed_servers', proxyRules: proxyUrl })
  })
})
