import { describe, expect, it, vi } from 'vitest'
import { isProxyConfigured, isLocalOrPrivateUrl, resolveProxyMode, resolveSourceRoutePlan, shouldFailoverRoute } from '../electron/backend/source-routing'
import { createRouteAwareFetch, fetchWithRouteFailover, NetHttpError, type FetchLike } from '../electron/backend/net-client'

function textResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': 'application/xml' } })
}

const FEED_XML = '<rss><channel><item><title>Hello</title><link>https://example.com/a</link></item></channel></rss>'

describe('R14 source routing · local/private detection', () => {
  it('treats loopback, private, link-local and single-label hosts as direct-only', () => {
    for (const url of [
      'http://localhost:3000/feed',
      'http://app.localhost/x',
      'http://nas.local/rss',
      'http://router/feed',
      'http://127.0.0.1:8080/x',
      'http://10.1.2.3/rss',
      'http://172.16.5.4/rss',
      'http://172.31.255.1/rss',
      'http://192.168.1.20/rss',
      'http://169.254.10.10/rss',
      'http://[::1]:11434/api',
      'http://[fd12:3456::1]/rss',
      'http://[fe80::1]/rss',
      'ftp://example.com/feed',
      'not a url',
    ]) {
      expect(isLocalOrPrivateUrl(url), url).toBe(true)
    }
  })

  it('does not treat public hosts as local/private', () => {
    for (const url of [
      'https://weibo.com/ajax/side/hotSearch',
      'https://s.weibo.com/weibo?q=%23test%23',
      'https://news.ycombinator.com/',
      'https://172.32.0.1/feed',
      'https://8.8.8.8/rss',
      'https://[2606:4700:4700::1111]/dns',
    ]) {
      expect(isLocalOrPrivateUrl(url), url).toBe(false)
    }
  })
})

describe('R14 source routing · route plan', () => {
  it('only allows direct without fallback when no proxy is configured', () => {
    expect(resolveSourceRoutePlan({ url: 'https://example.com/feed', networkTier: 'global' }, false)).toEqual({ preferred: 'direct' })
    expect(isProxyConfigured('')).toBe(false)
    expect(isProxyConfigured('ftp://proxy.local')).toBe(false)
    expect(isProxyConfigured('http://127.0.0.1:7890')).toBe(true)
  })

  it('keeps loopback/private targets direct-only even when proxy is configured', () => {
    expect(resolveSourceRoutePlan({
      url: 'http://127.0.0.1:1200/feed', networkTier: 'global', proxyMode: 'proxy',
    }, true)).toEqual({ preferred: 'direct' })
    expect(resolveSourceRoutePlan({
      url: 'http://192.168.1.8/rss', networkTier: 'global', proxyMode: 'auto',
    }, true)).toEqual({ preferred: 'direct' })
  })

  it('resolves explicit and auto modes with a single opposite fallback', () => {
    expect(resolveSourceRoutePlan({ url: 'https://example.com/a', networkTier: 'cn-direct', proxyMode: 'direct' }, true))
      .toEqual({ preferred: 'direct', fallback: 'proxy' })
    expect(resolveSourceRoutePlan({ url: 'https://example.com/a', networkTier: 'cn-direct', proxyMode: 'proxy' }, true))
      .toEqual({ preferred: 'proxy', fallback: 'direct' })
    expect(resolveSourceRoutePlan({ url: 'https://example.com/a', networkTier: 'cn-direct' }, true))
      .toEqual({ preferred: 'direct', fallback: 'proxy' })
    expect(resolveSourceRoutePlan({ url: 'https://example.com/a', networkTier: 'global' }, true))
      .toEqual({ preferred: 'proxy', fallback: 'direct' })
  })

  it('reads per-source proxy modes with safe fallback', () => {
    expect(resolveProxyMode({ cls: 'proxy' }, ['cls'])).toBe('proxy')
    expect(resolveProxyMode({ 'https://a.test/feed': 'direct' }, ['https://a.test/feed'])).toBe('direct')
    expect(resolveProxyMode({}, ['cls'])).toBe('auto')
    expect(resolveProxyMode(undefined, ['cls'])).toBe('auto')
  })
})

describe('R14 source routing · failover decision', () => {
  it('allows only transport-level failures to trigger failover', () => {
    const timeoutError = new Error('timed out')
    timeoutError.name = 'TimeoutError'
    for (const error of [
      timeoutError,
      new Error('请求超时 (12000ms)'),
      Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }),
      new Error('net::ERR_NAME_NOT_RESOLVED'),
      new Error('net::ERR_CONNECTION_RESET'),
      new Error('TLS handshake failed'),
      new TypeError('fetch failed'),
      new Error('ENOTFOUND'),
    ]) {
      expect(shouldFailoverRoute(error), String(error)).toBe(true)
    }
  })

  it('never fails over on HTTP errors, parse-empty or local validation errors', () => {
    for (const status of [400, 401, 403, 404, 429, 500, 502, 503]) {
      expect(shouldFailoverRoute(new NetHttpError(`请求返回状态 ${status}`, status, 'https://x.test')), String(status)).toBe(false)
    }
    for (const message of [
      'parse_empty',
      '未解析到 RSS/Atom 条目',
      '微博 返回 0 条数据',
      'Unexpected token < in JSON at position 0',
      '响应内容超过 4 MB 限制',
      '仅支持 http/https 地址',
      '目标属于私有网络',
      'ERR_INVALID_URL',
    ]) {
      expect(shouldFailoverRoute(new Error(message)), message).toBe(false)
    }
    expect(shouldFailoverRoute(null)).toBe(false)
    expect(shouldFailoverRoute(undefined)).toBe(false)
    expect(shouldFailoverRoute('')).toBe(false)
  })
})

describe('R14 source routing · failover execution', () => {
  it('retries once on the fallback route for transport failures and reports switchedFrom', async () => {
    const direct = vi.fn<FetchLike>(async () => { throw new Error('请求超时 (12000ms)') })
    const proxy = vi.fn<FetchLike>(async () => textResponse(FEED_XML))
    const result = await fetchWithRouteFailover('https://example.com/feed.xml', {
      routePlan: { preferred: 'direct', fallback: 'proxy' },
      routeFetchers: { direct, proxy },
    })
    expect(result.routeUsed).toBe('proxy')
    expect(result.switchedFrom).toBe('direct')
    expect(result.response.text).toContain('Hello')
    expect(direct).toHaveBeenCalledTimes(1)
    expect(proxy).toHaveBeenCalledTimes(1)
  })

  it('stays on the preferred route when it succeeds', async () => {
    const direct = vi.fn<FetchLike>(async () => textResponse(FEED_XML))
    const proxy = vi.fn<FetchLike>(async () => textResponse(FEED_XML))
    const result = await fetchWithRouteFailover('https://example.com/feed.xml', {
      routePlan: { preferred: 'direct', fallback: 'proxy' },
      routeFetchers: { direct, proxy },
    })
    expect(result.routeUsed).toBe('direct')
    expect(result.switchedFrom).toBeUndefined()
    expect(proxy).not.toHaveBeenCalled()
  })

  it.each([401, 403, 404, 429, 500])('does not switch routes on HTTP %d', async (status) => {
    const direct = vi.fn<FetchLike>(async () => textResponse('forbidden', status))
    const proxy = vi.fn<FetchLike>(async () => textResponse(FEED_XML))
    await expect(fetchWithRouteFailover('https://example.com/feed.xml', {
      routePlan: { preferred: 'direct', fallback: 'proxy' },
      routeFetchers: { direct, proxy },
    })).rejects.toMatchObject({ name: 'NetHttpError', status })
    expect(proxy).not.toHaveBeenCalled()
  })

  it('does not switch routes on parse-empty style errors', async () => {
    const direct = vi.fn<FetchLike>(async () => { throw new Error('未解析到 RSS/Atom 条目') })
    const proxy = vi.fn<FetchLike>(async () => textResponse(FEED_XML))
    await expect(fetchWithRouteFailover('https://example.com/feed.xml', {
      routePlan: { preferred: 'direct', fallback: 'proxy' },
      routeFetchers: { direct, proxy },
    })).rejects.toThrow('未解析到 RSS/Atom 条目')
    expect(proxy).not.toHaveBeenCalled()
  })

  it('attempts the fallback at most once', async () => {
    const direct = vi.fn<FetchLike>(async () => { throw new Error('ECONNRESET') })
    const proxy = vi.fn<FetchLike>(async () => { throw new Error('ETIMEDOUT') })
    await expect(fetchWithRouteFailover('https://example.com/feed.xml', {
      routePlan: { preferred: 'direct', fallback: 'proxy' },
      routeFetchers: { direct, proxy },
      retries: 0,
    })).rejects.toThrow('ETIMEDOUT')
    expect(direct).toHaveBeenCalledTimes(1)
    expect(proxy).toHaveBeenCalledTimes(1)
  })

  it('never switches when already aborted or when no fallback exists', async () => {
    const direct = vi.fn<FetchLike>(async () => { throw new Error('timed out') })
    const proxy = vi.fn<FetchLike>(async () => textResponse(FEED_XML))
    await expect(fetchWithRouteFailover('https://example.com/feed.xml', {
      routePlan: { preferred: 'direct', fallback: 'proxy' },
      routeFetchers: { direct, proxy },
      isAborted: () => true,
    })).rejects.toThrow('timed out')
    expect(proxy).not.toHaveBeenCalled()

    const tracker: { routeUsed?: 'direct' | 'proxy'; switchedFrom?: 'direct' | 'proxy' } = {}
    const fetchOnlyDirect = createRouteAwareFetch({ preferred: 'direct' }, { tracker, fetchers: { direct } })
    await expect(fetchOnlyDirect('https://example.com/feed.xml')).rejects.toThrow('timed out')
    expect(tracker.switchedFrom).toBeUndefined()
    expect(tracker.routeUsed).toBe('direct')
  })

  it('does not fail over for HTTP 403 even at the route-aware fetch layer', async () => {
    const direct = vi.fn<FetchLike>(async () => textResponse('blocked', 403))
    const proxy = vi.fn<FetchLike>(async () => textResponse(FEED_XML))
    const tracker: { routeUsed?: 'direct' | 'proxy'; switchedFrom?: 'direct' | 'proxy' } = {}
    const fetchImpl = createRouteAwareFetch({ preferred: 'direct', fallback: 'proxy' }, {
      tracker, fetchers: { direct, proxy },
    })
    const response = await fetchImpl('https://example.com/feed.xml')
    expect(response.status).toBe(403)
    expect(proxy).not.toHaveBeenCalled()
    expect(tracker.routeUsed).toBe('direct')
    expect(tracker.switchedFrom).toBeUndefined()
  })
})
