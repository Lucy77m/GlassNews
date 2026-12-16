import { describe, expect, it, vi } from 'vitest'
import { checkLinuxRelease, LINUX_RELEASE_API, selectLinuxRelease } from '../electron/linux-release-discovery'

const page = 'https://github.com/Lucy77m/GlassNews/releases'

function release(version: string, kinds = ['amd64.deb'], extras = {}) {
  const tag = 'v' + version
  return {
    tag_name: tag, draft: false, prerelease: version.includes('-'),
    published_at: '2026-12-16T04:00:00Z',
    html_url: 'https://untrusted.invalid/',
    assets: kinds.map(ext => {
      const name = 'GlassNews-' + version + '-' + ext
      return { name, browser_download_url: page + '/download/' + tag + '/' + name, state: 'uploaded', size: 1000 }
    }),
    ...extras,
  }
}

describe('read-only canonical Linux update metadata', () => {
  it('uses newest matching stable package across a Windows-only release and a newer draft', () => {
    const info = selectLinuxRelease([
      release('10.0.0', ['amd64.deb'], { draft: true }),
      release('0.12.0', ['x64.exe']),
      release('0.9.1'),
      release('0.10.0'),
    ], '0.9.1', 'deb', false)
    expect(info).toMatchObject({ version: '0.10.0', newer: true, releasePage: page + '/tag/v0.10.0' })
  })

  it('requires matching architecture and packaging format, never substituting Windows or a different Linux installer', () => {
    expect(selectLinuxRelease([release('1.2.3', ['arm64.deb', 'x86_64.AppImage', 'x64.exe'])], '0.1.0', 'deb', true)).toBe(null)
    expect(selectLinuxRelease([release('1.2.3')], '0.1.0', 'AppImage', false)).toBe(null)
    expect(selectLinuxRelease([release('1.2.3', ['x86_64.AppImage'])], '1.3.0', 'AppImage', false)).toMatchObject({
      version: '1.2.3', newer: false,
    })
  })

  it('requires explicit preview preference and applies SemVer precedence', () => {
    const previews = [release('2.0.0-rc.2'), release('2.0.0-rc.12'), release('2.0.0-rc.05'), release('1.2.0')]
    expect(selectLinuxRelease(previews, '1.2.0', 'deb', false)).toMatchObject({ version: '1.2.0', newer: false })
    expect(selectLinuxRelease(previews, '2.0.0-rc.9', 'deb', true)).toMatchObject({ version: '2.0.0-rc.12', newer: true })
    expect(selectLinuxRelease([...previews, release('2.0.0')], '2.0.0', 'deb', true))
      .toMatchObject({ version: '2.0.0', newer: false })
  })

  it.each([
    { browser_download_url: 'https://github.com.evil.invalid/test' },
    { browser_download_url: page + '/download/v9.9.0/GlassNews-0.2.0-amd64.deb' },
    { browser_download_url: page + '/download/v0.2.0/GlassNews-0.2.0-amd64.deb?extra=true' },
    { state: 'new' },
    { size: 0 },
    { name: 'GlassNews-0.2.0-amd64.deb.exe' },
  ])('rejects malformed or redirected asset metadata %j', (patch) => {
    const base = release('0.2.0')
    expect(selectLinuxRelease([{ ...base, assets: [{ ...base.assets[0], ...patch }] }], '0.1.0', 'deb', true)).toBe(null)
  })

  it('queries only the canonical endpoint via anonymous, non-redirecting GET', async () => {
    const fetchImpl = vi.fn(async () => Response.json([release('0.2.0')]))
    const info = await checkLinuxRelease({
      fetchImpl, currentVersion: '0.1.0', includePrerelease: false, format: 'deb', signal: new AbortController().signal,
    })
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(LINUX_RELEASE_API, expect.objectContaining({
      method: 'GET', credentials: 'omit', redirect: 'error',
    }))
    expect(info?.releasePage).toBe(page + '/tag/v0.2.0')
  })

  it.each([
    () => Promise.resolve(new Response('', { status: 403 })),
    () => Promise.resolve(new Response(JSON.stringify({ message: 'invalid' }))),
    () => Promise.resolve(new Response('[{"tag_name":"invalid-structure"}]')),
    () => Promise.resolve(new Response(' '.repeat(2 * 1024 * 1024 + 1))),
    () => Promise.reject(Error('offline')),
  ])('distinguishes unavailable/invalid/oversize metadata from no matching release', async (fetchImpl) => {
    await expect(checkLinuxRelease({
      fetchImpl, currentVersion: '0.1.0', includePrerelease: false, format: 'deb', signal: new AbortController().signal,
    })).rejects.toThrow()
  })
})
