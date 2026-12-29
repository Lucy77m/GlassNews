import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { describe, expect, it, vi } from 'vitest'
import { useSettingsPanelNavigation } from '@/app/hooks/useSettingsPanelNavigation'
import { SettingsOverlay } from '@/components/settings/SettingsOverlay'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter, type PlatformAdapter } from '@/platform'
import { cloneDefaultSettings } from '@/settings/constants'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

describe('R30 shared GitHub PAT and Copilot model settings shortcuts', () => {
  it('reveals both real controls, replays the requested anchor, and retires focus when leaving', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
    Object.defineProperty(document, 'oninput', { value: null })
    vi.stubGlobal('document', document)
    vi.stubGlobal('window', window)
    for (const name of [
      'Element', 'Node', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLSelectElement',
      'HTMLTextAreaElement', 'HTMLFieldSetElement', 'HTMLFormElement', 'MutationObserver',
    ]) vi.stubGlobal(name, (window as unknown as Record<string, unknown>)[name])
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(16), 16))
    vi.stubGlobal('cancelAnimationFrame', (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle))
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('No remote calls from settings fixture')))

    const host = document.getElementById('root')!
    const root = createRoot(host as unknown as HTMLElement)
    const scrolls: string[] = []
    HTMLElement.prototype.scrollIntoView = function () {
      const anchor = this.dataset.settingsAnchor
      if (anchor) scrolls.push(anchor + (this.closest('[hidden]') ? ':hidden' : ''))
    }
    const adapter = createBrowserPlatformAdapter()
    adapter.desktop = { platform: 'win32', github: {} } as NonNullable<PlatformAdapter['desktop']>
    setPlatformAdapter(adapter)
    fixtureSystemUiLocale('zh-CN')
    const config = cloneDefaultSettings()
    const noop = () => {}
    function Fixture() {
      const nav = useSettingsPanelNavigation()
      const button = (id: string, onClick: () => void) => createElement('button', { id, onClick }, id)
      return createElement('div', null,
        button('github-trigger', () => nav.openAtSettingsTarget('github-pat')),
        button('copilot-trigger', () => nav.openAtSettingsTarget('model-providers')),
        button('open-sources', () => { nav.setSettingsSection('sources'); nav.setSettingsOpen(true) }),
        button('close-settings', () => nav.setSettingsOpen(false)),
        nav.settingsOpen && createElement(SettingsOverlay, {
          section: nav.settingsSection,
          onSectionChange: nav.setSettingsSection,
          externalFocusRequest: nav.settingsFocusRequest,
          settings: config,
          credentials: {},
          storageBackend: 'electron-ipc',
          shortcutStatus: { activeAccelerator: '' },
          cluster: null,
          probe: null,
          onOpenContrast: noop, onClose: noop, onToast: noop,
          onSyncAll: noop, onSyncAdapter: noop, onSyncFeeds: noop,
          syncingAll: false, syncingAdapterId: null, syncingFeeds: false, syncStatuses: [], adapterStatuses: [],
        }))
    }
    async function click(id: string) {
      await act(() => { (host.querySelector('#' + id) as unknown as HTMLButtonElement).click() })
      await act(() => vi.dynamicImportSettled())
      await act(() => vi.advanceTimersByTimeAsync(20))
    }

    try {
      await act(() => root.render(createElement(Fixture)))
      await click('github-trigger')
      expect(scrolls).toEqual(['sources-github-pat'])
      const github = host.querySelector('[data-settings-anchor="sources-github-pat"]')
      expect(github?.hasAttribute('data-settings-focus-highlight')).toBe(true)
      expect(github?.closest('[hidden]')).toBeNull()
      await click('github-trigger')
      expect(scrolls).toEqual(['sources-github-pat', 'sources-github-pat'])
      await click('copilot-trigger')
      expect(scrolls.at(-1)).toBe('byok-providers')
      expect(host.querySelector('[data-settings-anchor="byok-providers"]')?.hasAttribute('data-settings-focus-highlight')).toBe(true)
      await click('close-settings')
      const before = [...scrolls]
      await click('open-sources')
      expect(scrolls).toEqual(before)
      expect(host.querySelector('[data-settings-focus-highlight]')).toBeNull()
    } finally {
      await act(() => root.unmount())
      resetPlatformAdapter()
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })
})
