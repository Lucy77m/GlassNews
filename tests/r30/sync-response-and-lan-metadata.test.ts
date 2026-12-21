import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ResponseByteBudgetError, capResponseByteBudget, readResponseBytesWithinBudget, readResponseTextWithinBudget,
} from '@/core/response-byte-budget'
import { WebdavClient, WEBDAV_RESPONSE_MAX_BYTES, type WebdavFetchImpl } from '@/core/webdav-client-pure'
import {
  FEED_SYNC_RESPONSE_MAX_BYTES, FreshRssClient, MinifluxClient, type FeedSyncFetchImpl,
} from '@/core/feed-sync-protocols-pure'
import { createLanSessionRequestWindow, LAN_SESSION_REQUEST_MAX_AGE_MS } from '@/core/lan-transfer-protocol-pure'

const ROOT = 'https://example.invalid'
const TEST_ID = 'fixture-local'
const now = Date.parse('2026-12-21T08:00:00.000Z')
const iso = (value: number) => new Date(value).toISOString()

function streamResponse(chunks: Uint8Array[], init: ResponseInit = {}, onCancel: () => void | Promise<void> = () => {}) {
  let read = 0
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[read++]
      if (chunk) controller.enqueue(chunk)
      else controller.close()
    },
    cancel: onCancel,
  }, { highWaterMark: 0 })
  return { response: new Response(stream, init), reads: () => read }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('R30 W5 response size, only ordinary local transport fixtures', () => {
  it('decodes split UTF-8 at the exact byte budget without asking for a second read method', async () => {
    const text = '同步完成'
    const data = new TextEncoder().encode(text)
    const source = streamResponse([data.subarray(0, 2), data.subarray(2)])
    const readText = vi.spyOn(source.response, 'text')
    const readBuffer = vi.spyOn(source.response, 'arrayBuffer')
    await expect(readResponseTextWithinBudget(source.response, data.byteLength)).resolves.toBe(text)
    expect(readText).not.toHaveBeenCalled()
    expect(readBuffer).not.toHaveBeenCalled()
    expect(source.response.body?.locked).toBe(false)
    await expect(readResponseBytesWithinBudget(new Response(null, { status: 204 }), 16)).resolves.toEqual(new Uint8Array())
    expect(capResponseByteBudget(16, 20)).toBe(16)
    expect(capResponseByteBudget(16, 8.8)).toBe(8)
  })

  it('stops a normal larger response at the declared or actual limit, without waiting for the source to cancel', async () => {
    const data = new TextEncoder().encode('普通文章内容')
    const exceeded = vi.fn(() => new Promise<void>(() => {}))
    const declared = streamResponse([data], { headers: { 'Content-Length': String(data.byteLength) } }, exceeded)
    await expect(readResponseBytesWithinBudget(declared.response, 8)).rejects.toMatchObject({ name: 'ResponseByteBudgetError', limitBytes: 8 })
    expect(exceeded).toHaveBeenCalledTimes(1)
    expect(declared.reads()).toBe(0)

    const actualCancel = vi.fn(() => new Promise<void>(() => {}))
    const actual = streamResponse([data.subarray(0, 7), data.subarray(7, 12), data.subarray(12)], {}, actualCancel)
    await expect(readResponseBytesWithinBudget(actual.response, 8)).rejects.toBeInstanceOf(ResponseByteBudgetError)
    expect(actualCancel).toHaveBeenCalledTimes(1)
    expect(actual.reads()).toBe(2)
    expect(actual.response.body?.locked).toBe(false)
  })

  it('cleans up the stream after an ordinary caller cancellation', async () => {
    const cancel = vi.fn(() => new Promise<void>(() => {}))
    const controller = new AbortController()
    const response = new Response(new ReadableStream<Uint8Array>({ cancel }, { highWaterMark: 0 }))
    const pending = readResponseTextWithinBudget(response, 16, controller.signal)
    const outcome = expect(pending).rejects.toThrow('synthetic operation canceled')
    controller.abort(new Error('synthetic operation canceled'))
    await outcome
    expect(cancel).toHaveBeenCalledOnce()
    expect(response.body?.locked).toBe(false)
  })

  it('keeps WebDAV GET, optimistic-write conflict and 404 semantics while applying the streamed ceiling', async () => {
    const body = new TextEncoder().encode('正常同步资料')
    const overflow = streamResponse([body.subarray(0, 7), body.subarray(7)])
    const canceledConflict = vi.fn()
    const conflict = streamResponse([body], { status: 412 }, canceledConflict)
    const network = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('okay', { headers: { ETag: '"fixture-a"' } }))
      .mockResolvedValueOnce(overflow.response)
      .mockResolvedValueOnce(conflict.response)
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
    vi.stubGlobal('fetch', network)
    const dav = new WebdavClient({ baseUrl: ROOT + '/dav', username: TEST_ID, password: TEST_ID, maxBytes: 8 })
    await expect(dav.getText('backup.json')).resolves.toEqual({ text: 'okay', etag: '"fixture-a"', status: 200 })
    await expect(dav.getText('backup.json')).rejects.toBeInstanceOf(ResponseByteBudgetError)
    await expect(dav.putText('backup.json', '{"version":4}', { ifMatch: '"fixture-a"' })).resolves.toMatchObject({ status: 412, conflict: true })
    expect(conflict.reads()).toBe(0)
    expect(canceledConflict).toHaveBeenCalledOnce()
    await expect(dav.getText('missing.json')).resolves.toBeNull()
    expect(network.mock.calls[2][1]).toMatchObject({ method: 'PUT', redirect: 'error', headers: { 'If-Match': '"fixture-a"' } })
    expect(network.mock.calls.every(([url]) => String(url).startsWith(ROOT + '/dav/'))).toBe(true)
  })

  it('keeps the native text adapter contract and cannot expand the default WebDAV ceiling', async () => {
    const native = vi.fn<WebdavFetchImpl>(async () => ({ ok: true, status: 200, text: '正常本地资料' }))
    const tight = new WebdavClient({ baseUrl: ROOT, username: TEST_ID, password: TEST_ID, maxBytes: 8, fetchImpl: native })
    await expect(tight.getText('/backup')).rejects.toBeInstanceOf(ResponseByteBudgetError)
    expect(native.mock.calls[0][1]).toMatchObject({ maxBytes: 8, redirect: 'error' })
    const capped = new WebdavClient({ baseUrl: ROOT, username: TEST_ID, password: TEST_ID, maxBytes: Number.MAX_SAFE_INTEGER, fetchImpl: native })
    await expect(capped.getText('/backup')).resolves.toMatchObject({ text: '正常本地资料' })
    expect(native.mock.calls[1][1].maxBytes).toBe(WEBDAV_RESPONSE_MAX_BYTES)
  })

  it('keeps a normal Miniflux entry and rejects an ordinary response above the configured ceiling', async () => {
    const payload = JSON.stringify({ entries: [{ id: 1, url: ROOT + '/story', title: '本地条目', status: 'read', starred: true }] })
    const encoder = new TextEncoder()
    const data = encoder.encode(payload)
    const excessive = encoder.encode(JSON.stringify({ entries: [{ id: 1, url: ROOT + '/story', title: '本地条目', content: '包含较长的正常内容。'.repeat(12) }] }))
    const warning = streamResponse([excessive.subarray(0, data.byteLength - 1), excessive.subarray(data.byteLength - 1)])
    vi.stubGlobal('fetch', vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(payload)).mockResolvedValueOnce(warning.response)
      .mockResolvedValueOnce(new Response('Unauthorized', { status: 401 })))
    const client = new MinifluxClient({ baseUrl: ROOT, credentials: { apiToken: TEST_ID }, maxBytes: data.byteLength })
    await expect(client.listItems({ limit: 1 })).resolves.toMatchObject([{ remoteId: '1', title: '本地条目', read: true, starred: true }])
    await expect(client.listItems({ limit: 1 })).rejects.toBeInstanceOf(ResponseByteBudgetError)
    await expect(client.listItems()).rejects.toMatchObject({ name: 'FeedSyncHttpError', status: 401 })
  })

  it('gives every FreshRSS non-binary step the bounded adapter contract while preserving authentication and normal parsing', async () => {
    const remote = '{"subscriptions":[{"id":"feed/fictional","title":"Paper","url":"' + ROOT + '/rss"}]}'
    const fetchImpl = vi.fn<FeedSyncFetchImpl>()
      .mockResolvedValueOnce({ ok: true, status: 200, text: 'Auth=fixture-only' })
      .mockResolvedValueOnce({ ok: true, status: 200, text: remote })
      .mockResolvedValueOnce({ ok: true, status: 200, text: remote + ' '.repeat(128) })
    const budget = new TextEncoder().encode(remote).length
    const client = new FreshRssClient({ baseUrl: ROOT, credentials: { username: TEST_ID, password: TEST_ID }, fetchImpl, maxBytes: budget })
    await expect(client.listSubscriptions()).resolves.toMatchObject({ feeds: [{ remoteId: 'feed/fictional', title: 'Paper' }] })
    await expect(client.listSubscriptions()).rejects.toBeInstanceOf(ResponseByteBudgetError)
    expect(fetchImpl).toHaveBeenCalledTimes(3)
    expect(fetchImpl.mock.calls.every(([, init]) => init.maxBytes === budget && init.redirect === 'error')).toBe(true)
    expect(capResponseByteBudget(FEED_SYNC_RESPONSE_MAX_BYTES, Number.MAX_SAFE_INTEGER)).toBe(4 * 1024 * 1024)
  })
})

describe('R30 W5 legal LAN v1 metadata window (no server, transport or cipher fixtures)', () => {
  it('requires the timestamp used by the normal client and accepts exactly the five-minute boundaries', () => {
    const age = LAN_SESSION_REQUEST_MAX_AGE_MS
    const receipts = createLanSessionRequestWindow()
    expect(receipts.claim({ requestId: 'lan-receipt-a', sentAt: iso(now - age) }, now)).toBe('accepted')
    expect(receipts.claim({ requestId: 'lan-receipt-b', sentAt: iso(now + age) }, now)).toBe('accepted')
    expect(receipts.claim({ requestId: 'lan-receipt-c', sentAt: iso(now - age - 1) }, now)).toBe('STALE_REQUEST')
    expect(receipts.claim({ requestId: 'lan-receipt-d', sentAt: iso(now + age + 1) }, now)).toBe('STALE_REQUEST')
    expect(receipts.claim({ requestId: 'lan-receipt-e' }, now)).toBe('STALE_REQUEST')
    expect(receipts.claim({ sentAt: iso(now) }, now)).toBe('INVALID_REQUEST')
    expect(receipts.size).toBe(2)
  })

  it('remembers an already accepted submission through its last valid instant and never evicts one to admit another', () => {
    const age = LAN_SESSION_REQUEST_MAX_AGE_MS
    const receipts = createLanSessionRequestWindow(2)
    const first = { requestId: 'lan-paper-01', sentAt: iso(now) }
    const second = { requestId: 'lan-paper-02', sentAt: iso(now + age) }
    expect(receipts.claim(first, now)).toBe('accepted')
    expect(receipts.claim(second, now)).toBe('accepted')
    expect(receipts.claim(first, now + age)).toBe('DUPLICATE_REQUEST')
    expect(receipts.claim({ requestId: 'lan-paper-03', sentAt: iso(now + age) }, now + age)).toBe('REQUEST_LIMIT')
    expect(receipts.size).toBe(2)
    expect(receipts.claim({ requestId: 'lan-paper-03', sentAt: iso(now + age + 1) }, now + age + 1)).toBe('accepted')
    expect(receipts.claim(second, now + 2 * age)).toBe('DUPLICATE_REQUEST')
    expect(receipts.size).toBe(2)
    expect(receipts.claim(first, now)).toBe('STALE_REQUEST')
    receipts.clear()
    expect(receipts.size).toBe(0)
    expect(createLanSessionRequestWindow().claim(first, now)).toBe('accepted')
  })
})
