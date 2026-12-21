import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseHTML } from 'linkedom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsOverlay } from '@/components/settings/SettingsOverlay'
import { Sidebar } from '@/components/shell/Sidebar'
import { SettingRow } from '@/components/settings/SettingRow'
import { desktopCompactLabels } from '@/i18n/desktop-presentation'
import { SETTINGS_SECTION_I18N_KEYS, VIEW_I18N_KEYS, translate } from '@/i18n'
import { CATEGORY_LABELS, CATEGORY_ORDER, type ViewId } from '@/lib/workspace-filters'
import { createElectronPlatformAdapter, resetPlatformAdapter, setPlatformAdapter, type GlassNewsDesktopBridge } from '@/platform'
import { cloneDefaultSettings } from '@/settings/constants'
import { SETTINGS_SECTIONS } from '@/settings/schema'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

const noOp = () => {}
const locale = 'ja-JP'
const freshSettings = cloneDefaultSettings
const views: ViewId[] = ['realtime', 'channels', 'github', 'watchlist', 'ai_desk']

function useTestPlatform(platform = 'win32') {
  fixtureSystemUiLocale(locale, { initializeRuntime: true })
  // Desktop bridges consult window during rendering; no native bridge is installed in this fixture.
  vi.stubGlobal('window', {})
  // Server rendering only reads the platform flag and whether the GitHub capability exists.
  setPlatformAdapter(createElectronPlatformAdapter({ platform, github: {} } as GlassNewsDesktopBridge))
}
function toDocument(content: Parameters<typeof renderToStaticMarkup>[0]) {
  return parseHTML('<html><body>' + renderToStaticMarkup(content) + '</body></html>').document
}
function makeSettings(section: ComponentProps<typeof SettingsOverlay>['section'] = 'appearance') {
  const props: ComponentProps<typeof SettingsOverlay> = {
    section, settings: freshSettings(), credentials: {}, storageBackend: 'local-storage', shortcutStatus: { activeAccelerator: '' },
    cluster: null, probe: null, onSectionChange: noOp, onRefreshProbe: noOp, onOpenContrast: noOp, onClose: noOp,
    onToast: noOp, onSyncAll: noOp, onSyncAdapter: noOp, onSyncFeeds: noOp, syncingAll: false,
    syncingAdapterId: null, syncingFeeds: false, syncStatuses: [], adapterStatuses: [],
  }
  props.settings.appearance.language = locale
  return toDocument(createElement(SettingsOverlay, props))
}
afterEach(() => { vi.unstubAllGlobals(); resetPlatformAdapter() })

describe('R29 Japanese Windows layout', () => {
  it('uses short visible names only for Japanese Windows, preserving other locale/platform names', () => {
    const labels = desktopCompactLabels(locale, 'win32')!
    expect(Object.keys(labels.views)).toEqual(views)
    expect(Object.keys(labels.categories)).toEqual(CATEGORY_ORDER)
    expect(Object.keys(labels.settings).sort()).toEqual(SETTINGS_SECTIONS.map(item => item.id).sort())
    expect(desktopCompactLabels(locale, 'linux')).toBeUndefined()
    expect(desktopCompactLabels(locale, 'darwin')).toBeUndefined()
    expect(desktopCompactLabels(locale, undefined)).toBeUndefined()
    expect(desktopCompactLabels('en-US', 'win32')).toBeUndefined()
  })
  it('keeps full left-navigation labels, real shortcuts, and exact custom category names', () => {
    useTestPlatform()
    const navigation = freshSettings().navigation
    const originalName = '元の名前を短縮しないユーザー分類'
    navigation.customTopics = [{ id: 'fixture', label: originalName, keywords: ['fixture'], scope: 'all',
      promotedToSidebar: true, createdAt: '2026-12-20T00:00:00Z' }]
    navigation.pinnedCategories = ['tech', 'custom:fixture']
    const props: ComponentProps<typeof Sidebar> = {
      view: 'realtime', domainFilter: 'all', domainCounts: { tech: 1234 }, navigation, motionOff: true,
      unreadWatchingCount: 1234, dueReviewCount: 12,
      onViewChange: noOp, onDomainFilterChange: noOp, onCreateTopic: noOp, getTopicActions: () => [],
      onCategoryMenuOpenChange: noOp, onToggleCollapse: noOp, onOpenCommandPalette: noOp, onOpenHelp: noOp,
      onOpenSourcesSettings: noOp, settingsOpen: false, onToggleSettings: noOp, collapsed: false, probe: null,
    }
    const doc = toDocument(createElement(Sidebar, props))
    const labels = desktopCompactLabels(locale, 'win32')!
    for (const [i, id] of views.entries()) {
      const label = doc.querySelector('[data-r29-nav-label="' + id + '"]')!
      const trigger = label.closest('button')!
      expect(label.textContent).toBe(labels.views[id])
      expect(label.classList.contains('whitespace-nowrap')).toBe(true)
      const full = translate(locale, VIEW_I18N_KEYS[id])
      expect(trigger.title).toContain(full)
      expect(trigger.getAttribute('aria-label')).toContain(full)
      expect(trigger.querySelector('kbd')?.textContent).toBe(String(i + 1))
    }
    for (const id of CATEGORY_ORDER) {
      const label = doc.querySelector('[data-r29-category-label="' + id + '"]')!
      const trigger = label.closest('button')!
      expect(label.textContent).toBe(labels.categories[id])
      expect(trigger.title).toBe(CATEGORY_LABELS[id])
      expect(trigger.getAttribute('aria-label')).toContain(CATEGORY_LABELS[id])
    }
    const custom = doc.querySelector<HTMLElement>('[data-category-id="custom:fixture"]')!
    expect(custom.title).toBe(originalName)
    expect(custom.textContent).toContain(originalName)
  })
  it('renders eight nonshrinking horizontal settings tabs with complete accessible names', () => {
    useTestPlatform()
    const doc = makeSettings()
    const labels = desktopCompactLabels(locale, 'win32')!
    const tabs = Array.from(doc.querySelectorAll('[data-r29-settings-tab-label]'))
    expect(tabs).toHaveLength(8)
    expect(tabs[0].closest('button')?.getAttribute('aria-selected')).toBe('true')
    for (const { id } of SETTINGS_SECTIONS) {
      const tab = tabs.find(item => item.getAttribute('data-r29-settings-tab-label') === id)!
      const trigger = tab.closest('button')!
      expect(tab.textContent).toBe(labels.settings[id])
      expect(trigger.title).toBe(translate(locale, SETTINGS_SECTION_I18N_KEYS[id]))
      expect(trigger.getAttribute('aria-label')).toContain(trigger.title)
      expect(trigger.classList.contains('shrink-0')).toBe(true)
      expect(tab.classList.contains('whitespace-nowrap')).toBe(true)
      expect(trigger.closest('[role=tablist]')?.classList.contains('overflow-x-auto')).toBe(true)
    }
  })
  it('keeps the complete setting label and real search anchor when narrow rows can wrap controls', () => {
    useTestPlatform()
    const description = 'ウィンドウを狭くしても設定名を省略しない'
    const doc = toDocument(createElement(SettingRow, { label: description, anchor: 'layout-fixture',
      children: createElement('button', {}, 'test control') }))
    const row = doc.querySelector('[data-settings-anchor=layout-fixture]')!
    expect(row.hasAttribute('data-ja-compact-setting')).toBe(true)
    const label = row.querySelector<HTMLElement>('[data-r29-setting-label]')!
    expect(label.textContent).toBe(description)
    expect(label.title).toBe(description)
    expect(row.querySelector('button')?.textContent).toBe('test control')
  })
  it('does not alter Japanese Linux tabs or their setting rows', () => {
    useTestPlatform('linux')
    const doc = makeSettings()
    expect(doc.querySelector('[data-r29-settings-tab-label=appearance]')?.textContent)
      .toBe(translate(locale, 'section.appearance'))
    expect(doc.querySelector('[data-ja-compact-setting]')).toBeNull()
  })
})
