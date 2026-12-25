import { welcomeProgress } from '@/lib/welcome-progress'
import { useI18n } from '@/i18n/useI18n'
import { customCategoryKey } from '@/lib/category-preferences'
import type { CustomTopicRule } from '@/settings/schema'
import { useCallback, useEffect } from 'react'
import { requestConfirm } from '@/lib/confirm-store'
import { filterCurationCategory } from '@/core/personal-curation-pure'
import { filterClustersByCategory, type ActiveCategoryKey, isCustomCategoryKey } from '@/lib/workspace-filters'
import { isWindowsShellCommand } from '@/core/windows-shell-pure'
import { getPlatformAdapter } from '@/platform'
import { resolveEffectivePaperTheme } from '@/settings/apply'
import { setWindowsTrayAutoSyncPaused, toggleWindowsTrayPaper } from '@/settings/windows-tray-settings'
import { updateSessionMemory, updateSettings } from '@/settings/store'
import type { useWorkspaceData } from './useWorkspaceData'
import type { WorkspaceBase } from './workspace-base'

/** Where the reader goes: window menu commands, categories, custom topics and the side column. */
export function useWorkspaceNavigation({ isCaptureWindow, desktop, overlays, nav, data }: Pick<WorkspaceBase, 'isCaptureWindow' | 'desktop' | 'overlays' | 'nav'> & { data: ReturnType<typeof useWorkspaceData> }) {
  const { t } = useI18n()
  const { hydrated } = desktop
  const {
    topicEditor, setTopicEditor, settingsRailCollapsed, setSettingsRailCollapsed, settingsOpen, setSettingsOpen,
    setSettingsSection, setDrawer, setCommandPaletteOpen, setQuickCaptureOpen, setExportOpen, setHelpOpen,
    setBriefingOpen,
  } = overlays
  const {
    userInteractedRef, setDomainFilter, customTopics, activeCustomTopic, domainFilter, rightRailCollapsed,
    setSelectedClusterId, toggleWorkspaceRightRail, toggleSidebar,
  } = nav
  const { categoryExclusions, keywordFiltered, customTopicMatches, includeBroadAi } = data

  useEffect(() => {
    const desktop = getPlatformAdapter().desktop
    if (!desktop?.onMenuCommand) return
    return desktop.onMenuCommand((command) => {
      if (isWindowsShellCommand(command)) {
        if (isCaptureWindow || !hydrated) return false
        if (command === 'windows-shell:briefing') {
          if (topicEditor) return true
          setDrawer(null)
          setCommandPaletteOpen(false)
          setQuickCaptureOpen(false)
          setExportOpen(false)
          setHelpOpen(false)
          setSettingsOpen(false)
          setBriefingOpen(true)
        } else if (command === 'windows-shell:paper') {
          updateSettings(prev => toggleWindowsTrayPaper(prev, resolveEffectivePaperTheme(prev)))
        } else {
          updateSettings(prev => setWindowsTrayAutoSyncPaused(prev, command === 'windows-shell:pause-sync'))
        }
        return true
      }
      if (command === 'open-settings') {
        setDrawer(null)
        setSettingsOpen(true)
      } else if (command === 'open-search') {
        setCommandPaletteOpen(true)
      } else if (command === 'toggle-sidebar') {
        toggleSidebar()
      }
    })
  }, [hydrated, isCaptureWindow, setBriefingOpen, setCommandPaletteOpen, setDrawer, setExportOpen,
    setHelpOpen, setQuickCaptureOpen, setSettingsOpen, toggleSidebar, topicEditor])
  useEffect(() => {
    const adapter = getPlatformAdapter()
    if (isCaptureWindow || !adapter.desktop?.onOpenUpdateCheck) return
    return adapter.desktop.onOpenUpdateCheck(() => {
      setDrawer(null)
      setSettingsSection('diagnostics')
      setSettingsOpen(true)
    })
  }, [isCaptureWindow, setDrawer, setSettingsOpen, setSettingsSection])

  const handleDomainSelect = useCallback((category: ActiveCategoryKey) => {
    if (category !== domainFilter) welcomeProgress.navigate()
    userInteractedRef.current = true
    setDomainFilter(category)
    setSettingsOpen(false)
    if (category !== 'all') {
      const matching = isCustomCategoryKey(category) ? customTopicMatches.get(category) ?? []
        : filterClustersByCategory(keywordFiltered.visible, category, { includeBroad: includeBroadAi })
      const subset = filterCurationCategory(matching, category, categoryExclusions)
      if (subset.length > 0) {
        setSelectedClusterId((current) => subset.some((c) => c.id === current) ? current : subset[0]!.id)
      }
    }
    updateSessionMemory(isCustomCategoryKey(category)
      ? { lastCustomTopicId: category.slice('custom:'.length), lastDomain: 'all' }
      : { lastCustomTopicId: undefined, lastDomain: category })
  }, [domainFilter, customTopicMatches, keywordFiltered.visible, setDomainFilter, setSelectedClusterId, setSettingsOpen, userInteractedRef, includeBroadAi, categoryExclusions])

  const openTopicEditor = useCallback((scope: CustomTopicRule['scope'], rule?: CustomTopicRule) => {
    setTopicEditor({ scope, rule })
  }, [setTopicEditor])
  const closeTopicEditor = useCallback(() => setTopicEditor(null), [setTopicEditor])
  const createTopicFromSidebar = useCallback(() => {
    openTopicEditor(activeCustomTopic?.scope ?? (isCustomCategoryKey(domainFilter) ? 'all' : domainFilter))
  }, [activeCustomTopic?.scope, domainFilter, openTopicEditor])
  const saveCustomTopic = (rule: CustomTopicRule) => {
    updateSettings((current) => {
      const topics = current.navigation.customTopics
      const customTopics = topics.some((item) => item.id === rule.id)
        ? topics.map((item) => item.id === rule.id ? rule : item)
        : [...topics, rule]
      return { ...current, navigation: { ...current.navigation, customTopics } }
    })
    closeTopicEditor()
  }
  const getTopicActions = (id: string) => {
    const rule = customTopics.find((item) => customCategoryKey(item.id) === id)
    if (!rule) return []
    return [
      { label: t('common.editorialTopic'), run: () => openTopicEditor(rule.scope, rule) },
      { label: rule.promotedToSidebar ? t('common.moveOutSidebar') : t('common.showInSidebar'),
        run: () => updateSettings((current) => ({ ...current, navigation: { ...current.navigation,
          customTopics: current.navigation.customTopics.map((item) => item.id === rule.id
            ? { ...item, promotedToSidebar: !item.promotedToSidebar } : item) } })) },
      { label: t('common.deleteTopic'),
        run: async () => {
          if (!await requestConfirm({ title: t('r31.confirm.deleteTopicTitle', { label: rule.label }),
            body: t('r31.confirm.deleteTopicBody'), confirmLabel: t('common.deleteTopic'), danger: true })) return
          updateSettings((current) => ({ ...current, navigation: { ...current.navigation,
            customTopics: current.navigation.customTopics.filter((item) => item.id !== rule.id) } }))
        } },
    ]
  }

  const effectiveRightRailCollapsed = settingsOpen ? settingsRailCollapsed : rightRailCollapsed
  const handleToggleRightRail = () => {
    if (settingsOpen) {
      setSettingsRailCollapsed((c) => !c)
    } else {
      toggleWorkspaceRightRail()
    }
  }

  return {
    handleDomainSelect, openTopicEditor, closeTopicEditor, createTopicFromSidebar, saveCustomTopic, getTopicActions,
    effectiveRightRailCollapsed, handleToggleRightRail,
  }
}
