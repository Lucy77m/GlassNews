import { getSettingsSnapshot } from '@/settings/store'
import { toggleCalmReading } from './paletteWorkspace'
import { ArrowLeftRight, Download, Globe, HelpCircle, Maximize2, Minimize2, Newspaper, PanelRight, Plus, RefreshCw, Settings } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { type CommandItem, type PaletteCommandItemOptions } from './palette-types'

export function paletteActions(options: PaletteCommandItemOptions, t: ReturnType<typeof useI18n>['t'], isMac: boolean, modKey: string, r23ActionItems: CommandItem[]): CommandItem[] {
  const {
    clusters,
    focusMode,
    rightRailCollapsed,
    canOpenContrast,
    networkMode,
    onSyncAll,
    onToggleNetworkMode,
    onToggleFocusMode,
    onToggleRightRail,
    onOpenContrast,
    onOpenBriefing,
    onOpenCapture,
    onOpenExport,
    onOpenSettings,
    onOpenHelp,
    onClose,
  } = options
    /* i18n-exempt-start: local full-text search synonym keywords stay Chinese */
  const actionItems: CommandItem[] = [
    ...(onSyncAll
      ? [
          {
            id: 'action-sync-all',
            group: 'actions' as const,
            label: t('modals.refreshRealTimeHotspotsImmediately'),
            subtitle:
              networkMode === 'global'
                ? t('modals.concurrentlySynchronizeDomesticSourcesOverse')
                : t('modals.concurrentSynchronizationOfEnabledDomestic'),
            keywords: 'sync refresh 刷新 同步 热点',
            icon: RefreshCw,
            run: () => {
              onClose()
              onSyncAll()
            },
          },
        ]
      : []),
    ...(onToggleNetworkMode
      ? [
          {
            id: 'action-toggle-network-mode',
            group: 'actions' as const,
            label:
              networkMode === 'global'
                ? t('modals.switchToPureDomesticDirect')
                : t('modals.switchToGlobalAllSource'),
            subtitle:
              networkMode === 'global'
                ? t('modals.switchBackToDisplayingOnly')
                : t('modals.overlayHackerNewsGithubTrending'),
            keywords: 'network global cn direct 全球 国内 网络模式 切换',
            icon: Globe,
            run: () => {
              onClose()
              onToggleNetworkMode()
            },
          },
        ]
      : []),
    {
      id: 'action-calm',
      group: 'actions',
      label: t(getSettingsSnapshot().settings.reading.calmMode ? 'r33.calmOff' : 'r33.calmOn'),
      subtitle: t('r33.calmHelp'),
      keywords: 'calm reading 冷静阅读 静かな読書 차분한 읽기',
      icon: Newspaper,
      run: () => { toggleCalmReading(); onClose() },
    },
    {
      id: 'action-focus',
      group: 'actions',
      label: focusMode ? t('shell.exitFocusAria') : t('modals.enterFocusedReadingMode'),
      subtitle: focusMode ? t('modals.restoreLeftAndRightSidebar') : t('modals.closeTheDoubleSidebarsAnd'),
      keywords: 'focus 专注 阅读 全屏 收起 边栏',
      shortcut: isMac ? '⌘⇧F' : 'Ctrl+Shift+F',
      active: focusMode,
      icon: focusMode ? Minimize2 : Maximize2,
      run: () => {
        onToggleFocusMode()
        onClose()
      },
    },
    {
      id: 'action-right-rail',
      group: 'actions',
      label: rightRailCollapsed ? t('modals.expandTheListBarOn') : t('modals.collapseTheRightListBar'),
      subtitle: t('modals.switchTheRightListAnd'),
      keywords: 'rail 右侧栏 折叠 展开',
      shortcut: isMac ? '⌘⇧\\' : 'Ctrl+Shift+\\',
      icon: PanelRight,
      run: () => {
        onToggleRightRail()
        onClose()
      },
    },
    ...(canOpenContrast
      ? [
          {
            id: 'action-contrast',
            group: 'actions' as const,
            label: t('modals.openChineseAndEnglishBilingual'),
            subtitle: t('modals.readRepresentativeViewsAndSources'),
            keywords: 'contrast 双语对照 中英 对比',
            icon: ArrowLeftRight,
            run: () => {
              onClose()
              onOpenContrast()
            },
          },
        ]
      : []),
    ...(onOpenBriefing
      ? [
          {
            id: 'action-briefing',
            group: 'actions' as const,
            label: t('modals.openTodaySQuickGlance'),
            subtitle: t('modals.viewLocallyAggregatedTodayS'),
            keywords: 'briefing 今日速览 晨报 日报 简报',
            icon: Newspaper,
            run: () => {
              onClose()
              onOpenBriefing()
            },
          },
        ]
      : []),
    {
      id: 'action-capture',
      group: 'actions',
      label: t('modals.importNewMaterialLink'),
      subtitle: t('modals.importArticleLinksOrText'),
      keywords: 'capture 导入 素材 添加 新建',
      icon: Plus,
      run: () => {
        onClose()
        onOpenCapture()
      },
    },
    ...(clusters.length > 0
      ? [
          {
            id: 'action-export',
            group: 'actions' as const,
            label: t('modals.exportReportsAndPosters'),
            subtitle: t('modals.exportMarkdownDocumentsOrGenerate'),
            keywords: 'export 导出 报告 海报 markdown',
            icon: Download,
            run: () => {
              onClose()
              onOpenExport()
            },
          },
        ]
      : []),
    ...r23ActionItems,
    {
      id: 'action-settings',
      group: 'actions',
      label: t('modals.openWorkbenchSettings'),
      subtitle: t('modals.manageDomesticInformationSourcesFilter'),
      keywords: 'settings 设置 信源 过滤 偏好 字体 密钥',
      shortcut: `${modKey}+,`,
      icon: Settings,
      run: () => {
        onClose()
        onOpenSettings()
      },
    },
    {
      id: 'action-help',
      group: 'actions',
      label: t('modals.instructionsForUseAndTerminology'),
      subtitle: t('modals.viewZeroKeyHotspotAcquisition'),
      keywords: 'help 帮助 术语 说明',
      icon: HelpCircle,
      run: () => {
        onClose()
        onOpenHelp()
      },
    },
  ]

    /* i18n-exempt-end */
  return actionItems
}
