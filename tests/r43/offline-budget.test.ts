import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cacheArticleOffline, downloadOfflineMediaImage, MAX_OFFLINE_IMAGE_BYTES, unpinArticleOffline } from '../../electron/backend/offline-media'
import type { FetchLike } from '../../electron/backend/net-client'
import { openWorkbench } from './fixtures'

vi.mock('electron', () => ({ app: { getPath: () => join(tmpdir(), 'glassnews-r43-offline-budget') } }))

const CHUNK = 64 * 1024
const LIMIT = MAX_OFFLINE_IMAGE_BYTES
const FULL = LIMIT / CHUNK
let dir: string

/** A body that counts what is taken from it, handing over one chunk only when asked. */
function source(sizes: number[], onChunk?: (index: number) => void) {
  const seen = { chunks: 0, canceled: 0 }
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (seen.chunks === sizes.length) { controller.close(); return }
      const index = seen.chunks++
      controller.enqueue(new Uint8Array(sizes[index]).fill(1))
      onChunk?.(index)
    },
    cancel() { seen.canceled += 1 },
  }, { highWaterMark: 0 })
  return { seen, body }
}
const respond = (body: ReadableStream | null, init: { status?: number; type?: string; length?: number; location?: string } = {}) => new Response(body, {
  status: init.status ?? 200,
  headers: {
    'content-type': init.type ?? 'image/png',
    ...(init.length === undefined ? {} : { 'content-length': String(init.length) }),
    ...(init.location ? { location: init.location } : {}),
  },
})
const fetchOf = (answer: (url: string) => Response) => (async (url: string) => answer(url)) as unknown as FetchLike
const download = (response: Response, options = {}) =>
  downloadOfflineMediaImage('https://img.example.com/a.png', { offlineMediaDir: dir, fetcher: fetchOf(() => response), ...options })
const chunks = (count: number, last?: number) => [...Array.from({ length: count }, () => CHUNK), ...(last ? [last] : [])]

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'gn-r43-budget-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('R43-14 offline images stay within 2 MiB while they are read', () => {
  it.each([
    ['one byte under', [...chunks(FULL - 1), CHUNK - 1], LIMIT - 1],
    ['exactly at', chunks(FULL), LIMIT],
  ])('keeps an image %s the limit', async (_name, sizes, bytes) => {
    const { seen, body } = source(sizes)
    expect((await download(respond(body)))?.bytes).toBe(bytes)
    expect(seen.chunks).toBe(sizes.length)
    expect(readdirSync(dir)).toHaveLength(1)
  })

  it.each([
    ['no declared length', undefined],
    ['a length that is too small', 100],
    ['a length that is not a number', Number.NaN],
  ])('stops at the first chunk over the limit with %s', async (_name, length) => {
    const { seen, body } = source([...chunks(FULL), 1, ...chunks(50)])
    expect(await download(respond(body, { length }))).toBeNull()
    expect(seen).toEqual({ chunks: FULL + 1, canceled: 1 })
    expect(readdirSync(dir)).toEqual([])
  })

  it('stops after one chunk when that chunk alone is too big', async () => {
    const { seen, body } = source([LIMIT + 1, CHUNK])
    expect(await download(respond(body))).toBeNull()
    expect(seen).toEqual({ chunks: 1, canceled: 1 })
  })

  it.each([
    ['a declared length over the limit', { length: LIMIT + 1 }],
    ['a failed request', { status: 404 }],
    ['another type', { type: 'image/svg+xml' }],
  ])('reads nothing from %s and lets it go', async (_name, init) => {
    const { seen, body } = source(chunks(3))
    expect(await download(respond(body, init))).toBeNull()
    expect(seen).toEqual({ chunks: 0, canceled: 1 })
    expect(readdirSync(dir)).toEqual([])
  })

  it('lets a redirect to a private address go without reading it', async () => {
    const { seen, body } = source(chunks(3))
    expect(await download(respond(body, { status: 302, location: 'http://127.0.0.1/a.png' }))).toBeNull()
    expect(seen).toEqual({ chunks: 0, canceled: 1 })
  })

  it('stops between two chunks when the article is no longer wanted', async () => {
    let wanted = true
    const { seen, body } = source(chunks(20), (index) => { if (index === 2) wanted = false })
    expect(await download(respond(body), { shouldCancel: () => !wanted })).toBeNull()
    expect(seen).toEqual({ chunks: 3, canceled: 1 })
    expect(readdirSync(dir)).toEqual([])
  })

  it('gives up on a body that stalls', async () => {
    let canceled = 0
    const body = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array(10)) }, cancel() { canceled += 1 },
    })
    expect(await download(respond(body), { timeoutMs: 40 })).toBeNull()
    expect(canceled).toBe(1)
    expect(readdirSync(dir)).toEqual([])
  })

  describe('in an article', () => {
    const PAGE = 'https://news.example.com/story'
    const image = (name: string) => `https://img.example.com/${name}.png`
    const open = (names: string[]) => {
      const db = openWorkbench()
      db.prepare(`INSERT INTO article_cache (url_hash, url, title, blocks_json, plain_text, excerpt, status, fetched_at)
        VALUES ('seed', ?, '报道', ?, '正文', '', 'ok', '2026-12-30T00:00:00Z')`)
        .run(PAGE, JSON.stringify(names.map((name) => ({ type: 'image', proxyUrl: image(name), originalUrl: image(name), alt: '' }))))
      return db
    }

    it('keeps the text and the good images next to one that is too big, three at a time', async () => {
      const db = open(['a', 'huge', 'b', 'c', 'd'])
      const huge = source(chunks(FULL + 20))
      let running = 0
      let most = 0
      const fetcher = (async (url: string) => {
        most = Math.max(most, ++running)
        await new Promise((resolve) => setTimeout(resolve, 5))
        running -= 1
        return respond(url === image('huge') ? huge.body : source([CHUNK]).body)
      }) as unknown as FetchLike
      const result = await cacheArticleOffline({ url: PAGE, title: '报道' }, { db, offlineMediaDir: dir, fetcher })
      expect(result).toMatchObject({ ok: true, mediaCount: 4, mediaBytes: 4 * CHUNK })
      expect(huge.seen).toEqual({ chunks: FULL + 1, canceled: 1 })
      expect(most).toBe(3)
      expect(readdirSync(dir)).toHaveLength(4)
      expect(db.prepare('SELECT plain_text AS text, offline_pinned AS pinned FROM article_cache').get()).toMatchObject({ text: '正文', pinned: 1 })
      db.close()
    })

    it('stops all three downloads when the article is removed', async () => {
      const db = open(['a', 'b', 'c'])
      const bodies = [0, 1, 2].map(() => source(chunks(30), (index) => { if (index === 4) unpinArticleOffline(PAGE, { db }) }))
      let next = 0
      const result = await cacheArticleOffline({ url: PAGE, title: '报道' }, {
        db, offlineMediaDir: dir, fetcher: fetchOf(() => respond(bodies[next++].body)),
      })
      expect(result.ok).toBe(false)
      for (const { seen } of bodies) {
        expect(seen.chunks).toBeLessThanOrEqual(6)
        expect(seen.canceled).toBe(1)
      }
      expect(readdirSync(dir)).toEqual([])
      expect(db.prepare('SELECT offline_pinned AS pinned FROM article_cache').get()?.pinned).toBe(0)
      db.close()
    })
  })
})
