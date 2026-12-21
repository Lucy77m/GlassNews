import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { expect, it, vi } from 'vitest'
import type { FrontPageOverview as Overview } from '@/contracts/front-page'
import { resetPlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/constants'
import { flushSettings } from '@/settings/store'
import { FrontPageOverview } from '@/views/pulse/FrontPageOverview'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

vi.mock('@/settings/store', async actual => ({
  ...await actual<typeof import('@/settings/store')>(),
  flushSettings: vi.fn(),
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function data(headline: string): Overview {
  const time = '2026-12-22T08:00:00.000Z'
  return {
    generatedAt:time, hasHistory:false, changes:[],
    headlines:[{ topicId:'topic-1', kind:'headline', headline, version:1, latestObservedAt:time, reasons:[] }],
    coverage:{ windowHours:24, successfulBoards:1, failedBoards:0, partial:false, stale:false },
  }
}

it('hides the old edition immediately, waits for the preference write, and ignores a late reply after Undo', async () => {
  const { document, window } = parseHTML('<html><body><main></main></body></html>')
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  fixtureSystemUiLocale('en-US')
  const host = document.querySelector('main')!
  const root = createRoot(host)
  const deferredWrite = deferred<void>()
  const lateCuratedResponse = deferred<Overview>()
  const getFrontPageOverview = vi.fn()
    .mockResolvedValueOnce(data('Unfiltered first edition'))
    .mockImplementationOnce(() => lateCuratedResponse.promise)
    .mockResolvedValueOnce(data('Restored edition after Undo'))
  Object.assign(window, { glassNewsDesktop: { platform:'win32', frontPage:{ getFrontPageOverview } } })
  const flush = vi.mocked(flushSettings)
  flush.mockResolvedValue(undefined)
  const base = cloneDefaultSettings()
  const muted = { ...base, sources: { ...base.sources, mutedSources:['feed:a'] } }
  const render = (settings: typeof base) => root.render(createElement(FrontPageOverview, {
    settings, category:'tech', onOpenTopic: () => {}, onOpenDifference: () => {},
  }))
  try {
    await act(async () => render(base))
    expect(getFrontPageOverview).toHaveBeenCalledTimes(1)
    expect(host.textContent).toContain('Unfiltered first edition')

    flush.mockImplementationOnce(() => deferredWrite.promise)
    await act(async () => render(muted))
    expect(host.textContent).not.toContain('Unfiltered first edition')
    expect(getFrontPageOverview).toHaveBeenCalledTimes(1)
    await act(async () => deferredWrite.resolve(undefined))
    expect(getFrontPageOverview).toHaveBeenCalledTimes(2)

    await act(async () => render(base))
    expect(host.textContent).toContain('Restored edition after Undo')
    expect(getFrontPageOverview).toHaveBeenCalledTimes(3)
    await act(async () => lateCuratedResponse.resolve(data('Stale muted edition')))
    expect(host.textContent).not.toContain('Stale muted edition')
    expect(host.textContent).toContain('Restored edition after Undo')
  } finally {
    await act(async () => root.unmount())
    resetPlatformAdapter()
    vi.unstubAllGlobals()
  }
})
