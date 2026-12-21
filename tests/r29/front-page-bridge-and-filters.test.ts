import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { expect, it, vi } from 'vitest'
import type { FrontPageBridge, FrontPageOverview as Overview } from '@/contracts/front-page'
import { cloneDefaultSettings } from '@/settings/constants'
import { FrontPageOverview } from '@/views/pulse/FrontPageOverview'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

it('retains hook order when the native front page becomes available, refreshes the active filters and renders no stale results without the capability', async () => {
  const { document, window } = parseHTML('<html><body><main></main></body></html>')
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  fixtureSystemUiLocale('en-US')
  const host = document.querySelector('main')!
  const root = createRoot(host)
  const result: Overview = { generatedAt: '2026-12-21T00:00:00Z', hasHistory: true, headlines: [], changes: [],
    coverage: { windowHours: 24, successfulBoards: 0, failedBoards: 1, stale: false, partial: true, failureReasons: ['synthetic local timeout'] } }
  const getFrontPageOverview = vi.fn().mockResolvedValue(result)
  const bridge: FrontPageBridge = { getFrontPageOverview, getReportDifference: async () => null }
  const settings = cloneDefaultSettings()
  const draw = (revision:number) => root.render(createElement(FrontPageOverview, { settings, revision, category: 'ai',
    lifecycleFilter: 'surging', regionFilter: 'en', includeBroadAi: true, unreadOnly: true, readTopicIds: ['seen-one', 'seen-two'],
    onOpenTopic: () => {}, onOpenDifference: () => {} }))
  try {
    await act(async () => draw(0))
    expect(host.textContent).toBe('')
    Object.assign(window, { glassNewsDesktop: { frontPage: bridge } })
    await act(async () => draw(1))
    expect(getFrontPageOverview).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'ai', lifecycleFilter: 'surging', regionFilter: 'en',
      includeBroadAi: true, unreadOnly: true, readTopicIds: ['seen-one', 'seen-two'] }))
    expect(host.textContent).toContain('synthetic local timeout')
    Reflect.deleteProperty(window, 'glassNewsDesktop')
    await act(async () => draw(2))
    expect(host.textContent).toBe('')
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
