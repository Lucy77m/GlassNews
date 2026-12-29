import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseHTML } from 'linkedom'
import { SettingsOverlay } from '@/components/settings/SettingsOverlay'
import { ShortcutsSection } from '@/components/settings/sections/ShortcutsSection'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter, type PlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/constants'
import { SETTINGS_SECTIONS } from '@/settings/schema'

vi.mock('@/i18n/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: 'en-US' }) }))
const noop = () => {}
const toDocument = (element: Parameters<typeof renderToStaticMarkup>[0]) =>
  parseHTML('<html><body>' + renderToStaticMarkup(element) + '</body></html>').document

function overlay(section: ComponentProps<typeof SettingsOverlay>['section']) {
  return toDocument(createElement(SettingsOverlay, {
    section, settings: cloneDefaultSettings(), credentials: {}, storageBackend: 'local-storage', shortcutStatus: { activeAccelerator: '' },
    cluster: null, probe: null, onSectionChange: noop, onOpenContrast: noop, onClose: noop, onToast: noop, onSyncAll: noop,
    onSyncAdapter: noop, onSyncFeeds: noop, syncingAll: false, syncingAdapterId: null, syncingFeeds: false, syncStatuses: [], adapterStatuses: [],
  }))
}

afterEach(() => resetPlatformAdapter())

describe('R41 settings preview column', () => {
  it('shows the live page proof next to appearance and reading only', () => {
    const proof = overlay('appearance')
    expect(proof.querySelector('[data-workspace-rail]')?.textContent).toContain('settings.layoutRealTimePreview')
    for (const { id } of SETTINGS_SECTIONS.filter((item) => item.id !== 'appearance')) {
      expect(overlay(id).body.textContent, id).not.toContain('settings.layoutRealTimePreview')
    }
  })

  it('offers no page reset where nothing can be restored as a whole', () => {
    expect(overlay('automation').body.textContent).toContain('settings.restoreTheDefaultOfThis')
    expect(overlay('diagnostics').body.textContent).not.toContain('settings.restoreTheDefaultOfThis')
  })

  it('documents all five navigation keys', () => {
    const adapter = createBrowserPlatformAdapter()
    adapter.desktop = { platform: 'win32', github: {} } as NonNullable<PlatformAdapter['desktop']>
    setPlatformAdapter(adapter)
    const doc = toDocument(createElement(ShortcutsSection, {
      settings: cloneDefaultSettings(), shortcutStatus: { activeAccelerator: '' }, storageBackend: 'electron-ipc', onToast: noop,
    }))
    expect(doc.body.textContent).toContain('1 2 3 4 5')
  })
})
