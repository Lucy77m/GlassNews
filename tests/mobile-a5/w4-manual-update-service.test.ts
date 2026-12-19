import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoundMobileHttpRequester } from '@/mobile/native/bound-http-bridge'
import { checkMobileRelease } from '@/mobile/engine/update-check-service'
import { GLASSNEWS_LATEST_RELEASE_API, GLASSNEWS_RELEASES_WEB_URL } from '@/contracts/release-repository'
import { GLASSNEWS_RELEASE_REPOSITORY, resolveReleaseConfig } from '../../electron/release-config'

const transport = vi.hoisted(() => ({ native: true, request: vi.fn<BoundMobileHttpRequester>() }))
vi.mock('@capacitor/core', async (original) => {
  const actual = await original<typeof import('@capacitor/core')>()
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => transport.native } }
})
vi.mock('@/mobile/native/bound-http-bridge', () => ({ requestBoundMobileHttp: transport.request }))

const published = (tag_name: string) => ({ tag_name, draft: false, prerelease: false })

beforeEach(() => {
  transport.native = true
  transport.request.mockReset()
})

describe('A5 W4 manual public release check', () => {
  it('derives a single public endpoint from the same repository as the unchanged desktop channel', async () => {
    expect(resolveReleaseConfig({}, true)).toMatchObject({ provider: 'github', ...GLASSNEWS_RELEASE_REPOSITORY,
      downloadPageUrl: `${GLASSNEWS_RELEASES_WEB_URL}/latest`, forceDevUpdateConfig: false })
    expect(GLASSNEWS_LATEST_RELEASE_API).toBe('https://api.github.com/repos/Lucy77m/GlassNews/releases/latest')
    transport.request.mockResolvedValue({
      url: GLASSNEWS_LATEST_RELEASE_API, status: 200, headers: {},
      data: { ...published('v0.10.0'), html_url: 'https://elsewhere.example.org/other-release' },
    })
    expect(await checkMobileRelease('0.2.0')).toEqual({ kind: 'available', currentVersion: '0.2.0', latestVersion: '0.10.0' })
    expect(transport.request).toHaveBeenCalledTimes(1)
    const [[request, policy]] = transport.request.mock.calls
    expect(request).toMatchObject({ url: GLASSNEWS_LATEST_RELEASE_API, method: 'GET', disableRedirects: true, responseType: 'text' })
    expect(request.headers).toEqual({ Accept: 'application/vnd.github+json' })
    expect(request).not.toHaveProperty('data')
    expect(policy).toEqual({ scope: 'public', allowLan: false, userInitiated: false, maxBytes: 512 * 1024 })
  })

  it.each([
    ['0.1.1', 'v0.1.0', { kind: 'older_release', currentVersion: '0.1.1', latestVersion: '0.1.0' }],
    ['0.1.1+android.102', 'v0.1.1+public', { kind: 'same_version', currentVersion: '0.1.1', latestVersion: '0.1.1' }],
    ['0.1.1', 'linux-r3', { kind: 'unverified' }],
  ])('reports %s versus %s without guessing', async (installed, tag, expected) => {
    transport.request.mockResolvedValue({ url: GLASSNEWS_LATEST_RELEASE_API, status: 200, headers: {}, data: JSON.stringify(published(tag)) })
    expect(await checkMobileRelease(installed)).toEqual(expected)
  })

  it.each([
    [404, {}, '', 'not_published'],
    [429, {}, '', 'rate_limited'],
    [403, { 'x-ratelimit-remaining': '0' }, '', 'rate_limited'],
    [403, { 'Retry-After': '120' }, '', 'rate_limited'],
    [403, {}, JSON.stringify({ message: 'You have exceeded a secondary rate limit.' }), 'rate_limited'],
    [403, {}, JSON.stringify({ message: 'Fixture rejected' }), 'unreachable'],
    [500, {}, '', 'unreachable'],
    [200, {}, '{not json', 'unverified'],
    [200, {}, JSON.stringify({ ...published('v1.0.0'), prerelease: true }), 'unverified'],
    [200, {}, JSON.stringify({ ...published('v1.0.0'), draft: true }), 'unverified'],
  ] as const)('reports the HTTP %s case as %s without scheduling or retrying', async (status, headers, data, outcome) => {
    transport.request.mockResolvedValue({ url: GLASSNEWS_LATEST_RELEASE_API, status, headers: { ...headers }, data })
    expect(await checkMobileRelease('0.1.1')).toEqual({ kind: outcome })
    expect(transport.request).toHaveBeenCalledTimes(1)
  })

  it.each(['http://elsewhere.example.org/', 'https://elsewhere.example.org/'])('does not follow any reported redirect (%s)', async (location) => {
    transport.request.mockResolvedValue({ url: GLASSNEWS_LATEST_RELEASE_API, status: 302, headers: { Location: location }, data: '' })
    expect(await checkMobileRelease('0.1.1')).not.toMatchObject({ kind: 'available' })
    expect(transport.request).toHaveBeenCalledTimes(1)
  })

  it('refuses to count an oversized or moved response as an available update', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(published('v9.0.0')), { headers: { 'Content-Length': '524289' } }))
    expect(await checkMobileRelease('0.1.1', { fetchImpl })).toEqual({ kind: 'unverified' })
    const moved = new Response(JSON.stringify(published('v9.0.0')))
    Object.defineProperty(moved, 'url', { value: 'https://elsewhere.example.org/latest' })
    fetchImpl.mockResolvedValue(moved)
    expect(await checkMobileRelease('0.1.1', { fetchImpl })).toEqual({ kind: 'unverified' })
  })

  it('makes no request for the browser preview, an unknown install version or a cancelled action', async () => {
    transport.native = false
    expect(await checkMobileRelease('0.1.1')).toEqual({ kind: 'preview_unavailable' })
    transport.native = true
    expect(await checkMobileRelease(null)).toEqual({ kind: 'unknown_version' })
    const cancelled = new AbortController()
    cancelled.abort()
    expect(await checkMobileRelease('0.1.1', { signal: cancelled.signal })).toEqual({ kind: 'cancelled' })
    expect(transport.request).not.toHaveBeenCalled()
  })

  it('maps a protected transport failure to a neutral message without returning details', async () => {
    transport.request.mockRejectedValue(new Error('fixture adapter internal detail'))
    expect(await checkMobileRelease('0.1.1')).toEqual({ kind: 'unreachable' })
  })
})
