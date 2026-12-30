import { GlassCapsule } from '@/components/common/GlassCapsule'
import { memo, type ReactNode } from 'react'
import { ArrowLeft, ArrowLeftRight, ListCollapse, ListTree, Minimize2, PanelRight, Plus, RefreshCw, X } from 'lucide-react'
import {
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from '@/components/liquid-glass'
import { MenuItem, MoreActions } from '@/components/common/MoreActions'
import type { TopicCluster } from '@/contracts/glassnews'
import { useI18n } from '@/i18n/useI18n'
import { tr } from '@/i18n/runtime'
import { VIEW_I18N_KEYS } from '@/i18n'
import { cn } from '@/lib/utils'
import { CATEGORY_LABELS, isCustomCategoryKey, type ActiveCategoryKey, type ViewId } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'

type TopUtilityBarProps = {
  view: ViewId
  cluster: TopicCluster | null
  domainFilter: ActiveCategoryKey
  activeCategoryLabel?: string
  onResetDomain: () => void
  rightRailCollapsed: boolean
  onToggleRightRail: () => void
  focusMode?: boolean
  onExitFocusMode?: () => void
  settingsOpen?: boolean
  settingsSectionLabel?: string
  /** 设置页只有「外观与阅读」栏带右侧预览，其他栏不给收起按钮。 */
  settingsPreview?: boolean
  contrastOpen?: boolean
  onCloseSettings?: () => void
  onOpenContrast: () => void
  onOpenCapture: () => void
  onOpenExport: () => void
  onSyncAll?: () => void
  syncing?: boolean
  lastSyncedAt?: string | null
  contextLabel?: ReactNode
  /** 报摊总览态没有独立列表栏，隐藏折叠键避免误操作。 */
  hideRailToggle?: boolean
}

export const TopUtilityBar = memo(function TopUtilityBar({
  view,
  cluster,
  domainFilter,
  activeCategoryLabel,
  onResetDomain,
  rightRailCollapsed,
  onToggleRightRail,
  focusMode = false,
  onExitFocusMode,
  settingsOpen = false,
  settingsSectionLabel = tr('r41.settings.appearance'),
  settingsPreview = true,
  contrastOpen = false,
  onCloseSettings,
  onOpenContrast,
  onOpenCapture,
  onOpenExport,
  onSyncAll,
  syncing = false,
  lastSyncedAt = null,
  contextLabel,
  hideRailToggle = false,
}: TopUtilityBarProps) {
  const i18n = useI18n()
  const { t } = i18n
  const {
    categoryLabel, comparable, refreshable, hasWinControls, isMac, leftRail, showRailToggle, syncHint,
    toggleActionLabel, toggleShortcutHint,
  } = resolveUtilityPresentation({
    activeCategoryLabel, cluster, domainFilter, hideRailToggle, lastSyncedAt, rightRailCollapsed, settingsOpen, view,
  }, i18n)
  const railToggleControl = <UtilityRailControl leftRail={leftRail} rightRailCollapsed={rightRailCollapsed}
    onToggleRightRail={onToggleRightRail} t={t}
    toggleActionLabel={toggleActionLabel} toggleShortcutHint={toggleShortcutHint} />

  return (
    <header
      className="app-drag-region relative z-20 flex h-[var(--gn-titlebar-h)] shrink-0 items-center justify-between gap-4 pl-5 select-none"
      style={{
        paddingRight: hasWinControls
          ? 'max(20px, calc(var(--gn-win-controls-safe) - max(0px, (100vw - var(--gn-shell-max-w)) / 2)))'
          : '20px',
      }}
    >
      <UtilityStatus view={view} domainFilter={domainFilter} onResetDomain={onResetDomain} contextLabel={contextLabel}
        onExitFocusMode={onExitFocusMode} t={t} categoryLabel={categoryLabel} settingsOpen={settingsOpen}
        settingsSectionLabel={settingsSectionLabel} focusMode={focusMode} isMac={isMac}
        railControl={leftRail ? railToggleControl : null} />

      <UtilityActions cluster={cluster} onCloseSettings={onCloseSettings} onToggleRightRail={onToggleRightRail}
        onSyncAll={onSyncAll} onOpenContrast={onOpenContrast}
        onOpenCapture={onOpenCapture} onOpenExport={onOpenExport}
        t={t} settingsOpen={settingsOpen} settingsPreview={settingsPreview} rightRailCollapsed={rightRailCollapsed} toggleActionLabel={toggleActionLabel}
        toggleShortcutHint={toggleShortcutHint} syncing={syncing} syncHint={syncHint} comparable={comparable} refreshable={refreshable && Boolean(onSyncAll)}
        contrastOpen={contrastOpen} railControl={!leftRail && showRailToggle ? railToggleControl : null} />
    </header>
  )
})

function resolveUtilityPresentation({
  activeCategoryLabel, cluster, domainFilter, hideRailToggle, lastSyncedAt, rightRailCollapsed, settingsOpen, view,
}: Pick<TopUtilityBarProps, 'activeCategoryLabel' | 'cluster' | 'domainFilter' | 'lastSyncedAt' | 'rightRailCollapsed' | 'view'> & {
  settingsOpen: boolean
  hideRailToggle: boolean
}, { t, formatRelativeTime }: ReturnType<typeof useI18n>) {
  const adapter = getPlatformAdapter()
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const hasWinControls = Boolean(
    adapter.capabilities.hasWindowControls &&
      adapter.desktop &&
      adapter.desktop.platform !== 'darwin',
  )
  const categoryLabel = activeCategoryLabel ?? (isCustomCategoryKey(domainFilter) ? '' : CATEGORY_LABELS[domainFilter])
  const showRailToggle = !settingsOpen && !hideRailToggle
  const leftRail = showRailToggle && view !== 'ai_desk'
  const railLabel = settingsOpen ? t('shell.settingsPreviewRail') : leftRail ? t('shell.leftRail') : t('shell.rightRail')
  const toggleShortcutHint = isMac ? '⌘⇧\\' : 'Ctrl+Shift+\\'
  const toggleActionLabel = `${t(rightRailCollapsed ? 'shell.expand' : 'shell.collapse')}${railLabel}`
  // Only actions that belong to the open page; the rest stay in the menu and the command palette.
  const refreshable = !settingsOpen && view === 'realtime'
  const comparable = !settingsOpen && (view === 'realtime' || view === 'ai_desk') &&
    Boolean(cluster && ((cluster.cnStances.length > 0 && cluster.enStances.length > 0) || cluster.sources.length >= 2))

  const syncHint = lastSyncedAt ? t('shell.lastSynced', { time: formatRelativeTime(lastSyncedAt) }) : t('shell.refreshHint')
  return { categoryLabel, comparable, refreshable, hasWinControls, isMac, leftRail, showRailToggle, syncHint,
    toggleActionLabel, toggleShortcutHint }
}

function UtilityRailControl({ leftRail, rightRailCollapsed, onToggleRightRail, t, toggleActionLabel, toggleShortcutHint }: {
  leftRail: boolean
  rightRailCollapsed: boolean
  onToggleRightRail: () => void
  t: ReturnType<typeof useI18n>['t']
  toggleActionLabel: string
  toggleShortcutHint: string
}) {
  // The navigation sidebar owns the panel icon; the list column uses a list, so the two never look alike.
  const ListIcon = rightRailCollapsed ? ListTree : ListCollapse
  const RailIcon = leftRail ? ListIcon : PanelRight
  return (
    <GlassCapsule aria-label={t('shell.railControl')} tempo="quick" material="tinted" size="sm" tint={0.48} className="app-no-drag gn-tinted-capsule">
      <GlassButtonGroupItem
        onClick={onToggleRightRail}
        aria-expanded={!rightRailCollapsed}
        aria-label={toggleActionLabel}
        title={`${toggleActionLabel} (${toggleShortcutHint})`}
        className={cn(
          '!px-0 w-7',
          rightRailCollapsed
            ? 'text-[var(--accent)]'
            : 'text-[var(--ink-muted)] hover:text-[var(--ink)]',
        )}
      >
        <RailIcon size={14} aria-hidden />
      </GlassButtonGroupItem>
    </GlassCapsule>
  )
}

type UtilityStatusProps = Pick<TopUtilityBarProps,
  'view' | 'domainFilter' | 'onResetDomain' | 'contextLabel' | 'onExitFocusMode'> & {
  t: ReturnType<typeof useI18n>['t']
  categoryLabel: string
  settingsOpen: boolean
  settingsSectionLabel: string
  focusMode: boolean
  isMac: boolean
  railControl: ReactNode
}

function UtilityStatus({ view, domainFilter, onResetDomain, contextLabel, onExitFocusMode,
  t, categoryLabel, settingsOpen, settingsSectionLabel, focusMode, isMac, railControl }: UtilityStatusProps) {
  return (
    <div className="gn-caption flex min-w-0 flex-1 items-center gap-2 text-[var(--ink-subtle)]">
      {settingsOpen ? (
        <>
          <span className="shrink-0 font-semibold text-[var(--ink)]">{t('shell.settings')}</span>
          <span className="sr-only">{settingsSectionLabel}</span>
        </>
      ) : (
        <>
          <span className="sr-only">{t(VIEW_I18N_KEYS[view])}</span>
          {railControl}
          {contextLabel ? <span className="truncate">{contextLabel}</span> : null}
          {view === 'realtime' && domainFilter !== 'all' && (
            <button
              type="button"
              onClick={onResetDomain}
              aria-label={t('shell.clearFilter', { label: categoryLabel })}
              title={t('shell.clearFilter', { label: categoryLabel })}
              className="app-no-drag gn-meta inline-flex min-h-6 min-w-0 max-w-[20ch] cursor-pointer items-center gap-1 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft-hover)]"
            >
              <span className="truncate">{categoryLabel}</span>
              <X size={14} className="shrink-0" aria-hidden />
            </button>
          )}
          {focusMode && onExitFocusMode && (
            <button
              type="button"
              onClick={onExitFocusMode}
              aria-label={t('shell.exitFocusAria')}
              title={t('shell.exitFocusTitle', { shortcut: isMac ? '⌘⇧F' : 'Ctrl+Shift+F' })}
              className="app-no-drag gn-meta inline-flex min-h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft-hover)]"
            >
              <Minimize2 size={14} aria-hidden />
              <span>{t('shell.exitFocus')}</span>
            </button>
          )}
        </>
      )}
    </div>
  )
}

type UtilityActionsProps = Pick<TopUtilityBarProps,
  'cluster' | 'onCloseSettings' | 'onToggleRightRail' | 'onSyncAll' | 'onOpenContrast' |
  'onOpenCapture' | 'onOpenExport'> & {
  t: ReturnType<typeof useI18n>['t']
  settingsOpen: boolean
  settingsPreview: boolean
  rightRailCollapsed: boolean
  toggleActionLabel: string
  toggleShortcutHint: string
  syncing: boolean
  syncHint: string
  comparable: boolean
  refreshable: boolean
  contrastOpen: boolean
  railControl: ReactNode
}

function UtilityRefresh({ onSyncAll, syncing, syncHint, t }: Pick<UtilityActionsProps, 'onSyncAll' | 'syncing' | 'syncHint' | 't'>) {
  return (
    <GlassButtonGroupItem onClick={onSyncAll} disabled={syncing} title={syncHint} aria-label={t('shell.refreshHint')}>
      <RefreshCw size={14} className={syncing ? 'animate-spin' : undefined} />
      <span className="max-[1280px]:sr-only">{syncing ? '…' : t('shell.refreshHint')}</span>
    </GlassButtonGroupItem>
  )
}

function UtilitySettings({ onCloseSettings, onToggleRightRail, settingsPreview, rightRailCollapsed, toggleActionLabel, toggleShortcutHint, t }: Pick<UtilityActionsProps,
  'onCloseSettings' | 'onToggleRightRail' | 'settingsPreview' | 'rightRailCollapsed' | 'toggleActionLabel' | 'toggleShortcutHint' | 't'>) {
  return (
    <>
      {onCloseSettings && (
        <>
          <GlassButtonGroupItem onClick={onCloseSettings}>
            <ArrowLeft size={14} />{t('common.return')}</GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
        </>
      )}
      {settingsPreview && (
        <>
          <GlassButtonGroupItem
            aria-expanded={!rightRailCollapsed}
            aria-label={toggleActionLabel}
            title={`${toggleActionLabel} (${toggleShortcutHint})`}
            className="!px-0 w-7"
            onClick={onToggleRightRail}
          >
            <PanelRight size={14} aria-hidden />
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
        </>
      )}
    </>
  )
}

function UtilityMore({ cluster, inGroup, showCapture, onOpenCapture, onOpenExport, t }: Pick<UtilityActionsProps,
  'cluster' | 'onOpenCapture' | 'onOpenExport' | 't'> & { inGroup: boolean; showCapture: boolean }) {
  return (
    <MoreActions label={t('common.topBarMore')} triggerVariant={inGroup ? 'glass-group-item' : 'icon'}>
      {!showCapture && <MenuItem onClick={onOpenCapture}>{t('modals.importMaterial')}</MenuItem>}
      {cluster && <MenuItem onClick={onOpenExport}>{t('common.exportReport')}</MenuItem>}
    </MoreActions>
  )
}

function UtilityActions({ cluster, onCloseSettings, onToggleRightRail, onSyncAll, onOpenContrast,
  onOpenCapture, onOpenExport, t, settingsOpen, settingsPreview, rightRailCollapsed,
  toggleActionLabel, toggleShortcutHint, syncing, syncHint, comparable, refreshable, contrastOpen, railControl }: UtilityActionsProps) {
  const showCapture = !settingsOpen && !comparable && !refreshable && Boolean(cluster)
  const hasPageAction = refreshable || comparable || showCapture
  return (
    <div className="app-no-drag flex shrink-0 items-center gap-2">
      <GlassCapsule aria-label={t('common.topBarTools')} tempo="quick" material="tinted" size="sm" tint={0.48} className="gn-tinted-capsule">
        {settingsOpen && <UtilitySettings onCloseSettings={onCloseSettings} onToggleRightRail={onToggleRightRail} t={t} settingsPreview={settingsPreview}
          rightRailCollapsed={rightRailCollapsed} toggleActionLabel={toggleActionLabel} toggleShortcutHint={toggleShortcutHint} />}
        {refreshable && (
          <UtilityRefresh onSyncAll={onSyncAll} syncing={syncing} syncHint={syncHint} t={t} />
        )}
        {comparable && (
          <>
            {refreshable && <GlassButtonGroupSeparator />}
            <GlassButtonGroupItem aria-pressed={contrastOpen} onClick={onOpenContrast} aria-label={t('reader.bilingual')} title={t('reader.bilingual')}>
              <ArrowLeftRight size={14} />
              <span className="max-[1280px]:hidden">{t('reader.bilingual')}</span>
            </GlassButtonGroupItem>
          </>
        )}
        {showCapture && (
          <GlassButtonGroupItem onClick={onOpenCapture} title={t('modals.importMaterial')} aria-label={t('modals.importMaterial')}>
            <Plus size={14} aria-hidden />
          </GlassButtonGroupItem>
        )}
        {hasPageAction && <GlassButtonGroupSeparator />}
        <UtilityMore cluster={cluster} inGroup={settingsOpen || hasPageAction} showCapture={showCapture} t={t}
          onOpenCapture={onOpenCapture} onOpenExport={onOpenExport} />
      </GlassCapsule>
      {railControl}
    </div>
  )
}
