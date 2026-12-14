import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '0.1.0',
  },
  shell: {
    openExternal: vi.fn(async () => undefined),
  },
}))

vi.mock('electron-updater', () => ({
  default: {
    autoUpdater: null,
  },
}))

import { isPortableBuild, resolveReleaseConfig } from '../electron/release-config'
import {
  applyUpdaterProxyConfig,
  createUpdaterService,
  type AppUpdaterState,
  type AutoUpdaterLike,
} from '../electron/updater-service'

class FakeAutoUpdater extends EventEmitter {
  autoDownload = true
  autoInstallOnAppQuit = false
  allowPrerelease = false
  forceDevUpdateConfig = false
  feedConfig: unknown = null
  checkCount = 0
  downloadCount = 0
  quitAndInstallArgs: unknown[] | null = null
  shouldFailCheck = false
  netSession = {
    setProxy: vi.fn(async () => undefined),
    closeAllConnections: vi.fn(async () => undefined),
  }

  setFeedURL(config: unknown) {
    this.feedConfig = config
  }

  async checkForUpdates() {
    this.checkCount += 1
    this.emit('checking-for-update')
    if (this.shouldFailCheck) {
      throw new Error('ECONNREFUSED')
    }
    return null
  }

  async downloadUpdate() {
    this.downloadCount += 1
    return []
  }

  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean) {
    this.quitAndInstallArgs = [isSilent, isForceRunAfter]
  }
}

describe('R7 release config & updater service', () => {
  beforeEach(() => {
    vi.useRealTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('resolves unconfigured by default and supports GLASSNEWS_UPDATE_FEED_URL generic override', () => {
    const def = resolveReleaseConfig({})
    expect(def.configured).toBe(false)
    expect(def.provider).toBe('none')
    expect(def.forceDevUpdateConfig).toBe(false)

    const invalid = resolveReleaseConfig({ GLASSNEWS_UPDATE_FEED_URL: 'file:///tmp/feed' })
    expect(invalid.configured).toBe(false)

    const override = resolveReleaseConfig({
      GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates///',
    })
    expect(override.configured).toBe(true)
    expect(override.provider).toBe('generic')
    expect(override.feedUrl).toBe('http://127.0.0.1:43123/updates')
    expect(override.forceDevUpdateConfig).toBe(true)

    const blockedRemoteInPackaged = resolveReleaseConfig(
      { GLASSNEWS_UPDATE_FEED_URL: 'https://evil.example.com/updates' },
      true,
    )
    expect(blockedRemoteInPackaged.configured).toBe(false)

    const allowedLoopbackInPackaged = resolveReleaseConfig(
      { GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates' },
      true,
    )
    expect(allowedLoopbackInPackaged.configured).toBe(true)
  })

  it('detects portable builds via PORTABLE_EXECUTABLE_DIR', () => {
    expect(isPortableBuild({})).toBe(false)
    expect(isPortableBuild({ PORTABLE_EXECUTABLE_DIR: '   ' })).toBe(false)
    expect(isPortableBuild({ PORTABLE_EXECUTABLE_DIR: 'D:\\Portable\\GlassNews' })).toBe(true)
  })

  it('syncs custom proxy and system proxy fallback to autoUpdater.netSession', async () => {
    const fake = new FakeAutoUpdater()
    await applyUpdaterProxyConfig('http://127.0.0.1:7890', fake as unknown as AutoUpdaterLike)
    expect(fake.netSession.setProxy).toHaveBeenCalledWith({
      mode: 'fixed_servers',
      proxyRules: 'http://127.0.0.1:7890',
      proxyBypassRules: '<local>',
    })
    expect(fake.netSession.closeAllConnections).toHaveBeenCalledTimes(1)

    await applyUpdaterProxyConfig('', fake as unknown as AutoUpdaterLike)
    expect(fake.netSession.setProxy).toHaveBeenLastCalledWith({ mode: 'system' })
  })

  it('returns friendly unconfigured message when no release channel is bound', async () => {
    const states: AppUpdaterState[] = []
    const service = createUpdaterService({
      emitState: (s) => states.push(s),
      prepareForInstall: () => {},
      env: {},
      isPackaged: true,
      currentVersion: '0.1.0',
    })

    expect(service.getState().status).toBe('unconfigured')
    expect(service.getState().message).toBe('当前为本地构建，尚未绑定发布通道')

    const afterCheck = await service.checkForUpdates()
    expect(afterCheck.status).toBe('unconfigured')
    expect(afterCheck.message).toBe('当前为本地构建，尚未绑定发布通道')
    service.dispose()
  })

  it('blocks in-place download and install on portable builds while allowing version checks', async () => {
    const fake = new FakeAutoUpdater()
    const service = createUpdaterService({
      emitState: () => {},
      prepareForInstall: () => {},
      autoUpdater: fake as unknown as AutoUpdaterLike,
      env: {
        GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates',
        PORTABLE_EXECUTABLE_DIR: 'D:\\Portable\\GlassNews',
      },
      isPackaged: true,
      currentVersion: '0.1.0',
    })

    expect(service.getState().portable).toBe(true)
    expect(service.getState().status).toBe('portable')

    await service.checkForUpdates()
    fake.emit('update-available', { version: '0.2.0', releaseDate: '2026-12-14' })
    expect(service.getState().status).toBe('available')
    expect(service.getState().latestVersion).toBe('0.2.0')

    const dlState = await service.downloadUpdate()
    expect(dlState.status).toBe('portable')
    expect(fake.downloadCount).toBe(0)
    expect(await service.installUpdate()).toBe(false)
    service.dispose()
  })

  it('runs full check -> available -> download -> downloaded -> install lifecycle with prepareForInstall', async () => {
    const fake = new FakeAutoUpdater()
    const events: string[] = []
    const states: AppUpdaterState[] = []

    const service = createUpdaterService({
      emitState: (s) => states.push(s),
      prepareForInstall: () => {
        events.push('prepareForInstall')
      },
      autoUpdater: fake as unknown as AutoUpdaterLike,
      env: {
        GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates',
      },
      isPackaged: false,
      currentVersion: '0.1.0',
    })

    const origQuit = fake.quitAndInstall.bind(fake)
    fake.quitAndInstall = (isSilent?: boolean, isForceRunAfter?: boolean) => {
      events.push('quitAndInstall')
      origQuit(isSilent, isForceRunAfter)
    }

    await service.checkForUpdates()
    expect(fake.autoDownload).toBe(false)
    expect(fake.autoInstallOnAppQuit).toBe(true)
    expect(fake.forceDevUpdateConfig).toBe(true)
    expect(fake.feedConfig).toEqual({
      provider: 'generic',
      url: 'http://127.0.0.1:43123/updates',
    })

    fake.emit('update-available', {
      version: '0.2.0',
      releaseDate: '2026-12-14',
      releaseNotes: '桌面化正式版更新',
    })
    expect(service.getState().status).toBe('available')
    expect(service.getState().releaseNotes).toBe('桌面化正式版更新')

    await service.downloadUpdate()
    fake.emit('download-progress', { percent: 54.6 })
    expect(service.getState().status).toBe('downloading')
    expect(service.getState().downloadPercent).toBe(55)

    fake.emit('update-downloaded', { version: '0.2.0' })
    expect(service.getState().status).toBe('downloaded')
    expect(service.getState().downloadPercent).toBe(100)

    const installed = await service.installUpdate()
    expect(installed).toBe(true)
    expect(events).toEqual(['prepareForInstall', 'quitAndInstall'])
    expect(fake.quitAndInstallArgs).toEqual([false, true])
    expect(states.length).toBeGreaterThanOrEqual(4)
    service.dispose()
  })

  it('schedules delayed silent startup check and suppresses transient error banners', async () => {
    vi.useFakeTimers()
    const fake = new FakeAutoUpdater()
    fake.shouldFailCheck = true
    const warnings: string[] = []

    const service = createUpdaterService({
      emitState: () => {},
      prepareForInstall: () => {},
      autoUpdater: fake as unknown as AutoUpdaterLike,
      logger: {
        logsDir: '',
        logFilePath: '',
        info: () => {},
        warn: (msg) => warnings.push(msg),
        error: () => {},
      },
      env: {
        GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates',
      },
      isPackaged: true,
      currentVersion: '0.1.0',
      startupDelayMs: 15_000,
    })

    service.scheduleStartupCheck({ autoCheckOnStartup: true, includePrerelease: false })
    expect(fake.checkCount).toBe(0)

    await vi.advanceTimersByTimeAsync(15_000)
    expect(fake.checkCount).toBe(1)
    expect(warnings.length).toBe(1)
    // Silent startup error should not leave an intrusive error banner
    expect(service.getState().status).toBe('idle')
    service.dispose()
  })

  it('suppresses error events during silent check and deduplicates concurrent checks', async () => {
    const fake = new FakeAutoUpdater()
    const emittedStatuses: AppUpdaterState['status'][] = []
    let resolveCheck!: () => void
    fake.checkForUpdates = async () => {
      fake.checkCount += 1
      fake.emit('checking-for-update')
      await new Promise<void>((resolve) => {
        resolveCheck = resolve
      })
      fake.emit('error', new Error('ETIMEDOUT'))
      throw new Error('ETIMEDOUT')
    }

    const service = createUpdaterService({
      emitState: (s) => emittedStatuses.push(s.status),
      prepareForInstall: () => {},
      autoUpdater: fake as unknown as AutoUpdaterLike,
      env: { GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates' },
      isPackaged: true,
      currentVersion: '0.1.0',
    })

    const p1 = service.checkForUpdates({ silent: true })
    const p2 = service.checkForUpdates({ silent: true })
    expect(fake.checkCount).toBe(1)
    resolveCheck()
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1.status).toBe('idle')
    expect(r2.status).toBe('idle')
    expect(emittedStatuses).not.toContain('error')
    service.dispose()
  })
})
