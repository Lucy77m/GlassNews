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
  const preferredLightTheme = effectivePaper === 'charcoal-ink' ? appearance.preferredLightTheme ?? 'studio-white' : effectivePaper
  return {
    ...settings,
    appearance: {
      ...appearance,
      followSystemDark: false,
      preferredLightTheme,
      paperTheme: effectivePaper === 'charcoal-ink' ? preferredLightTheme : 'charcoal-ink',
    },
  }
}
