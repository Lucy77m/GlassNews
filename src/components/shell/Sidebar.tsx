import { sourceHealthState } from '@/core/r29-source-metrics'
import type { ContextAction } from '@/components/common/ContextActions'
import { GlassButtonGroup, GlassButtonGroupItem } from '@/components/liquid-glass'
import { CategoryNavList } from './CategoryNavList'
import { resolveSidebarCategoryModel } from '@/lib/category-preferences'
import type { NavigationSettings } from '@/settings/schema'
import { GlassNewsWordmark } from './GlassNewsWordmark'
import { memo } from 'react'
import type { ReactNode } from 'react'
import {
  Bookmark,
  Filter,
  Flame,
  GitFork,
  HelpCircle,
  Radio,
  Scale,
  Search,
  Settings,
} from 'lucide-react'
import type { BackendSyncProgress, SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode } from '@/contracts/glassnews'
import type { LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import {
  type ActiveCategoryKey,
  type ViewId,
} from '@/lib/workspace-filters'
import { cn } from '@/lib/utils'
import { GlassNewsMark } from './GlassNewsMark'
import { getPlatformAdapter } from '@/platform'
import { useAppUpdater } from '@/lib/use-app-updater'
import { useI18n } from '@/i18n/useI18n'
import { VIEW_I18N_KEYS } from '@/i18n'
import { desktopCompactLabels } from '@/i18n/desktop-presentation'
import { tr } from '@/i18n/runtime'

export type { CategoryFilter, ViewId } from '@/lib/workspace-filters'

type SidebarProps = {
  view: ViewId
  contextNavigation?: ReactNode
  onViewChange: (view: ViewId) => void
  domainFilter: ActiveCategoryKey
  onDomainFilterChange: (category: ActiveCategoryKey) => void
  domainCounts: Partial<Record<ActiveCategoryKey, number>>
  navigation: NavigationSettings
  motionOff: boolean
  onCreateTopic: () => void
  getTopicActions: (id: ActiveCategoryKey) => ContextAction[]
  onCategoryMenuOpenChange: (open: boolean) => void
  collapsed: boolean
  onToggleCollapse: () => void
  onOpenCommandPalette: () => void
  onOpenHelp: () => void
  onOpenDiagnostics?: () => void
  onOpenSourcesSettings: () => void
  settingsOpen: boolean
  onToggleSettings: () => void
  unreadWatchingCount?: number
  savedArticlesCount?: number
  dueReviewCount?: number
  networkMode?: NetworkMode
  onToggleNetworkMode?: () => void
  adapterStatuses?: SourceAdapterStatus[]
  syncing?: boolean
  syncProgress?: BackendSyncProgress | null
  probe: LiquidGlassProbe | null
}

const PRIMARY_NAV_ITEMS: Array<{
  id: ViewId
  label: string
  shortcut: string
  Icon: typeof Flame
}> = [
  { id: 'realtime', get label() { return tr('nav.realtime') }, shortcut: '1', Icon: Flame },
  { id: 'channels', get label() { return tr('nav.channels') }, shortcut: '2', Icon: Radio },
  { id: 'github', get label() { return tr('nav.github') }, shortcut: '3', Icon: GitFork },
  { id: 'watchlist', get label() { return tr('nav.watchlist') }, shortcut: '4', Icon: Bookmark },
]

const SECONDARY_NAV_ITEMS: Array<{
  id: ViewId
  label: string
  shortcut: string
  Icon: typeof Scale
}> = [{ id: 'ai_desk', get label() { return tr('nav.aiDesk') }, shortcut: '5', Icon: Scale }]

function SidebarPaneIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden
      className="shrink-0 overflow-visible"
    >
      <rect
        x="1.75"
        y="2.75"
        width="12.5"
        height="10.5"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <line
        x1="5.75"
        y1="2.75"
        x2="5.75"
        y2="13.25"
        stroke="currentColor"
        strokeWidth="1.3"
        style={{
          transform: collapsed ? 'translateX(-1.75px)' : 'translateX(0px)',
          opacity: collapsed ? 0.5 : 1,
        }}
      />
      <rect
        x="2.6"
        y="3.6"
        width="2.4"
        height="8.8"
        rx="0.9"
        fill="currentColor"
        style={{
          transform: collapsed ? 'translateX(-2px) scaleX(0.4)' : 'translateX(0px) scaleX(1)',
          transformOrigin: '2.6px 8px',
          opacity: collapsed ? 0 : 0.24,
        }}
      />
    </svg>
  )
}

export const Sidebar = memo(function Sidebar({
  view,
  contextNavigation,
  onViewChange,
  domainFilter,
  onDomainFilterChange,
  domainCounts,
  navigation,
  motionOff,
  onCreateTopic,
  getTopicActions,
  onCategoryMenuOpenChange,
  collapsed,
  onToggleCollapse,
  onOpenCommandPalette,
  onOpenHelp,
  onOpenSourcesSettings,
  settingsOpen,
  onToggleSettings,
  unreadWatchingCount = 0,
  savedArticlesCount = 0,
  dueReviewCount = 0,
  networkMode = 'cn-direct',
  onToggleNetworkMode,
  adapterStatuses = [],
  syncing = false,
  syncProgress = null,
  probe,
}: SidebarProps) {
  const { t, locale } = useI18n()
  const compactLabels = desktopCompactLabels(locale, getPlatformAdapter().desktop?.platform)
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const { hasUpdateBadge } = useAppUpdater()
  const enabledAdapters = adapterStatuses.filter((item) => item.enabled)
  const syncedAdapters = enabledAdapters.filter((item) => Boolean(item.lastSyncedAt))
  const healthyAdapters = enabledAdapters.filter(
    (item) => item.lastSuccessAt && !item.lastError && item.consecutiveFailures === 0,
  )
  const modeLabel = networkMode === 'global' ? t('settings.globalSource') : t('common.domesticDirectConnection')

  const healthState = sourceHealthState(enabledAdapters.length, syncedAdapters.length, healthyAdapters.length)
  const healthDetail = t('r29.health.detail', { ok: healthyAdapters.length, total: enabledAdapters.length })
  let sourceHealthSummary = t(`r29.health.${healthState}`)
  let healthTone: 'healthy' | 'warning' | 'idle' = 'idle'
  if (syncing) {
    sourceHealthSummary = syncProgress && syncProgress.total > 0
      ? t('settings.syncingWithCount', {
          completed: Math.min(syncProgress.completed, syncProgress.total),
          total: syncProgress.total,
        })
      : t('settings.synchronizing')
    healthTone = 'healthy'
  } else if (enabledAdapters.length > 0 && syncedAdapters.length > 0) {
    healthTone = healthState === 'all' ? 'healthy' : 'warning'
  }
  const sourceDetail = probe && !probe.webgl2 ? healthDetail + ' · ' + t('common.basicRendering') : healthDetail

  const commandShortcutLabel = isMac ? '⌘K' : 'Ctrl K'
  const categoryModel = resolveSidebarCategoryModel(navigation)
  const activeCategoryLabel = categoryModel.labels.get(domainFilter) ?? t('common.all')

  const renderNavButton = ({
    id,
    shortcut,
    Icon,
  }: {
    id: ViewId
    label: string
    shortcut: string
    Icon: typeof Flame
  }) => {
    const label = t(VIEW_I18N_KEYS[id])
    const active = !settingsOpen && view === id
    const badgeCount =
      id === 'watchlist'
        ? unreadWatchingCount > 0
          ? unreadWatchingCount
          : savedArticlesCount
        : id === 'ai_desk'
          ? dueReviewCount
          : 0
    const badgeAria =
      id === 'watchlist' && unreadWatchingCount > 0
        ? t('common.followingUpdates', { label, unreadWatchingCount })
        : id === 'watchlist' && savedArticlesCount > 0
          ? t('common.collections', { label, savedArticlesCount })
          : id === 'ai_desk' && dueReviewCount > 0
            ? t('common.duePredictions', { label, dueReviewCount })
            : `${label} (${shortcut})`
    return (
      <button
        key={id}
        type="button"
        aria-current={active ? 'page' : undefined}
        aria-label={badgeAria}
        title={collapsed || compactLabels ? badgeAria : undefined}
        onClick={() => onViewChange(id)}
        className={cn(
          'group gn-ui relative flex h-[34px] w-full cursor-pointer items-center rounded-[var(--r-sm)] border transition-[background-color,border-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]',
          collapsed ? 'justify-center px-0' : 'justify-between gap-1 px-2.5',
          active
            ? 'border-[var(--rule)] bg-[var(--surface)] font-semibold text-[var(--ink)] gn-sidebar-highlight'
            : 'border-transparent font-medium text-[var(--ink-muted)] hover:bg-[var(--surface)]/60 hover:text-[var(--ink)]',
        )}
      >
        <span className="relative flex min-w-0 items-center gap-2.5">
          <Icon
            size={15}
            className={cn(
              'shrink-0',
              active ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]',
            )}
          />
          {collapsed && badgeCount > 0 && (
            <span
              aria-hidden
              className={cn(
                'absolute -top-0.5 -right-1 size-1.5 rounded-full',
                id === 'ai_desk' ? 'bg-[var(--amber)]' : 'bg-[var(--accent)]',
              )}
            />
          )}
          {!collapsed && (
            <span data-r29-nav-label={id} className={cn('min-w-0 truncate whitespace-nowrap', !compactLabels && 'max-w-[110px]')}>
              {compactLabels?.views[id] ?? label}
            </span>
          )}
        </span>
        {!collapsed && (
          <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
            {badgeCount > 0 && (
              <span
                className={cn(
                  'gn-meta rounded-[var(--r-xs)] px-1.5 py-0.5 font-semibold leading-none',
                  id === 'ai_desk'
                    ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                    : 'bg-[var(--accent-soft)] text-[var(--accent)]',
                )}
              >
                {badgeCount}
              </span>
            )}
            <kbd className="gn-meta rounded-[4px] border border-[var(--rule)] bg-[var(--surface-tint)] px-1.5 py-0.5 font-medium leading-none text-[var(--ink-subtle)] opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
              {shortcut}
            </kbd>
          </span>
        )}
      </button>
    )
  }

  const renderSidebarFooter = () => (
    <div className={cn('flex gap-1 border-t border-[var(--rule)] px-2.5 py-2', collapsed && 'flex-col items-center')}>
      <button
        type="button"
        aria-current={settingsOpen ? 'page' : undefined}
        title={collapsed ? t('common.settings', { v0: isMac ? '⌘,' : 'Ctrl+,' }) : undefined}
        onClick={onToggleSettings}
        className={cn(
          'gn-caption relative flex h-[34px] w-full cursor-pointer items-center rounded-[var(--r-sm)] border transition-[background-color,border-color,color] duration-150',
          collapsed ? 'justify-center px-0' : 'justify-between px-2.5',
          settingsOpen
            ? 'border-[var(--rule)] bg-[var(--surface)] font-semibold text-[var(--ink)] gn-sidebar-highlight'
            : 'border-transparent font-medium text-[var(--ink-muted)] hover:bg-[var(--surface)]/60 hover:text-[var(--ink)]',
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Settings
            size={14}
            className={cn(
              'shrink-0',
              settingsOpen ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]',
            )}
          />
          <span
            className={cn(
              'overflow-hidden whitespace-nowrap',
              collapsed ? 'max-w-0 opacity-0' : 'max-w-[90px] opacity-100',
            )}
          >
            {t('shell.settings')}
          </span>
        </span>
        {!collapsed && (
          <span className="gn-meta shrink-0 font-normal text-[var(--ink-subtle)] tabular-nums">
            {isMac ? '⌘,' : 'Ctrl+,'}
          </span>
        )}
        {hasUpdateBadge && (
          <span
            data-update-badge="true"
            aria-label={t('common.newVersionFound')}
            className="pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full bg-[var(--vermilion)]"
          />
        )}
      </button>
      <button type="button" aria-label={t('common.instructionsAndTerminology')} title={t('common.instructionsAndTerminology')}
        onClick={onOpenHelp} className="gn-icon-btn size-8 shrink-0">
        <HelpCircle size={15} aria-hidden />
      </button>
    </div>
  )

  const renderNavigation = () => (
    <div className="flex-1 overflow-y-auto overflow-x-hidden px-2.5 py-2.5">
      <div className="mb-3">
        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label={t('common.openCommandPalette')}
          title={t('common.quickJumpAndCommand', { commandShortcutLabel })}
          className={cn(
            'gn-sidebar-highlight gn-caption flex h-8 w-full cursor-pointer items-center rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)]/80 text-[var(--ink-subtle)] transition-[background-color,border-color,color] duration-150 hover:border-[var(--rule-strong)] hover:bg-[var(--surface)] hover:text-[var(--ink)]',
            collapsed ? 'justify-center px-0' : 'justify-between px-2.5',
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Search size={14} className="shrink-0" aria-hidden />
            <span
              className={cn(
                'overflow-hidden whitespace-nowrap',
                collapsed ? 'max-w-0 opacity-0' : compactLabels ? 'min-w-0 truncate' : 'max-w-[96px] opacity-100',
              )}
            >{compactLabels?.quickJump ?? t('common.quickJump')}</span>
          </span>
          {!collapsed && (
            <kbd className="gn-meta shrink-0 rounded-[4px] border border-[var(--rule)] bg-[var(--surface-tint)] px-1.5 py-0.5 font-medium leading-none text-[var(--ink-subtle)] tabular-nums">
              {commandShortcutLabel}
            </kbd>
          )}
        </button>
      </div>

      <div
        className={cn(
          'gn-meta overflow-hidden whitespace-nowrap px-2.5 font-medium text-[var(--ink-subtle)]',
          collapsed ? 'max-h-0 pb-0 opacity-0' : 'max-h-6 pb-1.5 opacity-100',
        )}
        aria-hidden={collapsed || undefined}
      >{t('common.informationReading')}</div>

      <nav aria-label={t('common.coreView')} className="space-y-0.5">
        {PRIMARY_NAV_ITEMS.filter((item) => item.id !== 'github' || getPlatformAdapter().desktop?.github).map(renderNavButton)}
        <div className="my-2 border-t border-[var(--rule)]" />
        {!collapsed && (
          <div className="gn-meta px-2.5 pt-0.5 pb-1 font-medium text-[var(--ink-subtle)]">{t('common.optionalEnhancements')}</div>
        )}
        {SECONDARY_NAV_ITEMS.map(renderNavButton)}
      </nav>

      {collapsed && !settingsOpen && view === 'realtime' && (
        <div className="relative mt-3 flex justify-center">
          <Filter size={14} aria-hidden className="pointer-events-none absolute top-2.5 text-[var(--accent)]" />
          <select
            aria-label={t('common.contentCategoryCurrently', { activeCategoryLabel })}
            title={t('common.contentCategoryCurrently', { activeCategoryLabel })}
            value={domainFilter}
            onChange={(event) => onDomainFilterChange(event.target.value as ActiveCategoryKey)}
            className="size-9 cursor-pointer appearance-none rounded-[var(--r-sm)] border border-[var(--rule)] bg-transparent text-transparent"
          >
            {categoryModel.order.map((id) => <option key={id} value={id} className="text-[var(--ink)]">{categoryModel.labels.get(id)}</option>)}
          </select>
        </div>
      )}

      {!collapsed && !settingsOpen && view === 'realtime' && (
        <>
          <div className="my-3.5 border-t border-[var(--rule)]" />
          <CategoryNavList navigation={navigation} motionOff={motionOff} compactLabels={compactLabels?.categories}
            active={domainFilter} counts={domainCounts} onSelect={onDomainFilterChange}
            onCreate={onCreateTopic} getTopicActions={getTopicActions} onMenuOpenChange={onCategoryMenuOpenChange} />
        </>
      )}

      {!collapsed && !settingsOpen && contextNavigation && (
        <div className="mt-3 border-t border-[var(--rule)] pt-3">{contextNavigation}</div>
      )}
    </div>
  )

  return (
    <aside
      aria-label={t('common.mainWorkspaceNavigation')}
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-[var(--rule)] bg-[var(--sidebar)] text-[var(--ink)] select-none overflow-hidden',
        collapsed ? 'w-[56px]' : 'w-[220px]',
      )}
    >
      <div
        data-brand-traffic-lights={isMac && !collapsed || undefined}
        className={cn(
          'app-drag-region flex h-[44px] shrink-0 items-center',
          collapsed
            ? 'justify-center px-2'
            : isMac
              ? 'justify-between pr-2 pl-[72px]'
              : 'justify-between px-3.5',
        )}
      >
        <div
          className={cn(
            'flex items-center overflow-hidden whitespace-nowrap',
            isMac ? 'gap-1' : 'gap-2',
            collapsed ? 'max-w-0 opacity-0 pointer-events-none' : 'max-w-[140px] opacity-100',
          )}
          aria-hidden={collapsed || undefined}
        >
          <GlassNewsMark />
          <GlassNewsWordmark />
        </div>

        <GlassButtonGroup className="app-no-drag gn-tinted-capsule" material="tinted" size="sm" tint={0.48} tempo="quick"
          aria-label={t('common.navigationSidebarControl')}>
          <GlassButtonGroupItem
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? t('common.expandNavigationSidebar') : t('common.collapseNavigationSidebar')}
            title={collapsed ? t('common.expandSidebar', { v0: isMac ? '⌘\\' : 'Ctrl+\\' }) : t('common.collapseSidebar', { v0: isMac ? '⌘\\' : 'Ctrl+\\' })}
            className="!px-0 w-7"
          >
            <SidebarPaneIcon collapsed={collapsed} />
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>

      {renderNavigation()}

      {renderSidebarFooter()}

      {collapsed ? (
        <button
          type="button"
          onClick={onOpenSourcesSettings}
          aria-label={t('common.sourceAndNetworkStatusClick', { modeLabel, sourceHealthSummary })}
          title={t('common.clickToManageSources', { modeLabel, sourceHealthSummary }) + ' · ' + sourceDetail}
          className="gn-meta flex w-full cursor-pointer justify-center border-t border-[var(--rule)] px-2 py-2.5 transition-colors hover:bg-[var(--surface)]/55"
        >
          <span
            className={cn(
              'size-2 rounded-full',
              healthTone === 'healthy'
                ? 'bg-[var(--pine)]'
                : healthTone === 'warning'
                  ? 'bg-[var(--amber)]'
                  : 'bg-[var(--ink-subtle)]',
            )}
          />
        </button>
      ) : (
        <div className="gn-meta flex w-full items-center justify-between gap-2 border-t border-[var(--rule)] px-3 py-2 text-[var(--ink-muted)]">
          <button
            type="button"
            onClick={onOpenSourcesSettings}
            aria-label={t('common.sourceHealthStatusClickTo', { modeLabel, sourceHealthSummary })}
            title={t('common.clickToManageSourcesAnd') + ' · ' + sourceDetail}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-[var(--r-xs)] px-1 py-0.5 text-left transition-colors hover:bg-[var(--surface)]/65 hover:text-[var(--ink)]"
          >
            <span
              aria-hidden
              className={cn(
                'size-2 shrink-0 rounded-full',
                healthTone === 'healthy'
                  ? 'bg-[var(--pine)]'
                  : healthTone === 'warning'
                    ? 'bg-[var(--amber)]'
                    : 'bg-[var(--ink-subtle)]',
              )}
            />
            <span className="truncate tabular-nums">{sourceHealthSummary}</span>
          </button>
          {onToggleNetworkMode ? (
            <button
              type="button"
              onClick={onToggleNetworkMode}
              disabled={syncing}
              aria-label={t('common.switchNetworkModeCurrently', { modeLabel })}
              title={
                networkMode === 'global'
                  ? t('common.currentGlobalSourcesClickTo')
                  : t('common.currentlyDomesticDirectConnectionClick')
              }
              className={cn(
                'gn-meta shrink-0 cursor-pointer rounded-[var(--r-xs)] border px-1.5 py-0.5 font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                networkMode === 'global'
                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent-soft-hover)]'
                  : 'border-[var(--rule)] bg-[var(--surface)]/80 text-[var(--ink-muted)] hover:border-[var(--rule-strong)] hover:text-[var(--ink)]',
              )}
            >
              {modeLabel}
            </button>
          ) : (
            <span className="shrink-0 font-medium text-[var(--ink-subtle)]">{modeLabel}</span>
          )}
        </div>
      )}
    </aside>
  )
})
