import { describe, expect, it, vi } from 'vitest'
import type { HttpOptions } from '@capacitor/core'
import { createMobileFetch, createSelfHostedMobileFetch, fetchSafeMobileImage } from '@/mobile/native/http-bridge'
import type { BoundHttpPolicy } from '@/mobile/native/bound-http-bridge'

describe('mobile checked HTTP adapter contract (offline)', () => {
  const ok = (url: string) => ({ status: 200, data: 'ok', headers: {}, url })
  it('binds each ordinary public redirect separately and forwards the request cancellation signal', async () => {
    const source = 'https://news.example.com/feed'; const next = 'https://news.example.net/feed'
    const boundRequest = vi.fn(async (req: HttpOptions, _policy: BoundHttpPolicy, _signal?: AbortSignal) =>
      req.url === source ? { status: 302, data: '', headers: { location: next }, url: source } : ok(next))
    const nativeRequest = vi.fn(async (req: HttpOptions) => ok(req.url))
    const adapter = createMobileFetch({ isNative: true, maxBytes: 321, nativeRequest, boundRequest })
    const controller = new AbortController()
    expect(await (await adapter(source, { signal: controller.signal })).text()).toBe('ok')
    expect(boundRequest.mock.calls.map(c => c[0].url)).toEqual([source, next])
    for (const [, policy, signal] of boundRequest.mock.calls) {
      expect(policy).toMatchObject({ scope: 'public', allowLan: false, userInitiated: false, maxBytes: 321 })
      expect(signal).toBe(controller.signal)
    }
    expect(nativeRequest).not.toHaveBeenCalled()
  })
  it('dispatches authenticated WebDAV to its own scope with no automatic redirect', async () => {
    const url = 'https://dav.example.com/store'
    const boundRequest = vi.fn(async (req: HttpOptions, _policy: BoundHttpPolicy) =>
      ({ ...ok(req.url), status: 307, headers: { location: 'https://dav.example.com/updated' } }))
    const nativeRequest = vi.fn(async (req: HttpOptions) => ok(req.url))
    const adapter = createSelfHostedMobileFetch({ isNative: true, allowLanSelfHosted: true,
      userInitiatedLocalNetwork: true, maxBytes: 799, boundRequest, nativeRequest })
    await expect(adapter(url)).rejects.toThrow(/redirect/i)
    expect(boundRequest.mock.calls).toHaveLength(1)
    expect(boundRequest.mock.calls[0]?.[0]).toMatchObject({ url, disableRedirects: true })
    expect(boundRequest.mock.calls[0]?.[1]).toMatchObject({ scope: 'webdav', allowLan: true, userInitiated: true, maxBytes: 799 })
    expect(nativeRequest).not.toHaveBeenCalled()
  })
  it('requests bounded image data over the checked adapter and supports abort', async () => {
    const url = 'https://media.example.com/cover.png'
    const controller = new AbortController()
    const boundRequest = vi.fn(async (_req: HttpOptions, _policy: BoundHttpPolicy, _signal?: AbortSignal) =>
      ({ url, status: 200, headers: { 'content-type':'image/png' }, data: 'AQID' }))
    const nativeRequest = vi.fn(async (req: HttpOptions) => ok(req.url))
    expect(await fetchSafeMobileImage(url, { isNative: true, boundRequest, nativeRequest, signal: controller.signal }))
      .toBe('data:image/png;base64,AQID')
    expect(boundRequest.mock.calls[0]?.[1]).toMatchObject({ scope: 'public', maxBytes: 3145728 })
    expect(boundRequest.mock.calls[0]?.[2]).toBe(controller.signal)
    expect(nativeRequest).not.toHaveBeenCalled()
  })
})
