import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DesktopSettingsV1 } from '@/settings/schema'
import type { PlatformAdapter } from '@/platform'

const ALT = 'CommandOrControl+Shift+Y'
let saved: DesktopSettingsV1

async function boot(registered: string | null) {
  vi.resetModules()
  const platform = await import('@/platform')
  const adapter = platform.createBrowserPlatformAdapter()
  platform.setPlatformAdapter({
    ...adapter, runtime: 'electron', storageBackend: 'electron-ipc',
    settings: {
      ...adapter.settings, load: async () => structuredClone(saved), loadSyncCache: () => structuredClone(saved),
      save: async (value: DesktopSettingsV1) => { saved = structuredClone(value) }, saveSyncCache: () => {},
    },
    desktop: { platform: 'win32', getCaptureShortcut: async () => registered },
  } as unknown as PlatformAdapter)
  const store = await import('@/settings/store')
  await vi.waitFor(() => expect(store.getSettingsSnapshot().hydrated).toBe(true))
  return store
}

beforeEach(async () => {
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout, setInterval, clearInterval }))
  const { cloneDefaultSettings } = await import('@/settings/constants')
  saved = cloneDefaultSettings()
  saved.shortcuts.keymap = { openCopilot: ALT }
})
afterEach(() => { vi.unstubAllGlobals() })

describe('R31 W1 custom shortcuts survive loading, saving and restarting', () => {
  it('keeps the keymap while adopting the capture shortcut that Windows actually registered', async () => {
    const store = await boot('CommandOrControl+Shift+G')
    expect(store.getSettingsSnapshot().settings.shortcuts).toEqual({
      globalCapture: 'CommandOrControl+Shift+G', keymap: { openCopilot: ALT },
    })
    // Switching pages only touches session memory, yet it writes the complete settings file.
    store.updateSessionMemory({ lastView: 'channels' })
    store.updateSettings((previous) => ({ ...previous }))
    await store.flushSettings()
    expect(saved.shortcuts.keymap).toEqual({ openCopilot: ALT })

    const restarted = await boot('CommandOrControl+Shift+G')
    expect(restarted.getSettingsSnapshot().settings.shortcuts.keymap).toEqual({ openCopilot: ALT })
  })
})

describe('R31 W1 page reset only claims what it resets', () => {
  it('names the motion settings on the diagnostics page and leaves the others alone', async () => {
    const store = await boot(null)
    const { cloneDefaultSettings } = await import('@/settings/constants')
    const { resetScope } = await import('@/settings/reset-scope')
    const defaults = cloneDefaultSettings()
    store.updateSettings((previous) => ({
      ...previous,
      motion: { ...previous.motion, mode: 'off' },
      updates: { ...previous.updates, autoCheckOnStartup: !defaults.updates?.autoCheckOnStartup },
    } as DesktopSettingsV1))
    const before = store.getSettingsSnapshot().settings
    store.resetSection('diagnostics')
    const after = store.getSettingsSnapshot().settings
    expect(after.motion).toEqual(defaults.motion)
    expect(after.updates).toEqual(before.updates)
    expect(resetScope('diagnostics')).toEqual({ label: 'r31.settings.motionOnly', kept: 'r31.settings.diagnosticsKept' })
    expect(resetScope('appearance')).toEqual({})
  })

  it('says that the briefing schedule and vault are kept when the reading page is restored', async () => {
    const store = await boot(null)
    const { resetScope } = await import('@/settings/reset-scope')
    store.updateSettings((previous) => ({
      ...previous,
      briefing: { ...previous.briefing, enabled: !previous.briefing.enabled },
      vault: { ...previous.vault, articlesDir: 'my-articles' },
    }))
    const before = store.getSettingsSnapshot().settings
    store.resetSection('reading')
    const after = store.getSettingsSnapshot().settings
    expect(after.briefing).toEqual(before.briefing)
    expect(after.vault).toEqual(before.vault)
    expect(resetScope('reading')).toEqual({ kept: 'r31.settings.readingKept' })
  })
})
