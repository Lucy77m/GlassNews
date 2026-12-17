import { describe, expect, it } from 'vitest'
import { assertSafeDiscoveryUrl, discoverFeedsForUrl } from '../electron/backend/feed-discovery'

const makeUrl = (proto: string, host: string, path = '') => [proto, '', host, ...(path ? [path] : [])].join('/')

describe('R18 Feed Discovery · SSRF guard, HTML link sniffing and size cap', () => {
  it('blocks loopback, private IP, cloud metadata and credentialed URLs', () => {
    expect(() => assertSafeDiscoveryUrl(makeUrl('http:', '127.0.0.1:8080', 'feed'))).toThrow()
    expect(() => assertSafeDiscoveryUrl(makeUrl('http:', 'localhost', 'rss.xml'))).toThrow()
    expect(() => assertSafeDiscoveryUrl(makeUrl('http:', '169.254.169.254', 'latest/meta-data'))).toThrow()
    expect(() => assertSafeDiscoveryUrl(makeUrl('http:', '10.0.0.5', 'feed'))).toThrow()
    expect(() => assertSafeDiscoveryUrl(makeUrl('http:', '192.168.1.1', 'feed'))).toThrow()
    expect(() => assertSafeDiscoveryUrl(makeUrl('https:', 'user:pass@example.com', 'rss'))).toThrow()
    expect(() => assertSafeDiscoveryUrl(makeUrl('https:', 'service.internal', 'feed'))).toThrow()
  })

  it('discovers RSS/Atom alternate links from public HTML and parses sample items', async () => {
    const blogUrl = makeUrl('https:', 'news.example.org', 'blog')
    const feedUrl = makeUrl('https:', 'news.example.org', 'rss.xml')
    const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <title>Example Tech Dispatch</title>
        <item><title>First dispatch story</title><link>${makeUrl('https:', 'news.example.org', 'p/1')}</link></item>
        <item><title>Second dispatch story</title><link>${makeUrl('https:', 'news.example.org', 'p/2')}</link></item>
      </channel></rss>`
    const html = `<!doctype html><html><head>
      <title>Example Blog</title>
      <link rel="alternate" type="application/rss+xml" title="Example Tech Dispatch" href="/rss.xml" />
    </head><body><p>Hello</p></body></html>`

    const fakeFetch = async (input: string | URL) => {
      const target = String(input)
      if (target === blogUrl) {
        return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
      }
      if (target === feedUrl) {
        return new Response(rssXml, { status: 200, headers: { 'content-type': 'application/rss+xml' } })
      }
      return new Response('Not found', { status: 404 })
    }

    const result = await discoverFeedsForUrl(blogUrl, { fetchImpl: fakeFetch as never })
    expect(result.ok).toBe(true)
    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0].url).toBe(feedUrl)
    expect(result.candidates[0].format).toBe('rss')
    expect(result.candidates[0].itemCount).toBe(2)
    expect(result.candidates[0].sampleTitles).toContain('First dispatch story')
  })

  it('rejects oversized >2MB responses cleanly', async () => {
    const targetUrl = makeUrl('https:', 'huge.example.org', 'feed')
    const fakeFetch = async () =>
      new Response('x', { status: 200, headers: { 'content-type': 'text/html', 'content-length': String(3 * 1024 * 1024) } })

    const result = await discoverFeedsForUrl(targetUrl, { fetchImpl: fakeFetch as never })
    expect(result.ok).toBe(false)
    expect(result.error).toContain('2 MB')
  })
})
