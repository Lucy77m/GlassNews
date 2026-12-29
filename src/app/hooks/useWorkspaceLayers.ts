import { useI18n } from '@/i18n/useI18n'
import { SETTINGS_SECTION_I18N_KEYS } from '@/i18n'
import { useCallback, useEffect } from 'react'
import { showToast } from '@/lib/toast-store'
import { probeLiquidGlass } from '@/lib/liquid-glass-probe'
import { updateSettings } from '@/settings/store'
import { choosePaper, type PaperChoice } from '@/settings/desk-paper'
import { paperSpec } from '@/styles/desk-papers'
import { useWorkspaceOverlayState } from './useWorkspaceOverlayState'
import type { WorkspaceBase } from './workspace-base'

/** Settings, drawers and dialogs above the main page, and whether they cover the original page. */
export function useWorkspaceLayers({ store, overlays, nav }: Pick<WorkspaceBase, 'store' | 'overlays' | 'nav'>) {
  const { t } = useI18n()
  const { persistence } = store
  const {
    topicEditor, setSettingsRailCollapsed, settingsOpen, setSettingsOpen, settingsSection, setSettingsSection, drawer,
    setDrawer, commandPaletteOpen, quickCaptureOpen, exportOpen, helpOpen, briefingOpen, setProbe,
  } = overlays
  const { view, channelMode } = nav

  useEffect(() => {
    if (settingsOpen) {
      setSettingsRailCollapsed(false)
    }
  }, [settingsOpen, setSettingsRailCollapsed])

  useEffect(() => {
    const openAudioSettings = () => {
      setDrawer(null)
      setSettingsSection('reading')
      setSettingsOpen(true)
    }
    window.addEventListener('gn:open-audio-settings', openAudioSettings)
    return () => window.removeEventListener('gn:open-audio-settings', openAudioSettings)
  }, [setDrawer, setSettingsOpen, setSettingsSection])

  const refreshProbe = useCallback(() => {
    setProbe(probeLiquidGlass())
  }, [setProbe])

  useEffect(() => { refreshProbe() }, [refreshProbe])

  useEffect(() => {
    if (!settingsOpen || settingsSection !== 'diagnostics') return
    const fastTimer = window.setTimeout(refreshProbe, 120)
    const settleTimer = window.setTimeout(refreshProbe, 480)
    return () => {
      window.clearTimeout(fastTimer)
      window.clearTimeout(settleTimer)
    }
  }, [settingsOpen, settingsSection, refreshProbe])

  const { hasDrawer, hasBlockingModal, hasAnyOverlay, webViewSuppressed, settingsPresence,
    drawerPresence, commandPalettePresence, capturePresence, exportPresence, helpPresence, activeDrawerPayload } = useWorkspaceOverlayState({
    drawer, commandPaletteOpen, quickCaptureOpen, exportOpen, helpOpen, briefingOpen, topicEditor,
    settingsOpen, setSettingsOpen, recovery: persistence.recovery, view, channelMode,
  })

  const handleSelectPaperTheme = (nextTheme: PaperChoice) => {
    updateSettings((s) => ({
      ...s,
      appearance: { ...s.appearance, ...choosePaper(s.appearance, nextTheme) },
    }))
    const spec = paperSpec(nextTheme)
    showToast(t('common.switchedTo', { label: spec.label, inkLabel: spec.inkLabel }), 'success')
  }

  const openTranslationSettings = useCallback(() => {
    setDrawer(null)
    setSettingsSection('byok')
    setSettingsOpen(true)
  }, [setDrawer, setSettingsOpen, setSettingsSection])

  const openSourcesSettings = useCallback(() => {
    setDrawer(null)
    setSettingsSection('sources')
    setSettingsOpen(true)
  }, [setDrawer, setSettingsOpen, setSettingsSection])

  const settingsSectionLabel = t(SETTINGS_SECTION_I18N_KEYS[settingsSection])

  return {
    refreshProbe, hasDrawer, hasBlockingModal, hasAnyOverlay, webViewSuppressed, settingsPresence, drawerPresence,
    commandPalettePresence, capturePresence, exportPresence, helpPresence, activeDrawerPayload, handleSelectPaperTheme,
    openTranslationSettings, openSourcesSettings, settingsSectionLabel,
  }
}
