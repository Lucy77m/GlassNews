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
  it('restores reading, translation and motion with the look, and keeps the rules readers built up', async () => {
    const store = await boot(null)
    const { cloneDefaultSettings } = await import('@/settings/constants')
    const { resetScope } = await import('@/settings/reset-scope')
    const defaults = cloneDefaultSettings()
    store.updateSettings((previous) => ({
      ...previous,
      motion: { ...previous.motion, mode: 'off' },
      reading: { ...previous.reading, calmMode: true, hiddenTopicIds: ['kept-topic'], categoryExclusions: { ai: ['kept'] } },
      updates: { ...previous.updates, autoCheckOnStartup: !defaults.updates?.autoCheckOnStartup },
      export: { ...previous.export, defaultFormat: 'markdown' },
    } as DesktopSettingsV1))
    const before = store.getSettingsSnapshot().settings
    store.resetSection('appearance')
    const after = store.getSettingsSnapshot().settings
    expect(after.motion).toEqual(defaults.motion)
    expect(after.reading.calmMode).toBe(false)
    expect(after.reading.hiddenTopicIds).toEqual(['kept-topic'])
    expect(after.reading.categoryExclusions).toEqual({ ai: ['kept'] })
    expect(after.updates).toEqual(before.updates)
    expect(after.export).toEqual(before.export)
    expect(resetScope('appearance')).toEqual({ kept: 'r41.settings.appearanceKept' })
    expect(resetScope('diagnostics')).toBeNull()
  })

  it('says that rules, push channels, the briefing schedule and vault are kept on the productivity page', async () => {
    const store = await boot(null)
    const { resetScope } = await import('@/settings/reset-scope')
    store.updateSettings((previous) => ({
      ...previous,
      briefing: { ...previous.briefing, enabled: !previous.briefing.enabled },
      vault: { ...previous.vault, articlesDir: 'my-articles' },
      automation: { rules: [{ id: 'kept-rule' }], webhooks: [] },
      shortcuts: { ...previous.shortcuts, keymap: { openCopilot: ALT } },
    } as unknown as DesktopSettingsV1))
    const before = store.getSettingsSnapshot().settings
    store.resetSection('automation')
    const after = store.getSettingsSnapshot().settings
    expect(after.briefing).toEqual(before.briefing)
    expect(after.vault).toEqual(before.vault)
    expect(after.automation).toEqual(before.automation)
    expect(after.shortcuts.keymap?.openCopilot).not.toBe(ALT)
    expect(resetScope('automation')).toEqual({ kept: 'r41.settings.automationKept' })
  })
})
