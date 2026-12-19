import { parseHTML } from 'linkedom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HttpResponse } from '@capacitor/core'
import type { BoundMobileHttpRequester } from '@/mobile/native/bound-http-bridge'
import { GLASSNEWS_LATEST_RELEASE_API, GLASSNEWS_RELEASES_WEB_URL } from '@/contracts/release-repository'
import { MobileUpdateCheckAction } from '@/mobile/views/MobileUpdateCheckAction'
import type { MobileTranslateFn } from '@/mobile/views/time-format'
import { mobileA5Update } from '@/i18n/locales/en-US/mobile-a5-update'

const fixture = vi.hoisted(() => ({
  android: true,
  installed: vi.fn(),
  request: vi.fn<BoundMobileHttpRequester>(),
  open: vi.fn(),
}))

vi.mock('@capacitor/core', async (original) => {
  const real = await original<typeof import('@capacitor/core')>()
  return { ...real, Capacitor: { ...real.Capacitor, isNativePlatform: () => fixture.android,
    getPlatform: () => fixture.android ? 'android' : 'web' } }
})
vi.mock('@capacitor/app', async (original) => {
  const real = await original<typeof import('@capacitor/app')>()
  return { ...real, App: { ...real.App, getInfo: fixture.installed } }
})
vi.mock('@capacitor/browser', async (original) => {
  const real = await original<typeof import('@capacitor/browser')>()
  return { ...real, Browser: { ...real.Browser, open: fixture.open } }
})
vi.mock('@/mobile/native/bound-http-bridge', () => ({ requestBoundMobileHttp: fixture.request }))

const en = { ...mobileA5Update, 'mobile.a3.common.close': 'Close' } as Record<string, string>
const t: MobileTranslateFn = (key, vars) => (en[key] ?? key).replace(/\{(\w+)\}/g, (all, name: string) => String(vars?.[name] ?? all))
const releaseResponse = (tag_name: string): HttpResponse => ({
  url: GLASSNEWS_LATEST_RELEASE_API, status: 200, headers: {},
  data: { tag_name, draft: false, prerelease: false, html_url: 'https://elsewhere.example.org/ignored' },
})

beforeEach(() => {
  fixture.android = true
  fixture.installed.mockReset().mockResolvedValue({ id: 'com.glassnews.app.mobile', version: '0.1.1', build: '102' })
  fixture.request.mockReset()
  fixture.open.mockReset().mockResolvedValue(undefined)
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

async function launch() {
  const dom = parseHTML('<html><body><main></main></body></html>')
  vi.stubGlobal('document', dom.document)
  vi.stubGlobal('window', dom.window)
  vi.stubGlobal('HTMLElement', dom.window.HTMLElement)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  // linkedom does not implement the dialog top layer. Model only the API needed
  // to exercise the same real action and result components as an Android click.
  const create = dom.document.createElement.bind(dom.document) as (name: string) => HTMLElement
  vi.spyOn(dom.document, 'createElement').mockImplementation(((name: string) => {
    const node = create(name)
    if (name === 'dialog') {
      Object.defineProperty(node, 'open', { get: () => node.hasAttribute('open') })
      Object.assign(node, { showModal: () => node.setAttribute('open', ''), close: () => node.removeAttribute('open') })
    }
    return node
  }) as typeof dom.document.createElement)
  const main = dom.document.querySelector('main')!
  const root = createRoot(main)
  await act(async () => root.render(createElement(MobileUpdateCheckAction, { t })))
  return {
    main,
    clickCheck: async (count = 1) => {
      await act(async () => {
        const trigger = main.querySelector('button[aria-haspopup="dialog"]') as HTMLButtonElement
        for (let i = 0; i < count; i++) trigger.click()
        // Keep the click handler's dynamic service and build-info imports in this
        // act scope, rather than allowing their eventual state update to escape it.
        await vi.dynamicImportSettled()
      })
      // React starts the sheet's own lazy import on the first render committed by
      // the previous act. Settle that distinct chunk before asserting real DOM.
      await act(async () => { await vi.dynamicImportSettled() })
    },
    button: (label: string) => Array.from(main.querySelectorAll('dialog button')).find(b => b.textContent === label) as HTMLButtonElement | undefined,
    unmount: async () => act(async () => root.unmount()),
  }
}

async function shown(contains: string) {
  await vi.waitFor(async () => {
    await act(async () => {})
    expect(document.querySelector('dialog [role="status"]')?.textContent).toContain(contains)
  })
}

describe('A5 W4 manual release action', () => {
  it('checks only after an explicit tap, coalesces a second tap, and opens only the known Releases page on another tap', async () => {
    fixture.request.mockResolvedValue(releaseResponse('v0.2.0'))
    const ui = await launch()
    try {
      expect(fixture.installed).not.toHaveBeenCalled()
      expect(fixture.request).not.toHaveBeenCalled()
      await ui.clickCheck(2)
      await shown('GitHub lists a newer GlassNews release, 0.2.0')
      expect(fixture.installed).toHaveBeenCalledTimes(1)
      expect(fixture.request).toHaveBeenCalledTimes(1)
      expect(fixture.open).not.toHaveBeenCalled()
      await act(async () => ui.button('Open GitHub Releases')!.click())
      expect(fixture.open).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: GLASSNEWS_RELEASES_WEB_URL }))
      expect(fixture.request).toHaveBeenCalledTimes(1)
    } finally { await ui.unmount() }
  })

  it('does not mislabel a 0.1.1 app as up to date when GitHub only lists 0.1.0', async () => {
    fixture.request.mockResolvedValue(releaseResponse('v0.1.0'))
    const ui = await launch()
    try {
      await ui.clickCheck()
      await shown('0.1.0, older than your installed 0.1.1')
      expect(ui.main.querySelector('dialog [role="status"]')?.textContent).not.toContain('matches')
    } finally { await ui.unmount() }
  })

  it('does not present the browser preview as an installed app or start a browser network check', async () => {
    fixture.android = false
    const ui = await launch()
    try {
      await ui.clickCheck()
      await shown('The browser preview does not check')
      expect(fixture.installed).not.toHaveBeenCalled()
      expect(fixture.request).not.toHaveBeenCalled()
    } finally { await ui.unmount() }
  })

  it('cancels an in-flight check when closed and does not surface a late result or retry', async () => {
    let answer: (value: HttpResponse) => void = () => {}
    fixture.request.mockImplementation(() => new Promise(resolve => { answer = resolve }))
    const ui = await launch()
    try {
      await ui.clickCheck()
      await shown('Checking GitHub Releases')
      await vi.waitFor(() => expect(fixture.request).toHaveBeenCalledTimes(1))
      const signal = fixture.request.mock.calls[0]?.[2]
      expect(signal?.aborted).toBe(false)
      await act(async () => ui.button('Close')!.click())
      expect(signal?.aborted).toBe(true)
      await act(async () => answer(releaseResponse('v0.2.0')))
      expect(ui.main.querySelector('dialog')).toBeNull()
      expect(fixture.request).toHaveBeenCalledTimes(1)
    } finally { await ui.unmount() }
  })
})
