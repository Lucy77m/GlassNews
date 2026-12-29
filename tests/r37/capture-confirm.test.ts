import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QuickCaptureModal } from '@/components/modals/QuickCaptureModal'
import { ClipperCompanionCard, CLIP_BOOKMARKLET } from '@/components/settings/sections/ClipperCompanionCard'
import { SETTINGS_SEARCH_ENTRIES, searchSettings } from '@/components/settings/settings-search-index'
import { MESSAGE_BUNDLES } from '@/i18n'
import type { DeepLinkRoute } from '@/contracts/r23'
import type { ClipIncomingPayload } from '@/contracts/r37'
import {
  buildClipSnapshotFileName,
  buildClipSnapshotHtml,
  clipInputText,
  isClipIntent,
  normalizeClipFeeds,
  normalizeClipSnapshotHtml,
  sanitizeClipText,
  validateClipPublicUrl,
} from '@/lib/capture-clip'
import {
  buildClipIntentFromBridge,
  buildClipIntentFromRoute,
  consumeCaptureIntent,
  peekCaptureIntent,
  setCaptureIntent,
} from '@/lib/capture-intent'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/defaults'
import { flushSettings, getSettingsSnapshot } from '@/settings/store'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

const ROOT = resolve(__dirname, '..', '..')
let root: Root | undefined
let host: HTMLElement

async function mount() {
  const { document, window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
  Object.defineProperty(document, 'oninput', { value: null })
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  for (const name of [
    'Element', 'Node', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLButtonElement',
    'HTMLFieldSetElement', 'HTMLSelectElement', 'HTMLFormElement', 'SVGElement', 'MutationObserver', 'Event',
  ]) {
    const ctor = (window as unknown as Record<string, unknown>)[name]
    if (ctor) vi.stubGlobal(name, ctor)
  }
  vi.stubGlobal('CustomEvent', (window as unknown as { CustomEvent?: unknown }).CustomEvent ?? class CustomEvent extends Event {
    detail: unknown
    constructor(type: string, init?: CustomEventInit) {
      super(type, init)
      this.detail = init?.detail
    }
  })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0))
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id))
  host = document.querySelector('#root') as HTMLElement
  const { createRoot } = await import('react-dom/client')
  root = createRoot(host)
  return { host, window }
}

async function flush() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const ctor = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(ctor.prototype, 'value')?.set
  setter?.call(element, value)
  element.dispatchEvent(new window.Event('input', { bubbles: true }))
}

function clickButton(target: string) {
  const button = Array.from(host.querySelectorAll('button')).find((item) =>
    !item.hasAttribute('data-clip-intent') && item.textContent?.includes(target)) as HTMLButtonElement | undefined
  expect(button, `button ${target}`).toBeTruthy()
  button!.dispatchEvent(new window.Event('click', { bubbles: true }))
}

function stubDesktop(window: Window & typeof globalThis, api: Record<string, unknown>) {
  Object.defineProperty(window, 'glassNewsDesktop', { value: api, configurable: true })
  vi.stubGlobal('glassNewsDesktop', api)
}

beforeEach(() => {
  fixtureSystemUiLocale('zh-CN')
  setPlatformAdapter(createBrowserPlatformAdapter())
})

afterEach(async () => {
  if (root) {
    await act(async () => root?.unmount())
  }
  root = undefined
  setCaptureIntent(null)
  resetPlatformAdapter()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('R37 W3 · clip helpers and confirmation intent normalization', () => {
  it('validates public URLs, bounded feeds and clean snapshots with shared SSRF rules', () => {
    expect(validateClipPublicUrl('https://example.com/r37/clip?x=1')).toEqual({
      ok: true,
      url: 'https://example.com/r37/clip?x=1',
    })
    for (const url of [
      '',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'http://localhost/',
      'http://127.0.0.1/',
      'http://169.254.169.254/latest',
      'http://192.168.1.8/',
      'http://[::1]/',
      'http://user:pass@example.com/',
      'http://example.com:8080/',
      'https://example.com:80/',
    ]) {
      expect(validateClipPublicUrl(url).ok, url).toBe(false)
    }
    expect(isClipIntent('later')).toBe(true)
    expect(isClipIntent('unknown')).toBe(false)

    expect(sanitizeClipText('  a\n\tb\u0007  c  ', 20)).toBe('a b c')
    expect(sanitizeClipText('😀😀', 1)).toBe('')
    expect(clipInputText('保留 空格\n控制', 20)).toBe('保留 空格 控制')

    const feeds = [
      'https://feeds.example.com/a.xml',
      'https://feeds.example.com/a.xml',
      'http://localhost/feed',
      'https://feeds.example.com/b.xml',
      ...Array.from({ length: 12 }, (_, index) => `https://feeds.example.com/extra-${index}.xml`),
    ]
    const normalized = normalizeClipFeeds(feeds)
    expect(normalized.length).toBeLessThanOrEqual(10)
    expect(normalized.slice(0, 2)).toEqual([
      'https://feeds.example.com/a.xml',
      'https://feeds.example.com/b.xml',
    ])
    expect(normalized).not.toContain('http://localhost/feed')

    expect(normalizeClipSnapshotHtml('\u0000bad')).toBeUndefined()
    expect(normalizeClipSnapshotHtml(`<p>${'x'.repeat(1_600_000)}</p>`)).toBeUndefined()
    expect(normalizeClipSnapshotHtml('<article><p>ok</p></article>')).toBe('<article><p>ok</p></article>')

    const wrapped = buildClipSnapshotHtml('<p>正文</p>', 'A & B "<title>"')
    expect(wrapped).toBe('<title>A &amp; B &quot;&lt;title&gt;&quot;</title>\n<p>正文</p>')
    expect(buildClipSnapshotFileName('A/B: "C"?', 'https://example.com/x')).toBe('A B C.html')
    expect(buildClipSnapshotFileName('', 'https://example.com/x')).toBe('example.com.html')
  })

  it('normalizes deeplink and bridge payloads into one capture intent and keeps old shapes exact', () => {
    const route: Extract<DeepLinkRoute, { kind: 'clip' }> = {
      kind: 'clip',
      url: 'https://example.com/r37/article',
      title: '  标题\u0000  ',
      quote: ' 摘录  ',
      intent: 'later',
      feed: 'https://feeds.example.com/r37.xml',
    }
    const fromRoute = buildClipIntentFromRoute(route)
    expect(fromRoute).toEqual({
      input: 'https://example.com/r37/article',
      title: '标题',
      clip: {
        source: 'deeplink',
        url: 'https://example.com/r37/article',
        title: '标题',
        quote: '摘录',
        intent: 'later',
        feeds: ['https://feeds.example.com/r37.xml'],
      },
    })
    const payload: ClipIncomingPayload = {
      id: 'clip-1',
      source: 'bridge',
      url: 'https://example.com/r37/bridge',
      title: 'Bridge',
      quote: 'Quote',
      intent: 'dossier',
      feeds: ['https://feeds.example.com/bridge.xml', 'http://127.0.0.1/feed'],
      snapshotHtml: '<title>Snap</title>\n<article><p>Body</p></article>',
      receivedAt: '2026-12-29T00:00:00.000Z',
    }
    expect(buildClipIntentFromBridge(payload)).toEqual({
      input: 'https://example.com/r37/bridge',
      title: 'Bridge',
      clip: {
        source: 'bridge',
        url: 'https://example.com/r37/bridge',
        title: 'Bridge',
        quote: 'Quote',
        intent: 'dossier',
        feeds: ['https://feeds.example.com/bridge.xml'],
        snapshotHtml: '<title>Snap</title>\n<article><p>Body</p></article>',
      },
    })
    const invalid = buildClipIntentFromBridge({ ...payload, url: 'http://127.0.0.1/private' })
    expect(invalid?.clip).toBeUndefined()

    setCaptureIntent({ input: 'preserved draft' })
    expect(peekCaptureIntent()).toEqual({ input: 'preserved draft' })
    expect(consumeCaptureIntent()).toEqual({ input: 'preserved draft' })
    expect(peekCaptureIntent()).toBeNull()
  })
})

describe('R37 W3 · QuickCaptureModal rich clip confirmation', () => {
  it('prefills title/quote/intent/RSS/snapshot and does not write, submit or fetch before confirming', async () => {
    const fetchSpy = vi.fn(async () => { throw new Error('unexpected network') })
    vi.stubGlobal('fetch', fetchSpy)
    const localImport = vi.fn(async () => ({ ok: true, doc: { id: 'local-1', title: '快照测试标题' } }))
    const onSubmit = vi.fn(async (..._args: unknown[]) => undefined)
    const dossierList = vi.fn(async () => [])
    const { window } = await mount()
    stubDesktop(window, {
      r23: { localDocs: { import: localImport } },
      dossier: { list: dossierList },
    })
    const payload: ClipIncomingPayload = {
      id: 'clip-prefill',
      source: 'bridge',
      url: 'https://example.com/r37/prefill',
      title: '预填标题',
      quote: '预填摘录',
      intent: 'later',
      feeds: ['https://feeds.example.com/r37.xml'],
      snapshotHtml: '<article><h1>快照</h1><p>快照正文</p></article>',
      receivedAt: '2026-12-29T00:00:00.000Z',
    }
    setCaptureIntent(buildClipIntentFromBridge(payload))
    const settingsBefore = getSettingsSnapshot().settings.sources.customRssUrls
    const revisionBefore = getSettingsSnapshot().revision
    await act(async () => root!.render(createElement(QuickCaptureModal, {
      clusters: [],
      defaultClusterId: '',
      onClose: vi.fn(),
      onSubmit,
    })))
    await flush()

    const preview = host.querySelector('[data-clip-preview="bridge"]')
    expect(preview).toBeTruthy()
    expect(preview?.textContent).toContain('https://example.com/r37/prefill')
    expect((host.querySelector('[data-clip-title]') as HTMLInputElement).value).toBe('预填标题')
    expect((host.querySelector('[data-clip-quote]') as HTMLTextAreaElement).value).toBe('预填摘录')
    const later = host.querySelector('[data-clip-intent="later"]') as HTMLButtonElement
    expect(later.getAttribute('aria-pressed')).toBe('true')
    expect(later.textContent).toContain('推荐')
    expect((host.querySelector('[data-clip-intent="read"]') as HTMLButtonElement).getAttribute('aria-pressed')).toBe('false')
    expect(host.querySelector('[data-clip-feeds]')?.textContent).toContain('https://feeds.example.com/r37.xml')
    expect(host.querySelector('[data-clip-snapshot-section]')).toBeTruthy()
    expect(host.textContent).toContain('以本地快照导入并精读')
    expect(host.textContent).toContain('仅按公网链接处理')
    expect(peekCaptureIntent()).toBeNull()

    // 确认前：零提交、零本地文档写入、零设置变化、零外发请求
    expect(onSubmit).not.toHaveBeenCalled()
    expect(localImport).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(getSettingsSnapshot().revision).toBe(revisionBefore)
    expect(getSettingsSnapshot().settings.sources.customRssUrls).toEqual(settingsBefore)

    // 切换到新建热点后预览仍保留
    const newTopic = Array.from(host.querySelectorAll('button')).find((item) => item.textContent?.includes('新建本地热点')) as HTMLButtonElement
    await act(async () => {
      newTopic.dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
    })
    expect(host.querySelector('[data-clip-preview="bridge"]')).toBeTruthy()

    // 显式「仅按公网链接处理」只改变本地选择状态，不导入
    await act(async () => {
      ;(host.querySelector('[data-clip-snapshot="link"]') as HTMLButtonElement).dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
    })
    expect(host.textContent).toContain('已选择仅按公网链接处理')
    expect(localImport).not.toHaveBeenCalled()

    // 显式「以本地快照导入并精读」才调用 local-doc 导入器并请求打开文档
    const opened: string[] = []
    const listener = (event: Event) => opened.push((event as CustomEvent<{ docId: string }>).detail?.docId)
    window.addEventListener('gn-open-local-doc', listener)
    await act(async () => {
      ;(host.querySelector('[data-clip-snapshot="import"]') as HTMLButtonElement).dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(localImport).toHaveBeenCalledTimes(1)
    const input = (localImport.mock.calls[0] as unknown as [Record<string, unknown>])[0]
    expect(input.sourceUrl).toBe('https://example.com/r37/prefill')
    expect(input.clipOrigin).toBe('clipper-bridge')
    expect(input.fileName).toBe('预填标题.html')
    expect(String(input.content)).toBe(
      '<title>预填标题</title>\n<article><h1>快照</h1><p>快照正文</p></article>',
    )
    expect(opened).toEqual(['local-1'])
    expect(onSubmit).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    window.removeEventListener('gn-open-local-doc', listener)
  })

  it('writes the edited quote into read-later clip metadata and subscribes discovered RSS only on click', async () => {
    const onSubmit = vi.fn(async (..._args: unknown[]) => undefined)
    const { window } = await mount()
    stubDesktop(window, { dossier: { list: async () => [] } })
    const feed = 'https://feeds.example.com/r37-readlater.xml'
    const route: Extract<DeepLinkRoute, { kind: 'clip' }> = {
      kind: 'clip',
      url: 'https://example.com/r37/readlater',
      title: '稍后读标题',
      quote: '原始摘录',
      intent: 'later',
      feed,
    }
    const built = buildClipIntentFromRoute(route)
    expect(built.clip?.quote).toBe('原始摘录')
    setCaptureIntent(built)
    await act(async () => root!.render(createElement(QuickCaptureModal, {
      clusters: [{ id: 'topic-a', headline: '已有话题' } as never],
      defaultClusterId: 'topic-a',
      onClose: vi.fn(),
      onSubmit,
    })))
    await flush()

    const titleInput = host.querySelector('[data-clip-title]') as HTMLInputElement
    const quoteInput = host.querySelector('[data-clip-quote]') as HTMLTextAreaElement
    expect(titleInput.value).toBe('稍后读标题')
    expect(quoteInput.value).toBe('原始摘录')

    const subscribe = host.querySelector('[data-clip-subscribe-feed]') as HTMLButtonElement
    expect(subscribe.textContent).toContain('订阅此 RSS 源')
    await act(async () => {
      subscribe.dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
    })
    expect(getSettingsSnapshot().settings.sources.customRssUrls).toContain(feed)
    expect(subscribe.disabled).toBe(true)
    expect(subscribe.textContent).toContain('已订阅')
    await flushSettings()

    await act(async () => {
      setNativeValue(host.querySelector('[data-clip-title]') as HTMLInputElement, '修改后的稍后读标题')
      await Promise.resolve()
    })
    await act(async () => {
      setNativeValue(host.querySelector('[data-clip-quote]') as HTMLTextAreaElement, '修改后的摘录')
      await Promise.resolve()
    })
    expect((host.querySelector('[data-clip-title]') as HTMLInputElement).value).toBe('修改后的稍后读标题')
    expect((host.querySelector('[data-clip-quote]') as HTMLTextAreaElement).value).toBe('修改后的摘录')

    await act(async () => {
      clickButton('存入稍后读')
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      action: 'save',
      targetMode: 'existing',
      clusterId: 'topic-a',
      rawInput: 'https://example.com/r37/readlater',
      readLater: true,
      clip: {
        source: 'deeplink',
        title: '修改后的稍后读标题',
        quote: '修改后的摘录',
        intent: 'later',
        feeds: [feed],
      },
    })
  })

  it('writes the clip quote into DossierItem.excerpt with the edited clip title', async () => {
    const onSubmit = vi.fn(async (..._args: unknown[]) => undefined)
    const addItem = vi.fn(async (_dossierId: string, input: Record<string, unknown>) => ({
      id: 'di-1',
      dossierId: 'dos-1',
      ...input,
    }))
    const create = vi.fn(async (input: { title: string }) => ({
      id: 'dos-1',
      title: input.title,
      targetPlatform: 'research',
      status: 'inbox',
      createdAt: '2026-12-29T00:00:00.000Z',
      updatedAt: '2026-12-29T00:00:00.000Z',
    }))
    const { window } = await mount()
    stubDesktop(window, { dossier: { list: async () => [], create, addItem } })
    const payload: ClipIncomingPayload = {
      id: 'clip-dossier',
      source: 'bridge',
      url: 'https://example.com/r37/dossier',
      title: '原始标题',
      quote: '原始摘录',
      intent: 'dossier',
      receivedAt: '2026-12-29T00:00:00.000Z',
    }
    setCaptureIntent(buildClipIntentFromBridge(payload))
    await act(async () => root!.render(createElement(QuickCaptureModal, {
      clusters: [],
      defaultClusterId: '',
      onClose: vi.fn(),
      onSubmit,
    })))
    await flush()
    await flush()

    const titleInput = host.querySelector('[data-clip-title]') as HTMLInputElement
    const quoteInput = host.querySelector('[data-clip-quote]') as HTMLTextAreaElement
    const dossierName = host.querySelector('input[aria-label="新建选题单"]') as HTMLInputElement
    expect(dossierName).toBeTruthy()
    await act(async () => {
      setNativeValue(host.querySelector('[data-clip-title]') as HTMLInputElement, '选题剪藏标题')
      await Promise.resolve()
    })
    await act(async () => {
      setNativeValue(host.querySelector('[data-clip-quote]') as HTMLTextAreaElement, '写入选题单的摘录')
      await Promise.resolve()
    })
    await act(async () => {
      setNativeValue(host.querySelector('input[aria-label="新建选题单"]') as HTMLInputElement, '我的新选题单')
      await Promise.resolve()
    })
    await act(async () => {
      clickButton('加入选题单')
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(create).toHaveBeenCalledWith({ title: '我的新选题单', targetPlatform: 'research', status: 'inbox' })
    expect(addItem).toHaveBeenCalledTimes(1)
    expect(addItem.mock.calls[0]).toEqual([
      'dos-1',
      {
        itemKind: 'saved',
        entityId: 'https://example.com/r37/dossier',
        title: '选题剪藏标题',
        url: 'https://example.com/r37/dossier',
        excerpt: '写入选题单的摘录',
      },
    ])
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      action: 'save',
      clip: { title: '选题剪藏标题', quote: '写入选题单的摘录', intent: 'dossier' },
    })
  })
})

describe('R37 W3 · clipper companion card, search index and frozen budgets', () => {
  it('renders protocol status, offline instructions, loopback controls, token actions and upgraded bookmarklet', async () => {
    const configure = vi.fn(async (input: { enabled?: boolean; port?: number }) => ({
      enabled: input.enabled ?? false,
      running: input.enabled ?? false,
      host: '127.0.0.1' as const,
      port: input.port ?? 47621,
      url: input.enabled ? `http://127.0.0.1:${input.port ?? 47621}` : null,
      tokenConfigured: true,
      pendingCount: 0,
    }))
    const copyToken = vi.fn(async () => ({ ok: true, tokenConfigured: true, generated: true }))
    const rotateToken = vi.fn(async () => ({ ok: true, tokenConfigured: true, generated: true }))
    const openExtensionDir = vi.fn(async () => ({ ok: true, path: 'D:\\GlassNews\\out\\extensions' }))
    const status = vi.fn(async () => ({
      enabled: false,
      running: false,
      host: '127.0.0.1' as const,
      port: 47621,
      url: null,
      tokenConfigured: false,
      pendingCount: 0,
    }))
    const { window } = await mount()
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { language: 'zh-CN', clipboard: { writeText } })
    stubDesktop(window, {
      r37: { clipperBridge: { status, configure, copyToken, rotateToken, openExtensionDir } },
    })
    const onToast = vi.fn()
    await act(async () => root!.render(createElement(ClipperCompanionCard, {
      settings: cloneDefaultSettings(),
      protocolStatus: { portable: false, supported: true, enabled: true, registered: true },
      onToast,
    })))
    await flush()

    const card = host.querySelector('[data-settings-anchor="diagnostics-clipper-companion"]') as HTMLElement
    expect(card).toBeTruthy()
    expect(card.textContent).toContain('已注册 glassnews:// 协议')
    expect(card.textContent).toContain('Chromium / Edge')
    expect(card.textContent).toContain('Firefox')
    expect(card.textContent).toContain('本机回环接收端（127.0.0.1）')
    expect(card.textContent).toContain('未启动')
    expect((host.querySelector('#gn-r37-bridge-port') as HTMLInputElement).value).toBe('47621')
    expect(status).toHaveBeenCalledTimes(1)

    await act(async () => {
      ;(host.querySelector('[data-clip-companion-action="open-dir"]') as HTMLButtonElement).dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(openExtensionDir).toHaveBeenCalledTimes(1)
    expect(onToast).toHaveBeenCalledWith('已打开扩展目录', 'success')

    await act(async () => {
      ;(host.querySelector('[data-clip-companion-action="copy-token"]') as HTMLButtonElement).dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(copyToken).toHaveBeenCalledTimes(1)
    expect(onToast).toHaveBeenCalledWith('已生成配对口令并复制到剪贴板', 'success')

    await act(async () => {
      ;(host.querySelector('[data-clip-companion-action="rotate-token"]') as HTMLButtonElement).dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(rotateToken).toHaveBeenCalledTimes(1)
    expect(onToast).toHaveBeenCalledWith('配对口令已重置，旧口令立即失效', 'success')

    await act(async () => {
      ;(host.querySelector('[data-clip-companion-action="copy-bookmarklet"]') as HTMLButtonElement).dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(writeText).toHaveBeenCalledWith(CLIP_BOOKMARKLET)
    expect(CLIP_BOOKMARKLET).toContain('window.getSelection')
    expect(CLIP_BOOKMARKLET).toContain("'&quote='")
    expect(CLIP_BOOKMARKLET).toContain('slice(0,1200)')
    expect(CLIP_BOOKMARKLET).toContain('encodeURIComponent')
    expect(CLIP_BOOKMARKLET.startsWith('javascript:')).toBe(true)
    expect(onToast).toHaveBeenCalledWith('已复制剪藏书签代码', 'success')
  })

  it('registers the searchable settings entry, keeps four-locale parity and respects CSS/line budgets', () => {
    const entry = SETTINGS_SEARCH_ENTRIES.find((item) => item.id === 'diagnostics-clipper-companion')
    expect(entry).toMatchObject({
      section: 'automation',
      anchor: 'diagnostics-clipper-companion',
      requires: 'desktop',
      titleKey: 'r37.companion.title',
    })
    expect(entry?.anchor.startsWith('diagnostics-')).toBe(true)
    expect(entry?.aliases).toMatch(/扩展|剪藏/)
    expect(entry?.aliases).toMatch(/extension|clipper|loopback|bridge|token/i)
    expect(entry?.aliases).toMatch(/拡張|ブリッジ|トークン/)
    expect(entry?.aliases).toMatch(/확장|토큰/)
    expect(searchSettings('clipper', undefined).some((item) => item.id === 'diagnostics-clipper-companion')).toBe(true)
    expect(searchSettings('剪藏伴侣', undefined).some((item) => item.id === 'diagnostics-clipper-companion')).toBe(true)

    const zh = MESSAGE_BUNDLES['zh-CN']
    const keys = Object.keys(zh).filter((key) => key.startsWith('r37.'))
    expect(keys.length).toBeGreaterThan(45)
    for (const locale of ['en-US', 'ja-JP', 'ko-KR'] as const) {
      const bundle = MESSAGE_BUNDLES[locale]
      for (const key of keys) {
        expect(bundle[key as keyof typeof bundle], `${locale}:${key}`).toBeTruthy()
        expect(bundle[key as keyof typeof bundle], `${locale}:${key}`).not.toBe(zh[key as keyof typeof zh])
      }
    }
    for (const key of keys) {
      const expected = [...String(zh[key as keyof typeof zh]).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
      for (const locale of ['en-US', 'ja-JP', 'ko-KR'] as const) {
        const actual = [...String(MESSAGE_BUNDLES[locale][key as keyof typeof zh]).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
        expect(actual, `${locale}:${key}`).toEqual(expected)
      }
    }

    const quickCapture = readFileSync(resolve(ROOT, 'src/components/modals/QuickCaptureModal.tsx'), 'utf8').split(/\r?\n/)
    expect(quickCapture.length - 1).toBeLessThanOrEqual(340)
    const fields = readFileSync(resolve(ROOT, 'src/components/modals/CaptureFields.tsx'), 'utf8')
    expect(fields).toContain("import { CaptureClipPreview } from './CaptureClipPreview'")
    expect(fields).toContain('<CaptureClipPreview model={model} />')
    const routing = readFileSync(resolve(ROOT, 'src/app/hooks/useDeepLinkRouting.ts'), 'utf8')
    for (const needle of ['onClipIncoming', 'consumePending', 'buildClipIntentFromBridge', 'buildClipIntentFromRoute', 'setCaptureIntent']) {
      expect(routing).toContain(needle)
    }
    const behavior = readFileSync(resolve(ROOT, 'src/components/settings/sections/DesktopBehaviorSettings.tsx'), 'utf8')
    const column = readFileSync(resolve(ROOT, 'src/components/settings/sections/AutomationColumn.tsx'), 'utf8')
    expect(column).toContain('<ClipperCompanionCard')
    for (const source of [behavior, column]) expect(source).not.toContain('const CLIP_BOOKMARKLET')
    const css = readFileSync(resolve(ROOT, 'src/styles/desktop/r37-capture.css'), 'utf8')
    expect(css.split(/\r?\n/).length).toBeLessThanOrEqual(380)
    expect(css).toContain('@layer gn-components')
    expect(css).not.toContain('data-glass-host')
    for (const cls of ['gn-clip-preview', 'gn-clip-intent', 'gn-clip-feed-row', 'gn-clip-snapshot', 'gn-clip-companion']) {
      expect(css).toContain(`.${cls}`)
    }
    const mainTsx = readFileSync(resolve(ROOT, 'src/main.tsx'), 'utf8')
    expect(mainTsx).toContain("import './styles/desktop/r37-capture.css'")
  })
})
