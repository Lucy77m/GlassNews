import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { parseHTML } from 'linkedom'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { translate } from '@/i18n'
import { DEFAULT_MOBILE_SETTINGS } from '@/mobile/storage/schema'
import { MobileChannelsTab } from '@/mobile/views/MobileChannelsTab'

const gateJs = readFileSync(new URL('../../android/app/src/androidTest/assets/a5-public-read-gate.js', import.meta.url), 'utf8')
const PUBLIC_URL = 'https://feeds.bbci.co.uk/sport/rss.xml'

type Input = {url: string; method: string; scope: string; allowLan: boolean; userInitiated: boolean;
  disableRedirects: boolean; requestId: string; headers?: Record<string, string>; data?: unknown}
type Bridge = (plugin: string, method: string, input: Partial<Input>) => Promise<object>
type Witness = { arm(): boolean; state(): Record<string, boolean | number | null> }

function fixture(mode: string, response: object = { status: 200 }) {
  const native = vi.fn<Bridge>(async () => response)
  const cap = { getPlatform: () => 'android', nativePromise: native as Bridge }
  const window = { Capacitor: cap } as {Capacitor: typeof cap; __GN_W5_PUBLIC_PROBE_GATE?: Witness}
  const absentInternet = vi.fn(async () => { throw new Error('No web transport in this fixture') })
  const install = runInNewContext(gateJs, { window, fetch: absentInternet }) as (mode: string) => boolean
  expect(install(mode)).toBe(true)
  const gate = window.__GN_W5_PUBLIC_PROBE_GATE!
  const sample = (patch: Partial<Input> = {}) => cap.nativePromise('GlassNewsLanTransfer', 'requestBound', {
    url: PUBLIC_URL, method: 'GET', scope: 'public', allowLan: false, userInitiated: false,
    disableRedirects: true, requestId: 'fixture-one', ...patch,
  })
  return { native, sample, gate, absentInternet, cap }
}

describe('W5 test-APK only public read gate, offline simulation', () => {
  it('will not dispatch even the exact request before the explicit gate arm', async () => {
    const f = fixture('bbc-sport')
    await expect(f.sample()).rejects.toThrow('W5 scoped test')
    expect(f.gate.arm()).toBe(false)
    expect(f.gate.state()).toMatchObject({ armed: false, allowed: 0, otherBlocked: 1, httpStatus: null })
    expect(f.native).not.toHaveBeenCalled()
    expect(f.absentInternet).not.toHaveBeenCalled()
  })

  it('forwards one untouched real-bridge-shaped call and the identical response, including a status of 429', async () => {
    const v = { status: 429, get data() { throw new Error('Response body must not be read by the probe gate') } }
    const f = fixture('bbc-sport', v)
    expect(f.gate.arm()).toBe(true)
    const headers = { 'User-Agent': 'Generic fixture', 'Accept-Language': 'en', Accept: 'application/xml' }
    const told = await f.sample({ headers })
    expect(told).toBe(v)
    expect(f.native).toHaveBeenCalledExactlyOnceWith('GlassNewsLanTransfer', 'requestBound',
      expect.objectContaining({ url: PUBLIC_URL, method: 'GET', headers, allowLan: false }))
    expect(f.gate.state()).toMatchObject({ allowed: 1, httpStatus: 429, completed: true, otherBlocked: 0 })
    await expect(f.sample()).rejects.toThrow()
    await expect(f.sample({ url: 'https://other.test/feed' })).rejects.toThrow()
    expect(f.native).toHaveBeenCalledTimes(1)
    expect(f.gate.state()).toMatchObject({ allowed: 1, httpStatus: 429, otherBlocked: 2 })
    expect(f.absentInternet).not.toHaveBeenCalled()
  })

  it('does not let a credential, body, unauthorized referer, redirect policy or unknown endpoint through', async () => {
    const forbidden: Array<Partial<Input>> = [
      { headers: { Authorization: 'synthetic-not-a-key' } }, { headers: { 'X-Unknown': 'test' } },
      { headers: { Cookie: 'fixture' } }, { headers: { Referer: 'https://other.test/private' } },
      { data: 'not an approved request' }, { scope: 'webdav' }, { allowLan: true },
      { url: 'https://example.test/fallback' }, { method: 'POST' }, { disableRedirects: false },
    ]
    for (const patch of forbidden) {
      const f = fixture('bbc-sport')
      expect(f.gate.arm()).toBe(true)
      await expect(f.sample(patch)).rejects.toThrow()
      expect(f.native).not.toHaveBeenCalled()
    }
  })

  it('keeps the fixed HN reader preparation offline, then associates only the approved item API reply', async () => {
    const f = fixture('hn-thread', { status: 302 })
    await expect(f.sample({ url: 'https://news.ycombinator.com/item?id=43279239' })).rejects.toThrow()
    expect(f.gate.state()).toMatchObject({ offlineReaderSuppressed: 1, otherBlocked: 0, allowed: 0 })
    expect(f.gate.arm()).toBe(true)
    const result = await f.sample({ url: 'https://hn.algolia.com/api/v1/items/43279239',
      headers: { referer: 'https://news.ycombinator.com/' } })
    expect(result).toEqual({ status: 302 })
    await expect(f.sample({ url: 'https://other.test/redirect' })).rejects.toThrow()
    expect(f.gate.state()).toMatchObject({ allowed: 1, completed: true, httpStatus: 302, otherBlocked: 1 })
    expect(f.native).toHaveBeenCalledTimes(1)
  })

  it('finds the fixed BBC channel using the exact AndroidTest expression on real rendered mobile markup', () => {
    const sourceFile = new URL(
      '../../android/app/src/androidTest/java/com/glassnews/app/mobile/GlassNewsMobilePublicReadTest.java',
      import.meta.url,
    )
    const java = readFileSync(sourceFile, 'utf8')
    const literal = java.match(/\bString BBC_ROW\s*=\s*("[^"\r\n]+")\s*;/)?.[1]
    expect(literal).toBeDefined()
    const selectBbc = JSON.parse(literal!) as string
    const noop = () => {}
    const channelMarkup = (networkMode: 'global' | 'cn-direct') => renderToStaticMarkup(
      createElement(MobileChannelsTab, {
        repo: null, settings: { ...DEFAULT_MOBILE_SETTINGS, networkMode, locale: 'en-US' },
        adapterStates: [], feeds: [], t: (key, vars) => translate('en-US', key, vars),
        onOpenChannel: noop, onOpenDirectory: noop, onOpenSmartChannels: noop, onOpenRules: noop,
        onToggleSourcePack: noop, onAddCustomRss: async () => {}, onDeleteCustomRss: async () => {},
        onShowToast: noop,
      }),
    )
    const noBbc = parseHTML(channelMarkup('cn-direct')).document
    expect(runInNewContext(selectBbc, { document: noBbc })).toBeUndefined()
    const global = parseHTML(channelMarkup('global')).document
    const selected = runInNewContext(selectBbc, { document: global }) as HTMLButtonElement
    expect(selected.tagName).toBe('BUTTON')
    expect(selected.querySelector('span.truncate')?.textContent).toBe('BBC Sport')
  })
})
