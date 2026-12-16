import { EventEmitter } from 'node:events'
import { parseHTML } from 'linkedom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TranslationBatchRequest, TranslationBatchResponse } from '../src/contracts/translation'

const mockWebContents = () => Object.assign(new EventEmitter(), {
  isDestroyed: () => false,
  getURL: vi.fn(() => 'https://example.org/story'),
  getTitle: () => 'Story',
  setWindowOpenHandler: vi.fn(),
  setAudioMuted: vi.fn(),
  isAudioMuted: vi.fn(() => false),
  executeJavaScriptInIsolatedWorld: vi.fn(async () => ({ ok: true })),
  navigationHistory: { canGoBack: () => false, canGoForward: () => false },
  loadURL: vi.fn().mockResolvedValue(undefined),
  reload: vi.fn(),
  close: vi.fn(),
})

vi.mock('electron', () => ({
  WebContentsView: class {
    setVisible = vi.fn()
    setBounds = vi.fn()
    webContents = mockWebContents()
  },
}))

import {
  buildBilingualApplyScript,
  buildBilingualCollectScript,
  buildBilingualRestoreScript,
  buildBilingualRuntimeSource,
  createBilingualDomRuntime,
  type BilingualCollectResult,
} from '../electron/reader-bilingual-runtime'
import { ReaderBilingualScheduler } from '../electron/reader-bilingual'
import { createReaderWebController } from '../electron/reader-webview'
import type { ReaderWebState } from '../src/contracts/backend'
import type { WebContents } from 'electron'

function makeDoc(html: string) {
  return parseHTML(`<!doctype html><html><body>${html}</body></html>`).document
}

function setRect(el: Element, top: number, bottom: number) {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ top, bottom, left: 0, right: 600, width: 600, height: bottom - top }),
  })
}

function createFakeWebContents(document: Document) {
  let runtime: ReturnType<typeof createBilingualDomRuntime> | null = null
  const executeJavaScriptInIsolatedWorld = vi.fn(async (_worldId: number, scripts: Array<{ code: string }>) => {
    const code = scripts[0]?.code ?? ''
    if (code.includes('var factory =') && code.includes('__GLASSNEWS_BILINGUAL__')) {
      runtime = createBilingualDomRuntime(document, { targetLang: 'zh-CN' })
      return { ok: true, stats: runtime.stats() }
    }
    if (code.includes('.restore()')) {
      const result = runtime ? runtime.restore() : { removed: 0 }
      runtime = null
      return { ok: true, result }
    }
    if (code.includes('.apply(')) {
      if (!runtime) return { ok: false, error: 'bilingual_runtime_missing' }
      const match = code.match(/runtime\.apply\((\[.*\])\)/)
      const items = match ? JSON.parse(match[1]) : []
      return { ok: true, result: runtime.apply(items) }
    }
    if (code.includes('.collect(')) {
      if (!runtime) return { ok: false, error: 'bilingual_runtime_missing' }
      const match = code.match(/runtime\.collect\((\d+)\)/)
      const limit = match ? Number(match[1]) : 24
      return { ok: true, result: runtime.collect(limit) }
    }
    return { ok: false, error: 'unexpected_script' }
  })
  return { executeJavaScriptInIsolatedWorld, getRuntime: () => runtime }
}

afterEach(() => {
  delete (globalThis as { __GLASSNEWS_BILINGUAL__?: unknown }).__GLASSNEWS_BILINGUAL__
})

describe('R14 reader bilingual · DOM runtime extraction', () => {
  it('collects block-level prose and skips code, nav, footer, short, numeric and target-language blocks', () => {
    const doc = makeDoc(`
      <article>
        <h1>Breaking News From The Field</h1>
        <p>This is a full English paragraph that should be translated.</p>
        <pre><code>const skip = true</code></pre>
        <nav><p>Navigation link text should be ignored</p></nav>
        <footer><p>Footer legal text should be ignored entirely</p></footer>
        <p>12345 67890</p>
        <p>ok</p>
        <p>这是一段已经是中文的正文内容，不需要再翻译。</p>
        <ul><li>List item worth translating here</li></ul>
        <blockquote>Quoted sentence from the article body.</blockquote>
        <p data-gn-bilingual="translation">Already injected translation node</p>
      </article>
    `)
    const runtime = createBilingualDomRuntime(doc, { targetLang: 'zh-CN' })
    const collected = runtime.collect(20)
    const texts = collected.slots.map((slot) => slot.text)
    expect(texts).toContain('Breaking News From The Field')
    expect(texts).toContain('This is a full English paragraph that should be translated.')
    expect(texts).toContain('List item worth translating here')
    expect(texts).toContain('Quoted sentence from the article body.')
    expect(texts.some((text) => text.includes('const skip'))).toBe(false)
    expect(texts.some((text) => text.includes('Navigation link'))).toBe(false)
    expect(texts.some((text) => text.includes('Footer legal'))).toBe(false)
    expect(texts.some((text) => text.includes('12345'))).toBe(false)
    expect(texts.some((text) => text.includes('中文'))).toBe(false)
    expect(texts.some((text) => text.includes('Already injected'))).toBe(false)
    expect(collected.stats.total).toBe(4)
    expect(collected.stats.pending).toBe(4)
  })

  it('prioritizes blocks inside the current viewport and keeps out-of-view blocks behind them', () => {
    const doc = makeDoc(`
      <p id="far-bottom">Far below the fold paragraph needs translation later.</p>
      <p id="near-top">Top paragraph visible in the viewport right now.</p>
      <p id="below">Just below viewport but still near the current screen.</p>
      <p id="much-lower">Even further below the viewport edge in document.</p>
    `)
    const far = doc.querySelector('#far-bottom')!
    const near = doc.querySelector('#near-top')!
    const below = doc.querySelector('#below')!
    const lower = doc.querySelector('#much-lower')!
    setRect(near, 20, 80)
    setRect(below, 860, 920)
    setRect(lower, 1600, 1680)
    setRect(far, 3000, 3080)
    const runtime = createBilingualDomRuntime(doc, { targetLang: 'zh-CN' })
    const collected = runtime.collect(2)
    expect(collected.slots.map((slot) => slot.text)).toEqual([
      'Top paragraph visible in the viewport right now.',
      'Just below viewport but still near the current screen.',
    ])
    expect(collected.slots[0].inView).toBe(true)
    const all = runtime.collect(10)
    expect(all.slots[0].text).toBe('Top paragraph visible in the viewport right now.')
    expect(all.slots[2].inView).toBe(false)
    expect(all.slots[3].text).toBe('Far below the fold paragraph needs translation later.')
  })

  it('writes translations with textContent only, preventing HTML/XSS injection', () => {
    const doc = makeDoc('<p id="p">Original English sentence for translation.</p>')
    const runtime = createBilingualDomRuntime(doc, { targetLang: 'zh-CN' })
    const slot = runtime.collect(1).slots[0]
    const malicious = '<img src=x onerror="window.__pwned=1"><script>alert(1)</script>'
    const applied = runtime.apply([{ slotId: slot.slotId, text: malicious, hash: slot.hash }])
    expect(applied.applied).toBe(1)
    const span = doc.querySelector('[data-gn-bilingual="translation"]')!
    expect(span).not.toBeNull()
    expect(span.textContent).toBe(malicious)
    expect(span.querySelector('img')).toBeNull()
    expect(span.querySelector('script')).toBeNull()
    expect(span.children.length).toBe(0)
    expect(runtime.apply([{ slotId: 'missing-slot', text: 'ignored' }]).applied).toBe(0)
  })

  it('restores the original article node tree completely on restore()', () => {
    const doc = makeDoc('<article><p id="a">First paragraph to translate here.</p><ul><li id="b">List item to translate here.</li></ul></article>')
    const before = doc.body.innerHTML
    const runtime = createBilingualDomRuntime(doc, { targetLang: 'zh-CN' })
    const slots = runtime.collect(5).slots
    runtime.apply(slots.map((slot) => ({ slotId: slot.slotId, text: `译文 ${slot.slotId}`, hash: slot.hash })))
    expect(doc.querySelectorAll('[data-gn-bilingual="translation"]').length).toBe(2)
    expect(doc.querySelectorAll('[data-gn-bilingual-source]').length).toBe(2)
    const restored = runtime.restore()
    expect(restored.removed).toBe(2)
    expect(doc.querySelectorAll('[data-gn-bilingual]').length).toBe(0)
    expect(doc.querySelectorAll('[data-gn-bilingual-source]').length).toBe(0)
    expect(doc.body.innerHTML).toBe(before)
  })

  it('re-injects cleanly through the generated isolated-world script source', () => {
    const doc = makeDoc('<p>Generated script translation source test.</p>')
    const runSource = new Function('document', `return ${buildBilingualRuntimeSource('zh-CN')}`)
    const boot = runSource(doc) as { ok: boolean; stats: { total: number } }
    expect(boot.ok).toBe(true)
    expect(boot.stats.total).toBe(1)
    const collect = new Function(`return ${buildBilingualCollectScript(3)}`)() as { ok: boolean; result: BilingualCollectResult }
    expect(collect.ok).toBe(true)
    const slot = collect.result.slots[0]
    const apply = new Function(`return ${buildBilingualApplyScript([{ slotId: slot.slotId, text: '生成的译文', hash: slot.hash }])}`)() as { ok: boolean; result: { applied: number } }
    expect(apply.result.applied).toBe(1)
    expect(doc.querySelector('[data-gn-bilingual="translation"]')?.textContent).toBe('生成的译文')
    const restore = new Function(`return ${buildBilingualRestoreScript()}`)() as { ok: boolean; result: { removed: number } }
    expect(restore.result.removed).toBe(1)
    expect(doc.querySelector('[data-gn-bilingual]')).toBeNull()
  })
})

describe('R14 reader bilingual · main-process scheduler', () => {
  const settings = {
    translation: { targetLang: 'zh-CN', style: 'editorial', deeplTier: 'free' },
    sources: { networkMode: 'cn-direct' },
    byok: { providers: [], slots: {} },
  }

  function setup(html: string, translateImpl?: (request: TranslationBatchRequest) => Promise<TranslationBatchResponse>) {
    const doc = makeDoc(html)
    const fake = createFakeWebContents(doc)
    const states: unknown[] = []
    const translate = vi.fn(translateImpl ?? (async (request: TranslationBatchRequest): Promise<TranslationBatchResponse> => ({
      ok: true,
      engineLabel: '免费直译 · 测试通道',
      items: request.units.map((unit) => ({ unitId: unit.unitId, translatedText: `译:${unit.text}` })),
    })))
    const scheduler = new ReaderBilingualScheduler({
      getWebContents: () => fake as unknown as WebContents,
      getSettings: () => settings,
      onStateChange: (state) => states.push(state),
      translate,
    })
    return { doc, fake, translate, scheduler, states }
  }

  it('translates unique blocks once (dedupe identical text), applies pure text and completes', async () => {
    const { doc, translate, scheduler, states } = setup(`
      <p>Unique paragraph number one.</p>
      <p>Unique paragraph number one.</p>
      <p>Second distinct paragraph here.</p>
    `)
    const state = await scheduler.start()
    expect(state.active).toBe(true)
    expect(state.status).toBe('complete')
    expect(state.translated).toBe(3)
    expect(state.pending).toBe(0)
    expect(translate).toHaveBeenCalledTimes(1)
    expect(translate.mock.calls[0][0].units).toHaveLength(2)
    expect(translate.mock.calls[0][0].engine).toBe('free-direct')
    const spans = doc.querySelectorAll('[data-gn-bilingual="translation"]')
    expect(spans.length).toBe(3)
    for (const span of Array.from(spans)) {
      expect(span.textContent?.startsWith('译:')).toBe(true)
      expect(span.children.length).toBe(0)
    }
    expect(states.length).toBeGreaterThan(0)
    scheduler.dispose()
  })

  it('reuses cached translations on restore + restart with zero extra translation requests', async () => {
    const { doc, translate, scheduler } = setup('<p>Cacheable paragraph for repeated viewing.</p>')
    const first = await scheduler.start()
    expect(first.status).toBe('complete')
    expect(translate).toHaveBeenCalledTimes(1)
    await scheduler.restore()
    expect(doc.querySelectorAll('[data-gn-bilingual]').length).toBe(0)
    const second = await scheduler.start()
    expect(second.status).toBe('complete')
    expect(second.translated).toBe(1)
    expect(translate).toHaveBeenCalledTimes(1)
    expect(doc.querySelector('[data-gn-bilingual="translation"]')?.textContent).toContain('Cacheable paragraph')
    await scheduler.restore()
    scheduler.dispose()
  })

  it('invalidates in-flight work with a generation token on navigation/restore', async () => {
    let resolveTranslation: ((value: TranslationBatchResponse) => void) | null = null
    const pending = new Promise<TranslationBatchResponse>((resolve) => { resolveTranslation = resolve })
    const { doc, scheduler } = setup('<p>In-flight paragraph that must be discarded.</p>', async () => pending)
    const started = scheduler.start()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(scheduler.getState().status).toBe('running')
    scheduler.handleNavigation()
    resolveTranslation!({ ok: true, engineLabel: 'late', items: [{ unitId: 'late', translatedText: '晚到译文' }] })
    await started
    expect(scheduler.getState().status).toBe('idle')
    expect(scheduler.getState().active).toBe(false)
    expect(doc.querySelectorAll('[data-gn-bilingual="translation"]').length).toBe(0)
    scheduler.dispose()
  })

  it('switches engine to DeepL by re-injecting and re-translating with the new engine key', async () => {
    const { doc, translate, scheduler } = setup('<p>Engine switch paragraph for bilingual reader.</p>')
    await scheduler.start()
    expect(translate).toHaveBeenCalledTimes(1)
    const state = await scheduler.switchEngine('deepl')
    expect(state.engine).toBe('deepl')
    expect(state.status).toBe('complete')
    expect(translate).toHaveBeenCalledTimes(2)
    expect(translate.mock.calls[1][0].engine).toBe('deepl')
    expect(doc.querySelector('[data-gn-bilingual="translation"]')?.textContent).toContain('Engine switch paragraph')
    await scheduler.restore()
    await scheduler.switchEngine('byok-llm')
    expect(scheduler.getState().engine).toBe('byok-llm')
    scheduler.dispose()
  })

  it('surfaces a clear error when AI translation is selected without a configured provider', async () => {
    const { translate, scheduler } = setup('<p>Byok without provider should surface an error.</p>')
    const state = await scheduler.start('byok-llm')
    expect(state.status).toBe('error')
    expect(state.active).toBe(false)
    expect(state.error).toContain('未配置')
    expect(translate).not.toHaveBeenCalled()
    scheduler.dispose()
  })
})

describe('R14 reader bilingual · native reader mute and state regression', () => {
  it('tracks media playback, toggles mute and exposes bilingual state in ReaderWebState', async () => {
    const addChildView = vi.fn()
    const send = vi.fn((_channel: string, _state: ReaderWebState) => {})
    const win = { isDestroyed: () => false, contentView: { addChildView }, webContents: { isDestroyed: () => false, send } }
    const reader = createReaderWebController(() => win as unknown as Electron.BrowserWindow)
    await reader.open('https://example.org/article', { x: 40, y: 40, width: 800, height: 600 })
    const view = addChildView.mock.calls[0][0] as { webContents: ReturnType<typeof mockWebContents> & { emit: (event: string) => void } }
    const wc = view.webContents
    wc.emit('did-navigate', {}, 'https://example.org/article')
    wc.emit('did-stop-loading')
    wc.emit('media-started-playing')
    const current = () => send.mock.calls.at(-1)![1]
    expect(current().audible).toBe(true)
    expect(current().muted).toBe(false)
    expect(current().bilingual).toMatchObject({ active: false, status: 'idle', engine: 'free-direct' })
    expect(reader.toggleMute()).toBe(true)
    expect(current().muted).toBe(true)
    expect(wc.setAudioMuted).toHaveBeenLastCalledWith(true)
    expect(reader.toggleMute()).toBe(false)
    expect(current().muted).toBe(false)
    expect(wc.setAudioMuted).toHaveBeenLastCalledWith(false)
    wc.emit('media-paused')
    expect(current().audible).toBe(false)
    reader.destroy()
  })
})
