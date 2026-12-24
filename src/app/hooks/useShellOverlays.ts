import type { CustomTopicRule } from '@/settings/schema'
import { useCallback, useEffect, useState } from 'react'
import { showToast } from '@/lib/toast-store'
import { useAlertsState } from '@/lib/use-alerts'
import { getPlatformAdapter } from '@/platform'
import type { SwarmCohortSnapshot } from '@/contracts/glassnews'
import { type LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import { useSettingsPanelNavigation, type SettingsShortcutTarget } from './useSettingsPanelNavigation'
import { useDesktopSettings } from '@/settings/store'

type DrawerState =
  | { kind: 'contrast'; clusterId: string }
  | { kind: 'changelog'; clusterId: string }
  | {
      kind: 'interview'
      clusterId: string
      cohort: SwarmCohortSnapshot['cohorts'][number]
      stepHour: number
      activeVariables: string[]
      /** R10：访谈落盘与引用校验都绑定到具体推演运行。 */
      runId?: string
    }
  | null

type DesktopSettings = ReturnType<typeof useDesktopSettings>['settings']

export function useShellOverlays({ isCaptureWindow }: {
  isCaptureWindow: boolean
}) {
  const [utilityMenuOpen, setUtilityMenuOpen] = useState(false)
  const [topicEditor, setTopicEditor] = useState<{ scope: CustomTopicRule['scope']; rule?: CustomTopicRule } | null>(null)
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false)
  const [settingsRailCollapsed, setSettingsRailCollapsed] = useState(false)
  const { openAtSettingsTarget, ...settingsNavigation } = useSettingsPanelNavigation()
  const [drawer, setDrawer] = useState<DrawerState>(null)
  const openSettingsTarget = useCallback((target: SettingsShortcutTarget) => {
    setDrawer(null)
    openAtSettingsTarget(target)
  }, [openAtSettingsTarget])
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(isCaptureWindow)
  const [exportOpen, setExportOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [briefingOpen, setBriefingOpen] = useState(false)
  const { alerts, dismissAlert, clearAlerts } = useAlertsState(showToast)
  useEffect(() => {
    const desktop = getPlatformAdapter().desktop
    if (!desktop?.onDownloadBlocked) return
    return desktop.onDownloadBlocked((payload) => {
      const message = [payload?.title, payload?.body].filter(Boolean).join(' · ')
      if (message) showToast(message, 'warning')
    })
  }, [])
  const [probe, setProbe] = useState<LiquidGlassProbe | null>(null)
  return {
    utilityMenuOpen, setUtilityMenuOpen, topicEditor, setTopicEditor, categoryMenuOpen, setCategoryMenuOpen, settingsRailCollapsed,
    setSettingsRailCollapsed, ...settingsNavigation, openSettingsTarget, drawer, setDrawer,
    commandPaletteOpen, setCommandPaletteOpen, quickCaptureOpen, setQuickCaptureOpen, exportOpen, setExportOpen, helpOpen,
    setHelpOpen, briefingOpen, setBriefingOpen, alerts, dismissAlert, clearAlerts, probe,
    setProbe,
  }
}
