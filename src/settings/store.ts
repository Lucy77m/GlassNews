import { useSyncExternalStore } from 'react'
import { createSerializedSave, type SaveStatus } from '@/lib/serialized-save'
import {
  getPlatformAdapter,
  type PlatformCredentialSummary,
  type PlatformStorageBackend,
} from '@/platform'
import { applySettingsToDocument } from './apply'
import {
  cloneDefaultSettings,
  DEFAULT_SETTINGS,
  migrateSettings,
  serializeSettingsForExport,
  validateAccelerator,
  validateSettingsImportJson,
} from './defaults'
import type { SettingsSectionId, DesktopSettingsV1 as SettingsV1 } from './schema'
import { tr } from '@/i18n/runtime'

export type CredentialSummaryView = PlatformCredentialSummary

export type SettingsStoreSnapshot = {
  settings: SettingsV1
  revision: number
  hydrated: boolean
  storageBackend: PlatformStorageBackend
  credentials: Record<string, CredentialSummaryView>
  shortcutStatus: {
    activeAccelerator: string
    error?: string
  }
}

const initialAdapter = getPlatformAdapter()
const initialSettings = initialAdapter.settings.loadSyncCache() ?? cloneDefaultSettings()
applySettingsToDocument(initialSettings)
syncNativeWindowTheme(initialSettings)

let state: SettingsStoreSnapshot = {
  settings: initialSettings,
  revision: 0,
  hydrated: false,
  storageBackend: initialAdapter.storageBackend,
  credentials: {},
  shortcutStatus: {
    activeAccelerator: initialSettings.shortcuts.globalCapture,
  },
}

const listeners = new Set<() => void>()
let hydrationStarted = false
let sessionMemory = initialSettings.sessionMemory
let pendingSessionPatch: Partial<SettingsV1['sessionMemory']> = {}
let saveSnapshot: { saveStatus: SaveStatus; saveError?: string } = { saveStatus: 'idle' }
const saveListeners = new Set<() => void>()

function reportSave(saveStatus: SaveStatus, saveError?: string) {
  if (saveSnapshot.saveStatus === saveStatus && saveSnapshot.saveError === saveError) return
  saveSnapshot = { saveStatus, saveError }
  saveListeners.forEach((listener) => listener())
}

function subscribeSave(listener: () => void) {
  saveListeners.add(listener)
  return () => { saveListeners.delete(listener) }
}

const getSaveSnapshot = () => saveSnapshot

export function useSettingsSaveStatus() {
  return useSyncExternalStore(subscribeSave, getSaveSnapshot, getSaveSnapshot)
}

export function updateSessionMemory(patch: Partial<SettingsV1['sessionMemory']>): void {
  if (Object.entries(patch).every(([key, value]) => sessionMemory[key as keyof typeof sessionMemory] === value)) return
  sessionMemory = { ...sessionMemory, ...patch }
  if (!state.hydrated) {
    pendingSessionPatch = { ...pendingSessionPatch, ...patch }
    return
  }
  scheduleDiskPersist({ ...state.settings, sessionMemory })
}

function emit(): void {
  for (const listener of listeners) {
    listener()
  }
}

const settingsSaver = createSerializedSave<SettingsV1>(async (next) => {
  const adapter = getPlatformAdapter()
  await adapter.settings.save(next)
  adapter.settings.saveSyncCache(next)
}, reportSave)

export const flushSettings = () => settingsSaver.flush()
function scheduleDiskPersist(next: SettingsV1): void { settingsSaver.schedule(next) }
export function retrySettingsSave(): void { settingsSaver.retry() }

function syncNativeWindowTheme(settings: SettingsV1): void {
  const desktop = getPlatformAdapter().desktop
  if (!desktop?.syncWindowTheme) return
  try {
    void desktop.syncWindowTheme({
      paperTheme: settings.appearance.paperTheme,
      deskPaper: settings.appearance.deskPaper,
      deskLightPaper: settings.appearance.deskLightPaper,
      deskNightPaper: settings.appearance.deskNightPaper,
      followSystemDark: settings.appearance.followSystemDark === true,
      preferredLightTheme: settings.appearance.preferredLightTheme ?? 'studio-white',
    }).catch(() => {})
  } catch {
    // 忽略窗口底色同步失败，不影响界面主题
  }
}

function commitSettings(next: SettingsV1, persist = true): void {
  const clean = migrateSettings(next)
  sessionMemory = clean.sessionMemory
  applySettingsToDocument(clean)
  syncNativeWindowTheme(clean)
  state = {
    ...state,
    settings: clean,
    revision: state.revision + 1,
  }
  if (persist) {
    scheduleDiskPersist(clean)
  }
  emit()
}

export async function hydrateSettingsStore(): Promise<void> {
  if (hydrationStarted || typeof window === 'undefined') return
  hydrationStarted = true
  const adapter = getPlatformAdapter()
  const initialRevision = state.revision

  try {
    const [storedRaw, credSummary, activeShortcut] = await Promise.all([
      adapter.settings.load(),
      adapter.credentials.list(),
      adapter.desktop?.getCaptureShortcut
        ? adapter.desktop.getCaptureShortcut()
        : Promise.resolve(null),
    ])

    let nextSettings = state.settings
    let shouldPersist = false
    if (storedRaw !== null && storedRaw !== undefined) {
      if (state.revision === initialRevision) nextSettings = migrateSettings(storedRaw)
      // 老配置（catalogVersion < 2）被一次性升级后立即回写，避免每次启动重复触发迁移。
      const rawByok =
        storedRaw && typeof storedRaw === 'object' && !Array.isArray(storedRaw)
          ? (storedRaw as { byok?: { catalogVersion?: unknown } }).byok
          : undefined
      const rawCatalogVersion =
        rawByok && typeof rawByok.catalogVersion === 'number' && Number.isFinite(rawByok.catalogVersion)
          ? rawByok.catalogVersion
          : 0
      const previous = storedRaw as Partial<SettingsV1>
      if (rawCatalogVersion < nextSettings.byok.catalogVersion ||
        previous.sources?.rssCatalogVersion !== nextSettings.sources.rssCatalogVersion ||
        previous.translation?.engineMigrationVersion !== nextSettings.translation.engineMigrationVersion ||
        JSON.stringify(previous.navigation) !== JSON.stringify(nextSettings.navigation)) {
        shouldPersist = true
      }
    } else if (adapter.storageBackend === 'electron-ipc') {
      shouldPersist = true
    }

    if (state.revision === initialRevision && activeShortcut && validateAccelerator(activeShortcut).valid) {
      nextSettings = {
        ...nextSettings,
        shortcuts: { ...nextSettings.shortcuts, globalCapture: activeShortcut },
      }
    }

    if (Object.keys(pendingSessionPatch).length) {
      nextSettings = { ...nextSettings, sessionMemory: { ...nextSettings.sessionMemory, ...pendingSessionPatch } }
      pendingSessionPatch = {}
      shouldPersist = true
    }
    sessionMemory = nextSettings.sessionMemory
    applySettingsToDocument(nextSettings)
    syncNativeWindowTheme(nextSettings)
    state = {
      ...state,
      settings: nextSettings,
      revision: state.revision + 1,
      hydrated: true,
      storageBackend: adapter.storageBackend,
      credentials: credSummary ?? {},
      shortcutStatus: {
        activeAccelerator: activeShortcut ?? nextSettings.shortcuts.globalCapture,
        error: activeShortcut === ''
          ? tr('settings.theGlobalShortcutKeyCannot')
          : undefined,
      },
    }
    emit()
    if (shouldPersist) scheduleDiskPersist(nextSettings)
  } catch (error) {
    state = { ...state, hydrated: true, storageBackend: adapter.storageBackend }
    reportSave('error', error instanceof Error ? error.message : tr('settings.settingReadFailed'))
    emit()
  }
}

if (typeof window !== 'undefined') {
  void hydrateSettingsStore()
  if (typeof window.matchMedia === 'function') {
    try {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
        applySettingsToDocument(state.settings)
        syncNativeWindowTheme(state.settings)
        if (state.settings.appearance.followSystemDark) {
          state = { ...state }
          emit()
        }
      })
    } catch {
      // 环境不支持 matchMedia 监听时忽略
    }
  }
}

export function updateSettings(updater: (prev: SettingsV1) => SettingsV1): void {
  commitSettings(updater({ ...state.settings, sessionMemory }), true)
}

/** 用户亲手积累的规则在「信源与质量」栏管理，恢复阅读默认值时保留。 */
function resetReading(reading: SettingsV1['reading'], defaults: SettingsV1['reading']): SettingsV1['reading'] {
  return {
    ...defaults,
    hiddenTopicIds: reading.hiddenTopicIds,
    restoredTopicIds: reading.restoredTopicIds,
    interests: reading.interests,
    interestsPaused: reading.interestsPaused,
    categoryExclusions: reading.categoryExclusions,
    customSiteSelectors: reading.customSiteSelectors,
  }
}

/** 恢复一栏的默认值。「数据与维护」没有可整栏恢复的设置，不提供入口。 */
export function resetSection(section: Exclude<SettingsSectionId, 'diagnostics'>): void {
  const defaults = cloneDefaultSettings()
  updateSettings((prev) => {
    if (section === 'appearance') {
      const { engine, targetLang, displayMode, style, autoTranslateOnOpen, autoTranslateListTitles,
        includeInMarkdownExport, customGlossary } = defaults.translation
      return {
        ...prev,
        appearance: defaults.appearance,
        motion: defaults.motion,
        reading: resetReading(prev.reading, defaults.reading),
        translation: { ...prev.translation, engine, targetLang, displayMode, style, autoTranslateOnOpen,
          autoTranslateListTitles, includeInMarkdownExport, customGlossary },
      }
    }
    if (section === 'automation') {
      return {
        ...prev,
        shortcuts: defaults.shortcuts,
        reminders: defaults.reminders,
        export: defaults.export,
        agentApi: defaults.agentApi,
      }
    }
    if (section === 'byok') {
      return {
        ...prev,
        byok: defaults.byok,
        translation: {
          ...prev.translation,
          engine: defaults.translation.engine,
          deeplTier: defaults.translation.deeplTier,
        },
      }
    }
    return { ...prev, sources: defaults.sources }
  })
  if (section === 'automation') {
    void applyGlobalCaptureShortcut(DEFAULT_SETTINGS.shortcuts.globalCapture)
  }
}

export async function resetAllSettings(): Promise<void> {
  const defaults = cloneDefaultSettings()
  commitSettings(defaults, true)
  const desktop = getPlatformAdapter().desktop
  if (desktop?.updateCaptureShortcut) {
    const res = await desktop.updateCaptureShortcut(defaults.shortcuts.globalCapture)
    state = {
      ...state,
      shortcutStatus: {
        activeAccelerator: res.activeAccelerator,
        error: res.error,
      },
    }
    emit()
  } else {
    state = {
      ...state,
      shortcutStatus: { activeAccelerator: defaults.shortcuts.globalCapture },
    }
    emit()
  }
}

export async function setProviderCredential(
  providerId: string,
  apiKey: string,
): Promise<{ ok: boolean; error?: string }> {
  const res = await getPlatformAdapter().credentials.save(providerId, apiKey)
  if (!res.ok) {
    return { ok: false, error: res.error }
  }
  state = {
    ...state,
    credentials: {
      ...state.credentials,
      [providerId]: res.summary,
    },
  }
  emit()
  return { ok: true }
}

export async function removeProviderCredential(providerId: string): Promise<void> {
  await getPlatformAdapter().credentials.remove(providerId)
  const nextCreds = { ...state.credentials }
  delete nextCreds[providerId]
  state = { ...state, credentials: nextCreds }
  emit()
}

export async function clearAllCredentials(): Promise<void> {
  await getPlatformAdapter().credentials.clearAll()
  state = { ...state, credentials: {} }
  emit()
}

export async function applyGlobalCaptureShortcut(
  accelerator: string,
): Promise<{ ok: boolean; activeAccelerator: string; error?: string }> {
  const check = validateAccelerator(accelerator)
  if (!check.valid) {
    const errMsg = check.reason ?? tr('settings.invalidShortcutKeyFormat')
    state = {
      ...state,
      shortcutStatus: { ...state.shortcutStatus, error: errMsg },
    }
    emit()
    return { ok: false, activeAccelerator: state.shortcutStatus.activeAccelerator, error: errMsg }
  }

  const desktop = getPlatformAdapter().desktop
  if (desktop?.updateCaptureShortcut) {
    const res = await desktop.updateCaptureShortcut(accelerator)
    if (!res.ok) {
      state = {
        ...state,
        shortcutStatus: { activeAccelerator: res.activeAccelerator, error: res.error },
      }
      emit()
      return res
    }
    state = {
      ...state,
      shortcutStatus: { activeAccelerator: res.activeAccelerator },
    }
    updateSettings((prev) => ({
      ...prev,
      shortcuts: { ...prev.shortcuts, globalCapture: res.activeAccelerator },
    }))
    return res
  }

  state = {
    ...state,
    shortcutStatus: { activeAccelerator: accelerator },
  }
  updateSettings((prev) => ({
    ...prev,
    shortcuts: { ...prev.shortcuts, globalCapture: accelerator },
  }))
  return { ok: true, activeAccelerator: accelerator }
}

export function exportSettingsJson(): string {
  return serializeSettingsForExport({ ...state.settings, sessionMemory })
}

export function importSettingsJson(
  rawText: string,
): { ok: true } | { ok: false; error: string } {
  const result = validateSettingsImportJson(rawText)
  if (!result.ok) {
    return result
  }
  commitSettings(result.settings, true)
  return { ok: true }
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getSettingsSnapshot(): SettingsStoreSnapshot {
  return state
}

export function useDesktopSettings(): SettingsStoreSnapshot {
  return useSyncExternalStore(subscribeSettings, getSettingsSnapshot, getSettingsSnapshot)
}

export function useSettings() {
  const snapshot = useDesktopSettings()
  const { settings } = snapshot
  const liveWireSort: 'heat' | 'gap' = settings.reading.liveWireSort === 'gap' ? 'gap' : 'heat'
  return { ...snapshot, settings: { ...settings, reading: { ...settings.reading, liveWireSort } } }
}
