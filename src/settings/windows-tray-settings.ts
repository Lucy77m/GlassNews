import { choosePaper, resolveDeskPaper } from './desk-paper'
import { DEFAULT_SETTINGS } from './constants'
import type { DesktopSettingsV1 } from './schema'

export function setWindowsTrayAutoSyncPaused(settings: DesktopSettingsV1, paused: boolean): DesktopSettingsV1 {
  const current = settings.sources.refreshIntervalMin
  if ((current === 0) === paused) return settings
  const restoreInterval = settings.desktop.trayResumeIntervalMin ?? (DEFAULT_SETTINGS.sources.refreshIntervalMin || 30)
  return {
    ...settings,
    sources: { ...settings.sources, refreshIntervalMin: paused ? 0 : restoreInterval },
    desktop: paused && current !== 0 ? { ...settings.desktop, trayResumeIntervalMin: current } : settings.desktop,
  }
}

export function toggleWindowsTrayPaper(
  settings: DesktopSettingsV1, effectivePaper: DesktopSettingsV1['appearance']['paperTheme'],
): DesktopSettingsV1 {
  const appearance = settings.appearance
  const current = effectivePaper === 'charcoal-ink' ? appearance
    : { ...appearance, ...choosePaper(appearance, resolveDeskPaper(appearance, false) ?? effectivePaper) }
  const auto = { ...appearance, followSystemDark: true }
  const light = resolveDeskPaper(auto, false) ?? appearance.preferredLightTheme ?? 'studio-white'
  const night = resolveDeskPaper(auto, true) ?? 'charcoal-ink'
  const choice = effectivePaper === 'charcoal-ink' ? light : night
  return { ...settings, appearance: { ...appearance, ...choosePaper(current, choice) } }
}
