import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computeEmbeddingRerank } from '../../electron/backend/embedding-reranker'
import { proxyImage } from '../../electron/backend/image-proxy'
import { getBackendFetch, type FetchLike } from '../../electron/backend/net-client'

vi.mock('../../electron/backend/net-client', () => ({ getBackendFetch: vi.fn() }))

const MiB = 1024 * 1024
const settings = {
  enabled: true,
  provider: 'ollama' as const,
  baseUrl: 'https://models.example.org',
  model: 'fixture-embedding',
}
const original = 'https://images.example.org/news.png'

function measuredResponse(sizes: number[], headers: HeadersInit = {}) {
  let next = 0
  const cancel = vi.fn()
  const response = new Response(new ReadableStream<Uint8Array>({
    pull(controller) {
      if (next === sizes.length) controller.close()
      else controller.enqueue(new Uint8Array(sizes[next++]))
    },
    cancel,
  }, { highWaterMark: 0 }), { headers })
  return { response, cancel, chunksRead: () => next }
}

beforeEach(() => vi.resetAllMocks())

describe('R30 A-06 embedding transport and response budget', () => {
  it('chooses the existing desktop backend route and decodes the successful bounded stream', async () => {
    const routed = vi.fn<FetchLike>().mockResolvedValue(Response.json({ embeddings: [[1, 0], [1, 0]] }))
    vi.mocked(getBackendFetch).mockReturnValue(routed)
    const result = await computeEmbeddingRerank('first headline', 'second headline', 0.2, { settings })
    const endpoint = 'https://models.example.org/api/embed'
    expect(getBackendFetch).toHaveBeenCalledExactlyOnceWith(endpoint)
    expect(routed).toHaveBeenCalledExactlyOnceWith(endpoint, expect.objectContaining({
      method: 'POST', redirect: 'error', signal: expect.any(AbortSignal),
      body: JSON.stringify({ model: 'fixture-embedding', input: ['first headline', 'second headline'] }),
    }))
    expect(result).toEqual({ applied: true, score: 0.56, cacheHits: 0 })
  })

  it('rejects a declared response over 2 MiB before asking the stream for a chunk', async () => {
    const bounded = measuredResponse([128], { 'content-length': String(2 * MiB + 1) })
    const fetchImpl = vi.fn<FetchLike>().mockResolvedValue(bounded.response)
    await expect(computeEmbeddingRerank('left', 'right', 0.2, { settings, fetchImpl }))
      .resolves.toEqual({ applied: false, reason: 'error' })
    expect(bounded.chunksRead()).toBe(0)
    expect(bounded.cancel).toHaveBeenCalledOnce()
    expect(getBackendFetch).not.toHaveBeenCalled()
  })

  it('stops a headerless response at 2 MiB and does not consume the remaining bytes', async () => {
    const bounded = measuredResponse([MiB, MiB, 1, 1])
    const fetchImpl = vi.fn<FetchLike>().mockResolvedValue(bounded.response)
    await expect(computeEmbeddingRerank('left', 'right', 0.2, { settings, fetchImpl }))
      .resolves.toEqual({ applied: false, reason: 'error' })
    expect(bounded.chunksRead()).toBe(3)
    expect(bounded.cancel).toHaveBeenCalledOnce()
    expect(bounded.response.body?.locked).toBe(false)
  })

  it('keeps the same embedding timeout and releases a pending body reader', async () => {
    vi.useFakeTimers()
    try {
      let started!: () => void
      const pulling = new Promise<void>((resolve) => { started = resolve })
      const cancel = vi.fn()
      const response = new Response(new ReadableStream<Uint8Array>({ pull: started, cancel }, { highWaterMark: 0 }))
      const fetchImpl = vi.fn<FetchLike>().mockResolvedValue(response)
      const result = computeEmbeddingRerank('left', 'right', 0.2, { settings, fetchImpl, timeoutMs: 500 })
      await pulling
      await vi.advanceTimersByTimeAsync(500)
      await expect(result).resolves.toEqual({ applied: false, reason: 'timeout' })
      expect(cancel).toHaveBeenCalledOnce()
      expect(response.body?.locked).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('R30 A-09 image proxy response budget', () => {
  it('still returns the same data URL after the existing manual redirect for a normal PNG', async () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZV+0AAAAASUVORK5CYII='
    const actual = Uint8Array.from(Buffer.from(png, 'base64'))
    const final = 'https://images.example.org/assets/news.png'
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: final } }))
      .mockResolvedValueOnce(new Response(actual, { headers: { 'content-type': 'image/png', 'content-length': String(actual.length) } }))
    await expect(proxyImage(original, fetcher)).resolves.toEqual({
      ok: true, contentType: 'image/png', dataUrl: 'data:image/png;base64,' + png,
    })
    expect(fetcher.mock.calls.map(([url, init]) => [String(url), init?.redirect])).toEqual([[original, 'manual'], [final, 'manual']])
  })

  it('rejects a declared image above 8 MiB without reading the body', async () => {
    const measured = measuredResponse([128], { 'content-type': 'image/png', 'content-length': String(8 * MiB + 1) })
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(measured.response)
    await expect(proxyImage(original, fetcher)).resolves.toEqual({ ok: false, error: '图片超过 8 MB 限制' })
    expect(measured.chunksRead()).toBe(0)
    expect(measured.cancel).toHaveBeenCalledOnce()
  })

  it('cancels at 8 MiB when the image size is absent and does not consume the remaining bytes', async () => {
    const measured = measuredResponse([4 * MiB, 4 * MiB, 1, 1], { 'content-type': 'image/png' })
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(measured.response)
    await expect(proxyImage(original, fetcher)).resolves.toEqual({ ok: false, error: '图片超过 8 MB 限制' })
    expect(measured.chunksRead()).toBe(3)
    expect(measured.cancel).toHaveBeenCalledOnce()
    expect(measured.response.body?.locked).toBe(false)
  })
})
