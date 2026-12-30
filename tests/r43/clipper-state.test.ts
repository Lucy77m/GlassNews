import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLIP_MAX_FEEDS } from '../../src/contracts/r37'
import { parseGlassNewsDeepLink } from '../../electron/deep-link-service'

vi.mock('electron', () => ({ app: { isPackaged: false, setAsDefaultProtocolClient: () => true, removeAsDefaultProtocolClient: () => true } }))

const SRC = resolve(__dirname, '../../extensions/glassnews-clipper/src')
const read = (name: string) => readFileSync(resolve(SRC, name), 'utf8')
const messages = JSON.parse(read('_locales/zh_CN/messages.json')) as Record<string, { message: string }>
const feed = (name: string) => `https://example.com/${name}.xml`
const FEEDS = [feed('one'), feed('two'), feed('three')]

type Popup = {
  document: Document
  fetch: ReturnType<typeof vi.fn>
  launched: string[]
  click: (selector: string) => Promise<void>
  status: () => string
  busy: () => boolean
  pick: (url: string) => void
  attach: () => void
  sentFeeds: (call?: number) => string[]
}

/** The real popup files in a page of their own. Chrome, the network and the clock are stand-ins. */
async function openPopup(feeds: string[] = FEEDS): Promise<Popup> {
  const { document, window } = parseHTML(read('popup.html'))
  Object.defineProperty(document, 'readyState', { value: 'complete' })
  const launched: string[] = []
  window.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { launched.push(this.getAttribute('href') ?? '') }
  const store = (values: Record<string, unknown>) => ({
    get: (_keys: string[], done: (data: unknown) => void) => done(values), set: (_data: unknown, done: () => void) => done(),
    remove: (_keys: string[], done: () => void) => done(),
  })
  const page = {
    supported: true, url: 'https://example.com/story', title: '报道', quote: '摘录',
    feeds: feeds.map((url) => ({ url, title: '' })),
  }
  const answers = [undefined, page]
  const snapshot = { html: '<p>正文</p>', truncated: false }
  const fetch = vi.fn()
  const sandbox = {
    document, window, URL, console, AbortController, setTimeout, clearTimeout, fetch, navigator: {}, Blob,
    chrome: {
      runtime: {},
      i18n: { getMessage: (key: string) => messages[key]?.message ?? '', getUILanguage: () => 'zh-CN' },
      storage: { local: store({ bridgePort: 47621, bridgeToken: 'synthetic-token' }), session: store({}) },
      tabs: { query: (_query: unknown, done: (tabs: unknown[]) => void) => done([{ id: 7 }]) },
      scripting: { executeScript: (_details: unknown, done: (results: unknown[]) => void) =>
        done([{ result: answers.length ? answers.shift() : snapshot }]) },
    },
  }
  vm.createContext(sandbox)
  for (const name of ['clip-builder.js', 'popup.js']) vm.runInContext(read(name), sandbox, { filename: name })
  await vi.advanceTimersByTimeAsync(0)
  const one = <T extends Element>(selector: string) => document.querySelector(selector) as unknown as T
  return {
    document: document as unknown as Document, fetch, launched,
    async click(selector) {
      one<HTMLElement>(selector).dispatchEvent(new window.Event('click', { bubbles: true }) as unknown as Event)
      await vi.advanceTimersByTimeAsync(0)
    },
    status: () => one('#action-status').textContent ?? '',
    busy: () => one<HTMLButtonElement>('[data-intent="read"]').disabled,
    pick(url) {
      for (const radio of document.querySelectorAll('input[name="feed-choice"]') as unknown as HTMLInputElement[]) {
        if (radio.value === url) radio.setAttribute('checked', '')
        else radio.removeAttribute('checked')
        radio.checked = radio.value === url
      }
    },
    attach() { one<HTMLInputElement>('#attach-snapshot').checked = true },
    sentFeeds: (call = 0) => JSON.parse(String((fetch.mock.calls[call][1] as RequestInit).body)).feeds as string[],
  }
}
const answer = (status: number, body: unknown = null) => new Response(body === null ? null : JSON.stringify(body), { status })
const text = (key: string) => messages[key].message
const SEND = '[data-intent="feed"]'
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('R43-31 the feed picked in the extension', () => {
  it.each([[FEEDS[0], FEEDS], [FEEDS[1], [FEEDS[1], FEEDS[0], FEEDS[2]]]])('comes first on both ways (%s)', async (picked, order) => {
    const popup = await openPopup()
    popup.pick(picked)
    await popup.click(SEND)
    expect(parseGlassNewsDeepLink(popup.launched[0])).toMatchObject({ ok: true, route: { kind: 'clip', feed: picked } })
    expect(popup.fetch).not.toHaveBeenCalled()
    popup.attach()
    popup.fetch.mockResolvedValue(answer(202, { ok: true }))
    await popup.click(SEND)
    expect(popup.sentFeeds()).toEqual(order)
  })

  it('drops repeats before it counts, and never drops the picked one', async () => {
    const popup = await openPopup()
    const { orderFeeds } = (vm.runInNewContext(read('clip-builder.js') + ';globalThis.GlassNewsClipBuilder', { URL })) as {
      orderFeeds: (selected: string | undefined, feeds: string[]) => string[]
    }
    const many = Array.from({ length: 14 }, (_, index) => feed('n' + index))
    const ordered = [...orderFeeds(many[13], [many[0], many[0], ...many])]
    expect(ordered).toHaveLength(CLIP_MAX_FEEDS)
    expect(ordered.slice(0, 3)).toEqual([many[13], many[0], many[1]])
    expect([...orderFeeds('', [])]).toEqual([])
    expect([...orderFeeds('http://127.0.0.1/feed', [FEEDS[0]])]).toEqual([FEEDS[0]])
    expect(popup.busy()).toBe(false)
  })

  it('sends a page without feeds as before', async () => {
    const popup = await openPopup([])
    popup.attach()
    popup.fetch.mockResolvedValue(answer(202))
    await popup.click('[data-intent="read"]')
    expect(popup.sentFeeds()).toBeUndefined()
    expect(popup.status()).toContain(text('feedbackBridgeSent'))
  })
})

describe('R43-32 waiting for the bridge', () => {
  const open = async () => { const popup = await openPopup(); popup.attach(); return popup }

  it('releases the buttons and says the result is unknown when nothing answers', async () => {
    const popup = await open()
    popup.fetch.mockImplementation(() => new Promise(() => {}))
    await popup.click(SEND)
    await wait(14_000)
    expect(popup.busy()).toBe(true)
    await popup.click(SEND)
    expect(popup.fetch).toHaveBeenCalledTimes(1)
    await wait(1_100)
    expect(popup.busy()).toBe(false)
    expect(popup.status()).toBe(text('errorBridgeTimeout'))
    expect((popup.fetch.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(true)
    await wait(60_000)
    expect(popup.fetch).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('counts a slow answer body in the same deadline', async () => {
    const popup = await open()
    popup.fetch.mockResolvedValue({ status: 429, json: () => new Promise(() => {}) })
    await popup.click(SEND)
    await wait(15_100)
    expect(popup.busy()).toBe(false)
    expect(popup.status()).toBe(text('errorBridgeTimeout'))
  })

  it('ignores an answer that comes too late, also while a second try is running', async () => {
    const popup = await open()
    const late: Array<(value: Response) => void> = []
    popup.fetch.mockImplementation(() => new Promise((done) => { late.push(done) }))
    await popup.click(SEND)
    await wait(15_100)
    await popup.click(SEND)
    expect(popup.fetch).toHaveBeenCalledTimes(2)
    late[0](answer(401))
    await wait(0)
    expect(popup.busy()).toBe(true)
    expect(popup.status()).toBe(text('feedbackBridgeSending'))
    late[1](answer(202))
    await wait(0)
    expect(popup.busy()).toBe(false)
    expect(popup.status()).toContain(text('feedbackBridgeSent'))
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([
    [202, null, 'feedbackBridgeSent'], [400, null, 'errorBridgeRejected'], [401, null, 'errorBridgeAuth'], [403, null, 'errorBridgeOrigin'],
    [413, null, 'errorSnapshotTooLarge'], [429, { error: 'queue_full' }, 'errorBridgeQueueFull'], [429, null, 'errorBridgeRateLimit'],
    [500, null, 'errorGeneric'],
  ])('explains answer %i %j and leaves no timer', async (status, body, key) => {
    const popup = await open()
    popup.fetch.mockResolvedValue(answer(status, body))
    await popup.click(SEND)
    expect(popup.status()).toBe(text(key))
    expect(popup.busy()).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('tells an unreachable bridge from a silent one', async () => {
    const popup = await open()
    popup.fetch.mockRejectedValue(new TypeError('refused'))
    await popup.click(SEND)
    expect(popup.status()).toBe(text('errorBridgeNetwork'))
  })

  it('keeps the shorter limit of the connection test', async () => {
    const popup = await open()
    popup.fetch.mockImplementation(() => new Promise(() => {}))
    await popup.click('#bridge-test')
    await wait(3_600)
    expect(popup.document.getElementById('bridge-status')!.textContent).toBe(text('bridgeTestFail'))
  })
})
