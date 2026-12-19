import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fingerprintMobileRenderer } from '../../scripts/mobile-build-info.mjs'
import { readMobileAppVersion, readMobileBuildInfo } from '../../src/mobile/native/mobile-build-info'

const service = vi.hoisted(() => ({ isNative: vi.fn(), getPlatform: vi.fn(), getInfo: vi.fn() }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: service.isNative, getPlatform: service.getPlatform },
}))
vi.mock('@capacitor/app', () => ({ App: { getInfo: service.getInfo } }))

const scratch = realpathSync(tmpdir())
const made: string[] = []
function fixture() {
  const dir = mkdtempSync(join(scratch, 'glassnews-w4-web-'))
  made.push(dir)
  return dir
}
afterAll(() => {
  for (const path of made) {
    if (dirname(realpathSync(path)) !== scratch || !basename(path).startsWith('glassnews-w4-web-')) {
      throw new Error('Refusing to clean anything other than this test fixture')
    }
    rmSync(path, { recursive: true, force: false })
  }
})

describe('mobile installed version and renderer build identity', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    service.isNative.mockReturnValue(true)
    service.getPlatform.mockReturnValue('android')
    service.getInfo.mockResolvedValue({ id: 'com.glassnews.app.mobile', version: '0.1.1', build: '102' })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('takes installed app version and build from Capacitor App, never the web preview number', async () => {
    vi.stubGlobal('__GN_MOBILE_WEB_PACKAGE_VERSION__', '9.0.0')
    expect(await readMobileAppVersion()).toEqual({ kind: 'android', versionName: '0.1.1', versionCode: '102' })
    service.getInfo.mockRejectedValueOnce(new Error('unavailable'))
    expect(await readMobileAppVersion()).toEqual({ kind: 'android', versionName: null, versionCode: null })
    service.getInfo.mockResolvedValueOnce({ id: 'unrelated.application', version: '1.2.3', build: '20' })
    expect(await readMobileAppVersion()).toEqual({ kind: 'android', versionName: null, versionCode: null })
  })

  it('publishes only the web package version in explicitly labelled web preview', async () => {
    service.isNative.mockReturnValue(false)
    vi.stubGlobal('__GN_MOBILE_WEB_PACKAGE_VERSION__', '0.1.1')
    expect(await readMobileAppVersion()).toEqual({ kind: 'web-dev', versionName: '0.1.1', versionCode: null })
    expect(service.getInfo).not.toHaveBeenCalled()
  })

  it('accepts a build receipt only from the local app origin, with no redirects or credentials', async () => {
    vi.stubGlobal('window', { location: new URL('https://localhost/index.html') })
    vi.stubGlobal('document', { baseURI: 'https://localhost/index.html' })
    const sha = 'b'.repeat(64)
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      schema: 1, rendererSha256: sha, fileCount: 23,
    })))
    vi.stubGlobal('fetch', request)
    const info = await readMobileBuildInfo()
    expect(info.rendererSha256).toBe(sha)
    expect(request).toHaveBeenCalledExactlyOnceWith(new URL('https://localhost/mobile-build.json'),
      expect.objectContaining({ credentials: 'omit', redirect: 'error', mode: 'same-origin' }))
    vi.stubGlobal('document', { baseURI: 'https://elsewhere.example/index.html' })
    expect((await readMobileBuildInfo()).rendererSha256).toBeNull()
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('returns unknown build identity instead of inventing one for missing or malformed receipts', async () => {
    vi.stubGlobal('window', { location: new URL('https://localhost/index.html') })
    vi.stubGlobal('document', { baseURI: 'https://localhost/index.html' })
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response('{"schema":1,"fileCount":1,"rendererSha256":"partial"}')))
    expect((await readMobileBuildInfo()).rendererSha256).toBeNull()
    expect((await readMobileBuildInfo()).rendererSha256).toBeNull()
  })

  it('produces the same fingerprint across directories/order, ignores its own receipt, and detects byte changes', () => {
    const first = fixture()
    const second = fixture()
    writeFileSync(join(first, 'index.html'), 'one')
    writeFileSync(join(first, 'main.css'), 'two')
    writeFileSync(join(second, 'main.css'), 'two')
    writeFileSync(join(second, 'index.html'), 'one')
    writeFileSync(join(second, 'mobile-build.json'), '{}')
    const receipt = fingerprintMobileRenderer(first)
    expect(receipt).toEqual({ schema: 1, rendererSha256: expect.stringMatching(/^[0-9a-f]{64}$/), fileCount: 2 })
    expect(fingerprintMobileRenderer(second)).toEqual(receipt)
    writeFileSync(join(second, 'main.css'), 'Two')
    expect(fingerprintMobileRenderer(second).rendererSha256).not.toBe(receipt.rendererSha256)
  })

  it('wires the receipt only into the mobile build and draws the public preview version from package.json', () => {
    const cfg = readFileSync('vite.mobile.config.ts', 'utf8')
    const builder = readFileSync('scripts/mobile-build-info.mjs', 'utf8')
    expect(cfg).toContain('mobileBuildInformation()')
    expect(cfg).toContain('readMobileWebPackageVersion(import.meta.dirname)')
    expect(builder).toContain("apply: 'build'")
  })
})
