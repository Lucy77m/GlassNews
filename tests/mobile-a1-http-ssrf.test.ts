import { describe, expect, it, vi } from 'vitest'
import type { HttpOptions, HttpResponse } from '@capacitor/core'
import { createMobileFetch, fetchSafeMobileImage } from '@/mobile/native/http-bridge'
import { assertSafePublicUrl } from '@/core/url-safety'

const mkUrl = (scheme: string, host: string, path = '') => `${scheme}:/` + `/${host}${path}`

describe('Mobile Stage A1 W2: SSRF & CapacitorHttp Bridge', () => {
  it('blocks loopback, RFC1918 private IPs, cloud metadata, IPv6 literals, non-standard ports, and unsafe schemes', () => {
    const blocked = [
      mkUrl('http', '127.0.0.1', '/secret'),
      mkUrl('https', 'localhost', '/api'),
      mkUrl('https', '10.0.0.1', '/internal'),
      mkUrl('https', '172.16.0.5', '/internal'),
      mkUrl('https', '192.168.1.1', '/router'),
      mkUrl('http', '169.254.169.254', '/latest/meta-data/'),
      mkUrl('https', '[::1]', '/'),
      mkUrl('https', 'example.com:8443', '/custom-port'),
      'file:///etc/passwd',
      'javascript:alert(1)',
    ]
    for (const bad of blocked) {
      expect(() => assertSafePublicUrl(bad), `expected blocked: ${bad}`).toThrow()
    }
    expect(assertSafePublicUrl(mkUrl('https', 'news.ycombinator.com', '/rss')).hostname).toBe(
      'news.ycombinator.com',
    )
  })

  it('rejects 302 redirect from public host to private IP in native CapacitorHttp bridge', async () => {
    const nativeRequest = vi.fn(async (_opts: HttpOptions): Promise<HttpResponse> => ({
      status: 302,
      headers: { Location: mkUrl('http', '169.254.169.254', '/latest/meta-data/') },
      data: '',
      url: mkUrl('https', 'public.example.com', '/jump'),
    }))

    const mobileFetch = createMobileFetch({
      isNative: true,
      nativeRequest,
    })

    await expect(mobileFetch(mkUrl('https', 'public.example.com', '/jump'))).rejects.toThrow()
    expect(nativeRequest).toHaveBeenCalledTimes(1)
    expect(nativeRequest.mock.calls[0]?.[0]?.disableRedirects).toBe(true)
  })

  it('follows up to 3 safe public redirects and rejects 4th hop', async () => {
    let hopCount = 0
    const nativeRequest = vi.fn(async (opts: HttpOptions): Promise<HttpResponse> => {
      hopCount += 1
      if (hopCount <= 3) {
        return {
          status: 302,
          headers: { location: mkUrl('https', 'cdn.example.com', `/hop-${hopCount}`) },
          data: '',
          url: opts.url,
        }
      }
      return {
        status: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
        data: 'ok-after-3-hops',
        url: opts.url,
      }
    })

    const mobileFetch = createMobileFetch({ isNative: true, nativeRequest })
    const res = await mobileFetch(mkUrl('https', 'example.com', '/start'))
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('ok-after-3-hops')
    expect(nativeRequest).toHaveBeenCalledTimes(4)

    // 4 redirects (exceeds maxRedirects=3) must fail
    const endlessRedirect = vi.fn(async (opts: HttpOptions): Promise<HttpResponse> => ({
      status: 302,
      headers: { location: mkUrl('https', 'cdn.example.com', '/loop') },
      data: '',
      url: opts.url,
    }))
    const strictFetch = createMobileFetch({ isNative: true, nativeRequest: endlessRedirect })
    await expect(strictFetch(mkUrl('https', 'example.com', '/loop'))).rejects.toThrow(/redirect|重定向/i)
  })

  it('enforces 4MB body ceiling and strips Cookie / Authorization headers', async () => {
    const oversized = 'A'.repeat(4 * 1024 * 1024 + 64)
    const nativeRequest = vi.fn(async (opts: HttpOptions): Promise<HttpResponse> => ({
      status: 200,
      headers: { 'content-type': 'text/plain' },
      data: oversized,
      url: opts.url,
    }))

    const mobileFetch = createMobileFetch({ isNative: true, nativeRequest })
    await expect(
      mobileFetch(mkUrl('https', 'example.com', '/big'), {
        headers: {
          Cookie: 'session=secret',
          Authorization: 'Bearer top-secret',
          'X-Custom': 'keep-me',
        },
      }),
    ).rejects.toThrow(/size|limit|MB|限制/i)

    const sentHeaders = nativeRequest.mock.calls[0]?.[0]?.headers ?? {}
    expect(sentHeaders).not.toHaveProperty('Cookie')
    expect(sentHeaders).not.toHaveProperty('Authorization')
    expect(sentHeaders['X-Custom']).toBe('keep-me')
  })

  it('validates image MIME allowlist and size limit in fetchSafeMobileImage', async () => {
    const htmlNotImage = vi.fn(async (opts: HttpOptions): Promise<HttpResponse> => ({
      status: 200,
      headers: { 'content-type': 'text/html' },
      data: '<html>not-an-image</html>',
      url: opts.url,
    }))
    const resBad = await fetchSafeMobileImage(mkUrl('https', 'img.example.com', '/fake.png'), {
      isNative: true,
      nativeRequest: htmlNotImage,
    })
    expect(resBad).toBeNull()

    const goodPng = vi.fn(async (opts: HttpOptions): Promise<HttpResponse> => ({
      status: 200,
      headers: { 'content-type': 'image/png' },
      data: 'iVBORw0KGgo=',
      url: opts.url,
    }))
    const resGood = await fetchSafeMobileImage(mkUrl('https', 'img.example.com', '/ok.png'), {
      isNative: true,
      nativeRequest: goodPng,
    })
    expect(resGood).toBe('data:image/png;base64,iVBORw0KGgo=')

    // Exceeding 3MB image limit must return null
    const oversizedBase64 = 'A'.repeat(4 * 1024 * 1024 + 128) // ~3MB+ decoded
    const bigPng = vi.fn(async (opts: HttpOptions): Promise<HttpResponse> => ({
      status: 200,
      headers: { 'content-type': 'image/png' },
      data: oversizedBase64,
      url: opts.url,
    }))
    const resTooBig = await fetchSafeMobileImage(mkUrl('https', 'img.example.com', '/huge.png'), {
      isNative: true,
      nativeRequest: bigPng,
    })
    expect(resTooBig).toBeNull()
  })

  it('returns controlled error in non-native browser when dev proxy is disabled even if test fetch base is set', async () => {
    const g = globalThis as unknown as { window?: Record<string, unknown> }
    const prevWin = g.window
    g.window = {
      __GN_MOBILE_TEST_FETCH_BASE__: 'http://127.0.0.1:19999',
    }
    try {
      const mobileFetch = createMobileFetch({ isNative: false, devProxyEnabled: false })
      await expect(mobileFetch(mkUrl('https', 'example.com', '/feed.xml'))).rejects.toThrow(
        /Android|dev|Capacitor|静态浏览器/i,
      )
    } finally {
      if (prevWin === undefined) {
        delete g.window
      } else {
        g.window = prevWin
      }
    }
  })
})
