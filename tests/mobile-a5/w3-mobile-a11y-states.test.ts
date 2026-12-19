import { parseHTML } from 'linkedom'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_MOBILE_SETTINGS } from '@/mobile/storage'
import { MobileAdaptiveShell } from '@/mobile/views/MobileAdaptiveShell'
import { MobileReadingAudioCard } from '@/mobile/views/MobileReadingAudioCard'
import { MobileSettingsTab } from '@/mobile/views/MobileSettingsTab'
import { MobileTabBar } from '@/mobile/views/MobileTabBar'

const t = (key: string) => key
const update = async () => undefined
const noop = () => undefined

afterEach(() => vi.unstubAllGlobals())

describe('A5 N02: known mobile controls expose their actual accessible state', () => {
  it('names the data saver switch by function instead of ON/OFF and exposes both values', () => {
    for (const checked of [true, false]) {
      const settings = { ...DEFAULT_MOBILE_SETTINGS, wifiOnlyImages: checked }
      const tree = createElement(MobileReadingAudioCard, { settings, t, onUpdateSettings: update })
      const { document } = parseHTML(renderToStaticMarkup(tree))
      expect(document.querySelector('[role="switch"][aria-label="mobile.a2.prefs.wifiOnlyImages"]')?.getAttribute('aria-checked')).toBe(String(checked))
      expect([...document.querySelectorAll('[role="switch"]')].every((element) => element.hasAttribute('aria-label'))).toBe(true)
    }
  })

  it('identifies the current tab and the settings language/paper selections', () => {
    const tab = createElement(MobileTabBar, { activeTab: 'settings', hasActiveRoute: false, t, onSelectTab: noop })
    const nav = parseHTML(renderToStaticMarkup(tab)).document
    expect(nav.querySelector('button[aria-current="page"]')?.getAttribute('data-testid')).toBe('mobile-tab-settings')
    const tree = createElement(MobileSettingsTab, {
      repo: null, settings: DEFAULT_MOBILE_SETTINGS, driverName: 'fixture',
      counts: { sources: 0, topics: 0, offline: 0, bookmarks: 0 }, adapterStates: [], syncRuns: [], t,
      onUpdateSettings: update, onOpenDiagnostics: noop, onOpenRules: noop, onOpenAbout: noop, onOpenPrivacy: noop,
      onReloadSnapshot: update, onShowToast: noop,
    })
    const settings = parseHTML(renderToStaticMarkup(tree)).document
    expect(settings.querySelector('[data-testid="paper-theme-studio-white"]')?.getAttribute('aria-pressed')).toBe('true')
    expect(settings.querySelector('[data-testid="locale-btn-en-US"]')?.getAttribute('aria-pressed')).toBe('false')
  })

  it('uses the caller’s localized labels for wide device panes', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    const tree = createElement(MobileAdaptiveShell, {
      list: 'Items', detail: 'A detail', placeholder: null, listLabel: 'ライブラリ', detailLabel: '詳細',
    })
    const { document } = parseHTML(renderToStaticMarkup(tree))
    expect(document.querySelector('[data-testid="adaptive-list-pane"]')?.getAttribute('aria-label')).toBe('ライブラリ')
    expect(document.querySelector('[data-testid="adaptive-detail-pane"]')?.getAttribute('aria-label')).toBe('詳細')
  })
})
