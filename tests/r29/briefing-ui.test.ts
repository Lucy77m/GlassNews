import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DailyBriefingModal } from '../../src/components/briefing/DailyBriefingModal'
import type { DailyBriefing } from '../../src/contracts/r8'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter } from '../../src/platform'
import { cloneDefaultSettings } from '../../src/settings/constants'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

let host: HTMLElement
let root: Root
beforeEach(() => {
  const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  for (const key of ['HTMLElement','Element','Node','HTMLButtonElement','MutationObserver']) {
    vi.stubGlobal(key, (window as unknown as Record<string,unknown>)[key])
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  host = document.getElementById('root')!
  root = createRoot(host)
})
afterEach(async () => {
  await act(() => root.unmount())
  resetPlatformAdapter()
  vi.unstubAllGlobals()
})

it('opens the actual modal on the current category and copies the selected edition; additional exports stay under one disclosure', async () => {
  fixtureSystemUiLocale('en-US')
  const adapter = createBrowserPlatformAdapter()
  const now = new Date()
  const dateKey = now.toLocaleDateString('sv-SE')
  function issue(label: string): DailyBriefing {
    return { id:'briefing:' + dateKey, dateKey, generatedAt:now.toISOString(), topTopics:[], keywordHits:[],
      watchedUpdates:[], githubReleases:[], totalItems:0, leadSummary:label }
  }
  const generate = vi.spyOn(adapter.briefing,'generate').mockResolvedValue(issue('Only AI edition'))
  const get = vi.spyOn(adapter.briefing,'get').mockResolvedValue(issue('Whole desk edition'))
  vi.spyOn(adapter.briefing,'list').mockResolvedValue([])
  setPlatformAdapter(adapter)
  const copy = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable:true, value:{writeText:copy} })
  const settings = cloneDefaultSettings()
  settings.reading.aiCircleIncludeBroadMentions = true
  try {
    const noop = () => {}
    await act(async () => root.render(createElement(DailyBriefingModal,{category:'ai',categoryLabel:'AI',settings,
      onClose:noop,onToast:noop,alerts:[],onDismissAlert:noop,onClearAlerts:noop,onJumpTopic:noop,onJumpAlert:noop})))
    const btn = (s:string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === s)!
    expect(generate).toHaveBeenCalledWith(expect.objectContaining({category:'ai',includeBroadAi:true}))
    expect(host.textContent).toContain('Only AI edition')
    expect(btn('Current category · AI').getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('details summary')?.textContent).toBe('More exports')
    expect(btn('Save as .md').closest('details')).toBeTruthy()
    expect(btn('Copy Markdown').closest('details')).toBeNull()
    await act(() => btn('Copy Markdown').click())
    expect(copy).toHaveBeenCalledWith(expect.stringContaining('Only AI edition'))
    await act(() => btn('All categories').click())
    expect(get).toHaveBeenCalledWith(dateKey)
    expect(host.textContent).toContain('Whole desk edition')
    expect(host.textContent).not.toContain('Only AI edition')
    await act(() => btn('Copy Markdown').click())
    expect(copy).toHaveBeenLastCalledWith(expect.stringContaining('Whole desk edition'))
  } finally { Reflect.deleteProperty(navigator,'clipboard') }
})
