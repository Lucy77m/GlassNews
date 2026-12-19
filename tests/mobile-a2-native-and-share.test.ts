import { describe, expect, it, vi } from 'vitest'
import { createSelfHostedMobileFetch } from '@/mobile/native/http-bridge'
import {
  consumePendingSharedTarget,
  extractSharedPublicUrl,
  subscribeSharedTarget,
} from '@/mobile/native/share-target-bridge'
import { exportMobileTextFile } from '@/mobile/native/device-bridge'

const mkUrl = (scheme: string, host: string, path = '') => `${scheme}:/` + `/${host}${path}`

describe('Mobile Stage A2: Self-Hosted WebDAV Fetch (No 3xx), ACTION_SEND Share Target & FileProvider Export', () => {
  it('blocks RFC1918 LAN by default, allows https:// LAN when opted in, preserves Basic Auth, and hard-throws on any 3xx redirect', async () => {
    const lanHttps = mkUrl('https', '192.168.1.50', '/dav/sync')
    const lanHttp = mkUrl('http', '192.168.1.50', '/dav/sync')
    const loopbackHttps = mkUrl('https', '127.0.0.1', '/dav/sync')
    const publicHttps = mkUrl('https', 'dav.example.com', '/sync')

    const seenOpts: Array<{ url: string; headers?: Record<string, string>; disableRedirects?: boolean }> = []
    const nativeRequest = vi.fn(
      async (opts: { url: string; headers?: Record<string, string>; disableRedirects?: boolean }) => {
        seenOpts.push(opts)
        if (opts.url.includes('/redirect-me')) {
          return {
            url: opts.url,
            status: 302,
            headers: { Location: mkUrl('https', 'evil.example.com', '/steal') } as Record<string, string>,
            data: '',
          }
        }
        return {
          url: opts.url,
          status: 200,
          headers: { 'content-type': 'application/json' } as Record<string, string>,
          data: '{"ok":true}',
        }
      },
    )

    // 1) Default (allowLanSelfHosted: false) rejects RFC1918 LAN
    const strictFetch = createSelfHostedMobileFetch({
      allowLanSelfHosted: false,
      isNative: true,
      nativeRequest,
    })
    await expect(strictFetch(lanHttps)).rejects.toThrow()
    await expect(strictFetch(loopbackHttps)).rejects.toThrow()

    // 2) Explicit opt-in allows https:// RFC1918, still rejects http:// LAN and loopback
    const lanFetch = createSelfHostedMobileFetch({
      allowLanSelfHosted: true,
      isNative: true,
      nativeRequest,
    })
    await expect(lanFetch(lanHttp)).rejects.toThrow()
    await expect(lanFetch(loopbackHttps)).rejects.toThrow()

    const okRes = await lanFetch(lanHttps, {
      method: 'GET',
      headers: { Authorization: 'Basic dXNlcjpwYXNz' },
    })
    expect(okRes.ok).toBe(true)
    expect(seenOpts[0]?.headers?.Authorization).toBe('Basic dXNlcjpwYXNz')
    expect(seenOpts[0]?.disableRedirects).toBe(true)

    // 3) Any 3xx response MUST hard-throw without following (protects Basic Auth credentials)
    await expect(
      strictFetch(`${publicHttps}/redirect-me`, {
        headers: { Authorization: 'Basic dXNlcjpwYXNz' },
      }),
    ).rejects.toThrow(/redirect/i)

    // 4) Web fallback also hard-throws on 3xx
    const web3xxFetch = createSelfHostedMobileFetch({
      allowLanSelfHosted: false,
      isNative: false,
      webFetch: async () => new Response('', { status: 307, headers: { Location: 'https://evil.example.com' } }),
    })
    await expect(web3xxFetch(publicHttps)).rejects.toThrow(/redirect/i)
  })

  it('extracts public URLs from ACTION_SEND text/plain and blocks private/loopback/non-HTTP URLs', async () => {
    const publicUrl = mkUrl('https', 'www.thepaper.cn', '/newsDetail_forward_12345')
    expect(extractSharedPublicUrl(`推荐阅读这篇文章：${publicUrl}。）`)).toBe(publicUrl)
    expect(extractSharedPublicUrl(`Check out (${publicUrl}), very insightful!`)).toBe(publicUrl)

    // Unsafe URLs must be rejected
    expect(extractSharedPublicUrl(mkUrl('http', '127.0.0.1', '/admin'))).toBeNull()
    expect(extractSharedPublicUrl(mkUrl('https', '192.168.0.1', '/router'))).toBeNull()
    expect(extractSharedPublicUrl(mkUrl('http', '169.254.169.254', '/latest/meta-data/'))).toBeNull()
    expect(extractSharedPublicUrl('file:///etc/passwd')).toBeNull()
    expect(extractSharedPublicUrl('javascript:alert(1)')).toBeNull()

    // Mixed text: skips unsafe first URL and picks safe second URL
    const mixed = `Local ${mkUrl('http', '127.0.0.1', '/x')} and real ${publicUrl}`
    expect(extractSharedPublicUrl(mixed)).toBe(publicUrl)

    // Bridge cold-start consume & warm-start subscribe
    const capture: {
      listener: ((payload: { url?: string | null; title?: string | null; rawText?: string | null }) => void) | null
    } = { listener: null }
    const mockPlugin = {
      async consumePendingShare() {
        return { url: publicUrl, title: 'The Paper Report', rawText: publicUrl }
      },
      async addListener(
        _name: 'shareReceived',
        fn: (payload: { url?: string | null; title?: string | null; rawText?: string | null }) => void,
      ) {
        capture.listener = fn
        return { remove: async () => {} }
      },
    }

    const pending = await consumePendingSharedTarget({ isNative: true, plugin: mockPlugin })
    expect(pending?.url).toBe(publicUrl)
    expect(pending?.title).toBe('The Paper Report')

    const received: string[] = []
    const unsub = subscribeSharedTarget((p) => received.push(p.url), { isNative: true, plugin: mockPlugin })
    await new Promise((r) => setTimeout(r, 5))
    capture.listener?.({ url: mkUrl('http', '127.0.0.1', '/blocked') })
    capture.listener?.({ url: publicUrl, title: 'Warm Start' })
    expect(received).toEqual([publicUrl])
    unsub()
  })

  it('exports >512KB files via @capacitor/filesystem Cache + FileProvider URI, defers cleanup after share, cleans stale exports, and deletes immediately on failure', async () => {
    const writtenPaths: string[] = []
    const deletedPaths: string[] = []
    const sharedPayloads: Array<{ files?: string[]; url?: string }> = []
    const t0 = 1_780_000_000_000
    const staleFileName = `${t0 - 20 * 60 * 1000}-old-backup.json`
    const freshFileName = `${t0 - 2 * 60 * 1000}-recent-backup.json`

    const mockFs = {
      readdir: vi.fn(async () => ({
        files: [{ name: staleFileName }, { name: freshFileName }],
      })),
      writeFile: vi.fn(async (opts: { path: string }) => {
        writtenPaths.push(opts.path)
        return { uri: `content://com.glassnews.app.mobile.fileprovider/cache/${opts.path}` }
      }),
      getUri: vi.fn(async (opts: { path: string }) => ({
        uri: `content://com.glassnews.app.mobile.fileprovider/cache/${opts.path}`,
      })),
      deleteFile: vi.fn(async (opts: { path: string }) => {
        deletedPaths.push(opts.path)
      }),
    }
    const mockShare = {
      share: vi.fn(async (opts: { files?: string[]; url?: string }) => {
        sharedPayloads.push(opts)
        return { activityType: 'test' }
      }),
    }

    // Payload > 600 KB (exceeds 512 KB Android Binder IPC text limit)
    const largeBackup = JSON.stringify({ data: 'x'.repeat(650 * 1024) })
    const outcome = await exportMobileTextFile(
      { filename: 'glassnews-backup-v4.json', content: largeBackup, mime: 'application/json' },
      { isNative: true, filesystem: mockFs as never, share: mockShare as never, nowMs: t0 },
    )
    expect(outcome).toBe('shared')
    expect(writtenPaths).toHaveLength(1)
    expect(sharedPayloads[0]?.files?.[0]).toContain('fileprovider')
    expect(sharedPayloads[0]?.url).toBeUndefined()
    // Stale (>15m) export cleaned; newly shared file NOT deleted prematurely before target app reads FileProvider URI
    expect(deletedPaths).toEqual([`exports/${staleFileName}`])

    // When Share.share throws (e.g., user cancels or error), newly written temp cache file MUST be deleted immediately
    const failingShare = {
      share: vi.fn(async () => {
        throw new Error('Share sheet canceled')
      }),
    }
    await exportMobileTextFile(
      { filename: 'glassnews-opml.opml', content: '<opml version="2.0"/>', mime: 'text/xml' },
      { isNative: true, filesystem: mockFs as never, share: failingShare as never, nowMs: t0 + 1000 },
    )
    expect(deletedPaths).toContain(writtenPaths[1])
  })
})
