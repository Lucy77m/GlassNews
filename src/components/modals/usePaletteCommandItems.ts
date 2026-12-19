import { useMemo } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { type CommandItem, type PaletteCommandItemOptions } from './palette-types'

import { paletteSearch } from './paletteSearch'
import { paletteNavigation } from './paletteNavigation'
import { paletteWorkspace } from './paletteWorkspace'
import { paletteActions } from './paletteActions'


export function usePaletteCommandItems(options: PaletteCommandItemOptions): CommandItem[] {
  const {
    query,
    searchResult,
    clusters,
    activeClusterId,
    view,
    paperTheme,
    focusMode,
    rightRailCollapsed,
    canOpenContrast,
    networkMode,
    onSelectReading,
    onSelectDebate,
    onSelectCluster,
    onSelectSource,
    onSelectView,
    onSelectPaperTheme,
    onSyncAll,
    onToggleNetworkMode,
    onToggleFocusMode,
    onToggleRightRail,
    onOpenContrast,
    onOpenBriefing,
    onOpenCapture,
    onOpenExport,
    onOpenSettings,
    onOpenSettingsSection,
    onSelectDossier,
    onSelectLocalDoc,
    onOpenHelp,
    onClose,
    setHighlightedId,
    setPreview,
  } = options
  const { t } = useI18n()
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const modKey = isMac ? '⌘' : 'Ctrl'

  const allItems = useMemo<CommandItem[]>(() => {
    const inputs = {
      query,
      searchResult,
      clusters,
      activeClusterId,
      view,
      paperTheme,
      focusMode,
      rightRailCollapsed,
      canOpenContrast,
      networkMode,
      onSelectReading,
      onSelectDebate,
      onSelectCluster,
      onSelectSource,
      onSelectView,
      onSelectPaperTheme,
      onSyncAll,
      onToggleNetworkMode,
      onToggleFocusMode,
      onToggleRightRail,
      onOpenContrast,
      onOpenBriefing,
      onOpenCapture,
      onOpenExport,
      onOpenSettings,
      onOpenSettingsSection,
      onSelectDossier,
      onSelectLocalDoc,
      onOpenHelp,
      onClose,
      setHighlightedId,
      setPreview,
    }
    const search = paletteSearch(inputs, t)
    const navigation = paletteNavigation(inputs, t)
    const workspace = paletteWorkspace(inputs, t)
    return [...search, ...navigation, ...paletteActions(inputs, t, isMac, modKey, workspace)]
  }, [
    activeClusterId,
    canOpenContrast,
    clusters,
    focusMode,
    isMac,
    modKey,
    networkMode,
    onClose,
    onOpenBriefing,
    onOpenCapture,
    onOpenContrast,
    onOpenExport,
    onOpenHelp,
    onOpenSettings,
    onOpenSettingsSection,
    onSelectCluster,
    onSelectDebate,
    onSelectDossier,
    onSelectLocalDoc,
    onSelectReading,
    onSelectPaperTheme,
    onSelectSource,
    onSelectView,
    onSyncAll,
    onToggleFocusMode,
    onToggleNetworkMode,
    onToggleRightRail,
    paperTheme,
    query,
    rightRailCollapsed,
    searchResult,
    setHighlightedId,
    setPreview,
    t,
    view,
  ])

  return allItems
}

export type { CommandGroupId } from './palette-types'
export type { CommandItem } from './palette-types'
export type { PaletteCommandItemOptions } from './palette-types'
