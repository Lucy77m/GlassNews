import { act, createElement, useState } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsOverlay } from '@/components/settings/SettingsOverlay'
import { settingsGroupForAnchor } from '@/components/settings/settings-navigation-map'
import { SETTINGS_SEARCH_ENTRIES, searchSettings } from '@/components/settings/settings-search-index'
import { SETTINGS_SECTION_I18N_KEYS, translate } from '@/i18n'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter, type PlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/constants'
import { SETTINGS_SECTIONS, type DesktopSettingsV1, type SettingsSectionId } from '@/settings/schema'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

// This suite tests React search/scroll wiring; WebGL is covered by serialized desktop E2E.
vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

let root: Root
let host: HTMLElement
let scrolls: { anchor: string; hidden: boolean; options?: ScrollIntoViewOptions }[]

beforeEach(async () => {
  vi.useFakeTimers()
  const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
  Object.defineProperty(document, 'oninput', { value: null })
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  for (const name of [
    'Element', 'Node', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement',
    'HTMLSelectElement', 'HTMLTextAreaElement', 'HTMLFieldSetElement', 'HTMLFormElement',
    'MutationObserver',
  ]) {
    vi.stubGlobal(name, (window as unknown as Record<string, unknown>)[name])
  }
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(16), 16))
  vi.stubGlobal('cancelAnimationFrame', (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle))
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Settings fixture does not access the network')))
  scrolls = []
  HTMLElement.prototype.scrollIntoView = function (options) {
    const { settingsAnchor } = this.dataset
    if (settingsAnchor) scrolls.push({
      anchor: settingsAnchor, hidden: !!this.closest('[hidden]'), options: typeof options === 'object' ? options : undefined,
    })
  }
  host = document.getElementById('root')!
  setPlatformAdapter(createBrowserPlatformAdapter())
  fixtureSystemUiLocale('zh-CN')
  root = (await import('react-dom/client')).createRoot(host)
})

afterEach(async () => {
  await act(() => root.unmount())
  resetPlatformAdapter()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function renderSettings(start: SettingsSectionId, desktop = true, patch?: (settings: DesktopSettingsV1) => void) {
  if (desktop) {
    const adapter = createBrowserPlatformAdapter()
    adapter.desktop = { platform: 'win32', github: {} } as NonNullable<PlatformAdapter['desktop']>
    vi.stubGlobal('glassNewsDesktop', {
      r20: { searchWatch: { list: async () => [], listApiKeyStatus: async () => [] } },
    })
    setPlatformAdapter(adapter)
  }
  const settings = cloneDefaultSettings()
  patch?.(settings)
  const noop = () => {}
  function Fixture() {
    const [section, setSection] = useState<SettingsSectionId>(start)
    return createElement(SettingsOverlay, {
      section,
      onSectionChange: setSection,
      settings,
      credentials: {},
      storageBackend: desktop ? 'electron-ipc' : 'local-storage',
      shortcutStatus: { activeAccelerator: '' },
      cluster: null,
      probe: null,
      rightRailCollapsed: true,
      
      onOpenContrast: noop,
      onClose: noop,
      onToast: noop,
      onSyncAll: noop,
      onSyncAdapter: noop,
      onSyncFeeds: noop,
      syncingAll: false,
      syncingAdapterId: null,
      syncingFeeds: false,
      syncStatuses: [],
      adapterStatuses: [],
    })
  }
  await act(() => root.render(createElement(Fixture)))
  await settle()
}

/** Every page but the first loads on demand. */
async function settle() {
  await act(() => vi.dynamicImportSettled())
}

function pane() {
  return host.querySelector<HTMLElement>('[data-settings-scroll]')!
}

async function selectTab(section: SettingsSectionId) {
  const index = SETTINGS_SECTIONS.findIndex(item => item.id === section)
  await act(() => host.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index].click())
  await settle()
}

async function fillSearch(term: string) {
  const input = host.querySelector<HTMLInputElement>(
    `input[aria-label="${translate('zh-CN', 'r23.settings.searchAria')}"]`,
  )!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, term)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  return input
}

async function chooseSearchResult(term: string, byMouse = false) {
  const input = await fillSearch(term)
  const first = host.querySelector<HTMLButtonElement>('[role="listbox"] [role="option"]')
  expect(first, `Expected visible settings search result for ${term}`).not.toBeNull()
  await act(() => {
    if (byMouse) first!.click()
    else {
      const enter = new window.Event('keydown', { bubbles: true, cancelable: true })
      Object.assign(enter, { key: 'Enter', code: 'Enter' })
      input.dispatchEvent(enter)
    }
  })
}

async function pressSearchKey(key: string) {
  const input = host.querySelector<HTMLInputElement>(
    `input[aria-label="${translate('zh-CN', 'r23.settings.searchAria')}"]`,
  )!
  await act(() => {
    const event = new window.Event('keydown', { bubbles: true, cancelable: true })
    Object.assign(event, { key, code: key })
    input.dispatchEvent(event)
  })
}

async function advance(ms = 16) {
  await settle()
  await act(() => vi.advanceTimersByTimeAsync(ms))
}

describe('R29 W4 settings search positioning', () => {
  it.each([
    ['language', 'appearance', 'appearance-language'],
    ['TTS', 'appearance', 'reading-tts'],
    ['API key', 'byok', 'byok-providers'],
    ['SMTP', 'automation', 'automation-smtp'],
    ['门控', 'automation', 'agent-gates'],
    ['关心词', 'sources', 'sources-keywords'],
    ['键盘速览', 'automation', 'shortcuts-keymap'],
    ['脱敏', 'diagnostics', 'diagnostics-bundle'],
  ] as const)('jumps %s to the visible %s setting from another tab', async (query, section, anchor) => {
    await renderSettings(section === 'appearance' ? 'byok' : 'appearance')
    await chooseSearchResult(query, section === 'sources')
    await advance()

    const index = SETTINGS_SECTIONS.findIndex(item => item.id === section)
    expect(host.querySelectorAll('[role="tab"]')[index].getAttribute('aria-selected')).toBe('true')
    const target = pane().querySelector<HTMLElement>(`[data-settings-anchor="${anchor}"]`)
    expect(target?.dataset.settingsFocusHighlight).toBe('pulse')
    expect(scrolls).toEqual([{ anchor, hidden: false, options: { behavior: 'smooth', block: 'start', inline: 'nearest' } }])
    const group = settingsGroupForAnchor(anchor)
    if (group) {
      expect(target?.closest(`[data-settings-group="${group}"]`)?.querySelector('button')?.getAttribute('aria-expanded')).toBe('true')
    }
  })

  it('mounts a unique real target for every indexed result across all five tabs, inside folded groups too', async () => {
    await renderSettings('appearance')
    for (const { id } of SETTINGS_SECTIONS) {
      await selectTab(id)
      for (const header of pane().querySelectorAll<HTMLButtonElement>('[data-settings-group] > button')) {
        if (header.getAttribute('aria-expanded') === 'false') await act(() => header.click())
      }
      await settle()
      const anchors = [...pane().querySelectorAll<HTMLElement>('[data-settings-anchor]')]
        .map((node) => node.dataset.settingsAnchor)
      const indexed = SETTINGS_SEARCH_ENTRIES.filter(entry => entry.section === id)
      expect(indexed.length, translate('zh-CN', SETTINGS_SECTION_I18N_KEYS[id])).toBeGreaterThan(0)
      for (const { anchor } of indexed) expect(anchors.filter(value => value === anchor), anchor).toHaveLength(1)
    }
  })

  it('does not offer Windows-only result anchors in the browser data preview', async () => {
    await renderSettings('appearance', false)
    for (const query of ['协议', 'GitHub PAT', 'Tavily']) {
      await fillSearch(query)
      expect(host.querySelectorAll('[role="listbox"] [role="option"]')).toHaveLength(0)
    }
    expect(scrolls).toEqual([])
  })

  it('cancels an older queued scroll and replays the same result on a fresh selection', async () => {
    await renderSettings('appearance')
    await chooseSearchResult('language')
    await chooseSearchResult('字号')
    await advance()
    expect(scrolls.map(call => call.anchor)).toEqual(['appearance-typography'])
    expect(pane().querySelector('[data-settings-focus-highlight]')?.getAttribute('data-settings-anchor')).toBe('appearance-typography')
    await chooseSearchResult('字号')
    await advance()
    expect(scrolls.map(call => call.anchor)).toEqual(['appearance-typography', 'appearance-typography'])
  })

  it('keeps modified-only navigation and filtering on the same keyboard selection', async () => {
    await renderSettings('sources', true, (settings) => {
      settings.appearance.density = 'compact'
      settings.byok.debateMaxRounds = settings.byok.debateMaxRounds === 2 ? 3 : 2
    })
    const modifiedFilter = [...host.querySelectorAll<HTMLButtonElement>('button')]
      .find(button => button.textContent === translate('zh-CN', 'r23.settings.modifiedOnly'))!
    const options = () => [...host.querySelectorAll<HTMLButtonElement>('[role="listbox"] [role="option"]')]
    await act(() => modifiedFilter.click())
    expect(options()).toHaveLength(2)
    expect(options()[0]?.getAttribute('aria-selected')).toBe('true')
    await pressSearchKey('ArrowUp')
    expect(options()[1]?.getAttribute('aria-selected')).toBe('true')
    await pressSearchKey('Enter')
    await advance()
    expect(scrolls.map(call => call.anchor)).toEqual(['section-byok'])

    await fillSearch('SMTP')
    expect(options()).toHaveLength(0)
    await fillSearch('language')
    expect(options()).toHaveLength(1)
    const clear = host.querySelector<HTMLButtonElement>(
      `button[aria-label="${translate('zh-CN', 'r23.settings.clearSearch')}"]`,
    )!
    await act(() => clear.click())
    expect(options()).toHaveLength(2)
    expect(options()[0]?.getAttribute('aria-selected')).toBe('true')
    expect(modifiedFilter.getAttribute('aria-pressed')).toBe('true')
  })

  it('repeats the collapsed keyword-rules jump without leaving a stale pulse when navigating away', async () => {
    await renderSettings('sources')
    for (let repetition = 0; repetition < 2; repetition++) {
      const header = host.querySelector<HTMLButtonElement>('[data-settings-group="sources-rules"] button')!
      if (header.getAttribute('aria-expanded') === 'true') await act(() => header.click())
      expect(header.getAttribute('aria-expanded')).toBe('false')
      await chooseSearchResult('关心词')
      await advance()
      expect(header.getAttribute('aria-expanded')).toBe('true')
    }
    expect(scrolls.map(call => [call.anchor, call.hidden])).toEqual([['sources-keywords', false], ['sources-keywords', false]])
    await selectTab('appearance')
    await selectTab('sources')
    await advance()
    expect(scrolls).toHaveLength(2)
    expect(host.querySelector('[data-settings-focus-highlight]')).toBeNull()
  })

  it('uses the same language setting first, discovers it in all four languages and clears the motion-free mark after 1.5s', async () => {
    document.documentElement.dataset.motion = 'off'
    await renderSettings('appearance')
    await chooseSearchResult('language')
    await advance()
    const language = pane().querySelector<HTMLElement>('[data-settings-anchor="appearance-language"]')!
    expect(language.parentElement?.firstElementChild).toBe(language)
    expect(language.querySelector('select')?.getAttribute('aria-label')).toBe('界面语言')
    expect(language.querySelectorAll('option')).toHaveLength(5)
    expect(scrolls.at(-1)?.options?.behavior).toBe('auto')
    expect(language.dataset.settingsFocusHighlight).toBe('steady')
    await advance(1499)
    expect(language.dataset.settingsFocusHighlight).toBe('steady')
    await advance(1)
    expect(language.hasAttribute('data-settings-focus-highlight')).toBe(false)
    for (const query of ['显示语言', 'language settings', '画面言語', '표시 언어']) {
      expect(searchSettings(query)[0]?.anchor).toBe('appearance-language')
    }
  })
})
