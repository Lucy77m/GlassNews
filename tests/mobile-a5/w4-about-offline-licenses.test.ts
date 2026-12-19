import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { mobileOfflineNotices, noticeAssets } from '../../scripts/mobile-notices/assets.mjs'
import {
  bundledLicenseUrl, parseBundledWebLicenses, readBundledLicense, WEB_BUNDLE_LICENSE_FILE,
} from '../../src/mobile/engine/bundled-licenses'

const origin = 'https://localhost/'
const allow = ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'Inter-OFL.txt']
const signal = () => new AbortController().signal

describe('W4 About license viewer asset contract', () => {
  it('uses the existing 26 W3 static assets and the generated JS inventory, exposing no host paths', () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
    const plugin = mobileOfflineNotices(root)
    const resolveId = plugin.resolveId as (name: string) => string | undefined
    const load = plugin.load as (name: string) => string | undefined
    const browserId = resolveId('virtual:glassnews/mobile-license-files')
    expect(browserId).toBe('\0virtual:glassnews/mobile-license-files')
    const payload = load(browserId!)
    const names = JSON.parse(payload!.replace(/^export const bundledNoticeFiles = /, '')) as string[]
    expect(names).toHaveLength(26)
    expect(names.map((name) => 'licenses/' + name)).toEqual([...noticeAssets(root).keys()])
    expect(names.every((name) => !name.includes('/') && !name.includes('\\'))).toBe(true)
    expect(bundledLicenseUrl(WEB_BUNDLE_LICENSE_FILE, names, origin).href).toBe('https://localhost/licenses/web-bundle.json')
  })

  it('serves only flat compiled allowlist filenames, rooted at the current same-origin app', () => {
    expect(bundledLicenseUrl('LICENSE', allow, origin).href).toBe('https://localhost/licenses/LICENSE')
    expect(bundledLicenseUrl('Inter-OFL.txt', allow, 'http://127.0.0.1:3000/dev/index.html').href)
      .toBe('http://127.0.0.1:3000/dev/licenses/Inter-OFL.txt')
    for (const bad of ['../LICENSE', '%2fLICENSE', '/LICENSE', 'script.txt', 'https://elsewhere.test/LICENSE', 'LICENSE?next=elsewhere']) {
      expect(() => bundledLicenseUrl(bad, allow, origin)).toThrow()
    }
    expect(() => bundledLicenseUrl('LICENSE', allow, 'file:///test/index.html')).toThrow()
  })

  it('reads the exact UTF-8 text, requests no credentials, and forbids all redirects', async () => {
    const content = 'The Newsreader Project Authors – 著作権 \n\n© 2020\n'
    const stream = new ReadableStream({
      start(controller) {
        for (const byte of new TextEncoder().encode(content)) controller.enqueue(Uint8Array.of(byte))
        controller.close()
      },
    })
    const request = vi.fn<typeof fetch>(() => Promise.resolve(new Response(stream)))
    const stop = signal()
    await expect(readBundledLicense('LICENSE', allow, origin, stop, request)).resolves.toBe(content)
    expect(request).toHaveBeenCalledExactlyOnceWith('https://localhost/licenses/LICENSE', {
      credentials: 'omit', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer', signal: stop,
    })
    await expect(readBundledLicense('unknown.txt', allow, origin, stop, request)).rejects.toThrow()
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('does not pass server fallback pages, failed responses, or oversized bodies through as legal text', async () => {
    for (const response of [
      new Response('missing', { status: 404 }),
      new Response('success but app fallback', { headers: { 'Content-Type': 'text/html; charset=UTF-8' } }),
      new Response('<!doctype html><h1>Not a license</h1>'),
      new Response(' ', {}),
      new Response('x'.repeat(256 * 1024 + 1)),
    ]) await expect(readBundledLicense('LICENSE', allow, origin, signal(), async () => response)).rejects.toThrow()
  })

  it('retains the actual JS grant text and a differing declaration, but rejects incomplete or duplicated entries', () => {
    const one = { name: '@capacitor/synapse', version: '1.0.4', identifier: 'ISC', text: 'MIT License\nCopyright 2025 Ionic\n<A>original literal text</A>' }
    expect(parseBundledWebLicenses(JSON.stringify([one]))).toEqual([one])
    for (const invalid of [[], [one, one], [{ ...one, text: '' }], [{...one, identifier: null}], ['plain text instead of a grant']]) {
      expect(() => parseBundledWebLicenses(JSON.stringify(invalid))).toThrow()
    }
  })
})
