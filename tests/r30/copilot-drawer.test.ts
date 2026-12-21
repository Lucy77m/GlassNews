import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CopilotAskInput, CopilotAskResult, CopilotLocalAskResult, CopilotMessage, CopilotSession, R20CopilotBridge } from '@/contracts/r20'
import type { SettingsStoreSnapshot } from '@/settings/store'
import { cloneDefaultSettings } from '@/settings/defaults'

const fixtures = vi.hoisted(() => ({
  current: null as SettingsStoreSnapshot | null, flush: vi.fn<() => Promise<void>>(),
  sessions: vi.fn<R20CopilotBridge['listSessions']>(),
  messages: vi.fn<R20CopilotBridge['listMessages']>(),
  local: vi.fn<R20CopilotBridge['askLocal']>(),
  grounded: vi.fn<R20CopilotBridge['askGrounded']>(),
  abort: vi.fn<R20CopilotBridge['abort']>(),
}))

vi.mock('@/settings/store', () => ({
  useDesktopSettings: () => fixtures.current!,
  useSettings: () => fixtures.current!,
  getSettingsSnapshot: () => fixtures.current!,
  flushSettings: fixtures.flush,
}))
vi.mock('@/platform/r20-bridge', () => ({
  getR20Bridge: () => ({ copilot: {
    listSessions: fixtures.sessions, listMessages: fixtures.messages,
    askLocal: fixtures.local, askGrounded: fixtures.grounded, abort: fixtures.abort,
    deleteSession: async () => ({ ok: true }),
  } }),
}))

const NOW = '2026-12-21T00:00:00Z'
const existing: CopilotSession = { id: 'a', title: 'Previously saved subject', scopeKind: 'query', createdAt: NOW, updatedAt: NOW }
const answer = (content: string, mode: CopilotMessage['mode'] = 'local_evidence'): CopilotMessage => ({
  id: content, sessionId: existing.id, role: 'assistant', mode, content, citations: [], status: 'completed',
  tokenBudget: 0, tokensUsed: 0, usageEstimated: false, createdAt: NOW,
})
const localSuccess: CopilotLocalAskResult = {
  ok: true, session: existing, message: answer('Visible local evidence'),
  result: { query: 'test', answer: 'Visible local evidence', citations: [], timeline: [], caveats: [], hasRumorRisk: false, hasUnknownTime: false, generatedAt: NOW },
}
const fetchSpy = vi.fn(async () => { throw new Error('This fixture does not use the network') })
let host: HTMLElement
let root: Root | undefined
let EventCtor: typeof Event
let CustomEventCtor: typeof CustomEvent

beforeEach(() => {
  const settings = cloneDefaultSettings()
  settings.appearance.language = 'zh-CN'
  fixtures.current = {
    settings, hydrated: true, revision: 0, storageBackend: 'electron-ipc',
    credentials: { deepseek: { configured: true, masked: '••••', updatedAt: NOW, storage: 'safeStorage' } },
    shortcutStatus: { activeAccelerator: settings.shortcuts.globalCapture },
  }
  fixtures.flush.mockResolvedValue(undefined)
  fixtures.sessions.mockResolvedValue([existing])
  fixtures.messages.mockResolvedValue([localSuccess.message])
  fixtures.local.mockResolvedValue(localSuccess)
  fixtures.abort.mockResolvedValue({ ok: true })
  fixtures.grounded.mockResolvedValue({ ok: false, errorCode: 'provider_request' })

  const { document, window } = parseHTML('<html><body><div id="host"></div></body></html>')
  host = document.getElementById('host')!
  const globals = window as unknown as Record<string, unknown>
  for (const name of ['HTMLElement', 'Node', 'HTMLIFrameElement', 'HTMLSelectElement', 'HTMLTextAreaElement']) {
    vi.stubGlobal(name, globals[name] ?? class {})
  }
  EventCtor = window.Event as unknown as typeof Event
  CustomEventCtor = window.CustomEvent as unknown as typeof CustomEvent
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  vi.stubGlobal('navigator', { language: 'zh-CN', languages: ['zh-CN'], userAgent: 'GlassNews fixture' })
  vi.stubGlobal('fetch', fetchSpy)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(async () => {
  if (root) await act(() => root?.unmount())
  root = undefined
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

async function draw(onOpenModelSettings?: () => void) {
  const [{ CopilotDrawer }, { createRoot }] = await Promise.all([
    import('@/components/drawers/CopilotDrawer'), import('react-dom/client'),
  ])
  root ??= createRoot(host)
  await act(() => root!.render(createElement(CopilotDrawer, { onOpenModelSettings })))
}

async function open(detail: Partial<CopilotAskInput> = { query: 'Lunar research' }) {
  await act(() => { window.dispatchEvent(new CustomEventCtor('gn:open-copilot', { detail })) })
}

function button(selector: string) {
  const el = host.querySelector<HTMLButtonElement>(selector)
  if (!el) throw new Error('Missing button: ' + selector)
  return el
}

async function click(el: HTMLButtonElement) {
  expect(el.disabled).toBe(false)
  await act(() => { el.dispatchEvent(new EventCtor('click', { bubbles: true })) })
}

function retryInConversation() {
  const el = [...host.querySelectorAll<HTMLButtonElement>('[data-copilot-conversation] button')].find((item) => item.textContent === '重试')
  if (!el) throw new Error('No visible retry button')
  return el
}

describe('R30 Copilot drawer (real React controls, synthetic renderer bridge)', () => {
  it('shows zero-key local choices and links to real settings intent; all three chips invoke only the local bridge', async () => {
    const goToModelSettings = vi.fn()
    await draw(goToModelSettings)
    const ids = ['facts', 'compare', 'verify']
    for (const id of ids) {
      await open({ query: 'Lunar research', scopeKind: 'article', scopeUrl: 'https://paper.example.invalid/article' })
      expect(button('[data-copilot-ask-grounded]').disabled).toBe(true)
      expect(host.textContent).toContain('当前追问模型缺少 API Key')
      expect(host.querySelectorAll('[data-copilot-quick-question]')).toHaveLength(3)
      await click(button('[data-copilot-quick-question="' + id + '"]'))
      expect(host.textContent).toContain('Visible local evidence')
      expect(host.querySelector('[data-glass-host]')).toBeNull()
    }
    expect(fixtures.local).toHaveBeenCalledTimes(3)
    const questions = fixtures.local.mock.calls.map(([request]) => request.query)
    expect(new Set(questions).size).toBe(3)
    expect(questions.every((query) => query.includes('Lunar research'))).toBe(true)
    expect(fixtures.local.mock.calls.every(([request]) => request.scopeUrl === 'https://paper.example.invalid/article')).toBe(true)
    expect(fixtures.grounded).not.toHaveBeenCalled()
    expect(fixtures.flush).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    await click(button('[data-copilot-model-settings]'))
    expect(goToModelSettings).toHaveBeenCalledOnce()
    expect(host.querySelector('[data-copilot-drawer]')).toBeNull()
  })

  it('keeps failed loads and local lookups visible and retries the original bounded question', async () => {
    fixtures.sessions.mockRejectedValueOnce(new Error('synthetic list failure'))
    fixtures.local.mockRejectedValueOnce(new Error('synthetic search failure'))
    await draw()
    await open()
    expect(host.querySelector('[role=alert]')?.textContent).toContain('无法读取历史会话')
    const historyRetry = [...host.querySelectorAll<HTMLButtonElement>('button')].find((item) => item.textContent === '重试')
    if (!historyRetry) throw new Error('Missing history retry')
    await click(historyRetry)
    expect(host.querySelector('select')?.textContent).toContain(existing.title)
    await click(button('[data-copilot-ask-local]'))
    expect(host.querySelector('[data-copilot-conversation] [role=alert]')?.textContent).toContain('本地问答失败')
    await click(retryInConversation())
    expect(fixtures.local.mock.calls[1][0]).toEqual(fixtures.local.mock.calls[0][0])
    expect(host.textContent).toContain('Visible local evidence')
    expect(host.querySelector('[data-copilot-conversation] [role=alert]')).toBeNull()
    expect(fixtures.grounded).not.toHaveBeenCalled()
  })

  it('runs explicit configured Ollama only after save, keeps honest failure, and retries in the same saved conversation', async () => {
    fixtures.current!.settings.byok.slots.reportModel = { providerId: 'ollama-local', model: 'qwen3.5:9b' }
    fixtures.grounded.mockResolvedValueOnce({ ok: false, errorCode: 'provider_timeout', session: existing })
    fixtures.grounded.mockResolvedValueOnce({ ok: true, session: existing })
    fixtures.messages.mockResolvedValueOnce([answer('Stored failed attempt')])
    fixtures.messages.mockResolvedValueOnce([answer('Completed recovered answer', 'byok_grounded')])
    await draw()
    await open()
    await click(button('[data-copilot-ask-grounded]'))
    expect(fixtures.flush).toHaveBeenCalledOnce()
    expect(fixtures.grounded.mock.calls[0][0]).toMatchObject({ query: 'Lunar research', mode: 'byok_grounded', providerId: 'ollama-local' })
    expect(host.querySelector('[data-copilot-conversation] [role=alert]')?.textContent).toContain('响应超时')
    await click(retryInConversation())
    expect(fixtures.grounded.mock.calls[1][0]).toMatchObject({ query: 'Lunar research', sessionId: existing.id, providerId: 'ollama-local' })
    expect(host.textContent).toContain('Completed recovered answer')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('blocks a backend-confirmed missing key even if the local credential summary was stale', async () => {
    fixtures.current!.settings.byok.slots.reportModel = { providerId: 'deepseek', model: 'deepseek-flash' }
    fixtures.grounded.mockResolvedValueOnce({ ok: false, errorCode: 'no_api_key' })
    const goToSettings = vi.fn()
    await draw(goToSettings)
    await open()
    await click(button('[data-copilot-ask-grounded]'))
    expect(fixtures.grounded).toHaveBeenCalledOnce()
    expect(button('[data-copilot-ask-grounded]').disabled).toBe(true)
    expect(button('[data-copilot-ask-local]').disabled).toBe(false)
    expect(host.querySelector('[role=alert]')?.textContent).toContain('缺少 API Key')
    await click(button('[data-copilot-model-settings]'))
    expect(goToSettings).toHaveBeenCalledOnce()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('drops late replies on close and refuses a model changed during the persisted settings wait', async () => {
    fixtures.current!.settings.byok.slots.reportModel = { providerId: 'ollama-local', model: 'qwen3.5:9b' }
    let deliver!: (result: CopilotAskResult) => void
    fixtures.grounded.mockImplementationOnce(() => new Promise((resolve) => { deliver = resolve }))
    await draw()
    await open({ query: 'Earlier subject' })
    await click(button('[data-copilot-ask-grounded]'))
    expect(fixtures.grounded).toHaveBeenCalledOnce()
    await click(button('[aria-label="关闭副驾驶"]'))
    await open({ query: 'New subject' })
    await act(() => deliver({ ok: false, errorCode: 'provider_timeout', session: existing }))
    expect(host.querySelector('textarea')?.value).toBe('New subject')
    expect(host.querySelector('[data-copilot-conversation] [role=alert]')).toBeNull()
    expect(fixtures.messages).not.toHaveBeenCalled()
    let persist!: () => void
    fixtures.flush.mockImplementationOnce(() => new Promise((resolve) => { persist = resolve }))
    await click(button('[data-copilot-ask-grounded]'))
    fixtures.current!.settings.byok.slots.reportModel = { providerId: 'ollama-local', model: 'qwen4' }
    await act(() => persist())
    expect(fixtures.grounded).toHaveBeenCalledOnce()
    expect(host.querySelector('[data-copilot-conversation] [role=alert]')?.textContent).toContain('未发送问题')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
