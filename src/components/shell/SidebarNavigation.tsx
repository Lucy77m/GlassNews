import { Badge } from '@/components/common/Badge'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useRef, type ReactNode } from 'react'
import { Bookmark, Filter, Flame, GitFork, Radio, Scale, Search } from 'lucide-react'
import type { ContextAction } from '@/components/common/ContextActions'
import { VIEW_I18N_KEYS } from '@/i18n'
import { desktopCompactLabels } from '@/i18n/desktop-presentation'
import { useI18n } from '@/i18n/useI18n'
import { resolveSidebarCategoryModel } from '@/lib/category-preferences'
import { cn } from '@/lib/utils'
import type { ActiveCategoryKey, ViewId } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import type { NavigationSettings } from '@/settings/schema'
import { CategoryNavList } from './CategoryNavList'

export type SidebarNavigationProps = {
  view: ViewId
  contextNavigation?: ReactNode
  onViewChange: (view: ViewId) => void
  domainFilter: ActiveCategoryKey
  onDomainFilterChange: (category: ActiveCategoryKey) => void
  domainCounts: Partial<Record<ActiveCategoryKey, number>>
  calmMode?: boolean
  navigation: NavigationSettings
  motionOff: boolean
  onCreateTopic: () => void
  getTopicActions: (id: ActiveCategoryKey) => ContextAction[]
  collapsed: boolean
  onOpenCommandPalette: () => void
  settingsOpen: boolean
  unreadWatchingCount?: number
  savedArticlesCount?: number
  dueReviewCount?: number
}

type ViewItem = { id: ViewId; shortcut: string; Icon: typeof Flame }

const PRIMARY_NAV_ITEMS: ViewItem[] = [
  { id: 'realtime', shortcut: '1', Icon: Flame },
  { id: 'channels', shortcut: '2', Icon: Radio },
  { id: 'github', shortcut: '3', Icon: GitFork },
  { id: 'watchlist', shortcut: '4', Icon: Bookmark },
]
const AI_DESK_ITEM: ViewItem = { id: 'ai_desk', shortcut: '5', Icon: Scale }

function SidebarViewBadge({ count, aiDesk, compact }: { count: number; aiDesk: boolean; compact?: boolean }) {
  if (count <= 0) return null
  if (compact) return (
    <span aria-hidden className={cn(
      'absolute -top-0.5 -right-1 size-1.5 rounded-full',
      aiDesk ? 'bg-[var(--amber)]' : 'bg-[var(--accent)]',
    )} />
  )
  return (
    <Badge className={cn(
      'gn-meta  px-1.5 py-0.5 font-semibold leading-none',
      aiDesk ? 'bg-[var(--amber-soft)] text-[var(--amber)]' : 'bg-[var(--accent-soft)] text-[var(--accent)]',
    )}>{count}</Badge>
  )
}

function SidebarViewButton({
  id, shortcut, Icon, active, collapsed, compactLabel, badgeCount, badgeAria, label, onSelect,
}: ViewItem & {
  active: boolean
  collapsed: boolean
  compactLabel?: string
  badgeCount: number
  badgeAria: string
  label: string
  onSelect: () => void
}) {
  const aiDesk = id === 'ai_desk'
  return (
    <EditorialButton
      type="button"
      aria-current={active ? 'page' : undefined}
      aria-label={badgeAria}
      title={collapsed || compactLabel ? badgeAria : undefined}
      onClick={onSelect}
      variant="plain" className={cn(
 'group gn-ui relative flex h-[34px] w-full items-center rounded-[var(--r-sm)] border transition-[background-color,border-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]',
 collapsed ? 'justify-center px-0' : 'justify-between gap-1 px-2.5',
 active
 ? 'border-[var(--rule)] bg-[var(--surface)] font-semibold text-[var(--ink)] gn-sidebar-highlight'
 : 'border-transparent font-medium text-[var(--ink-muted)] hover:bg-[var(--surface)]/60 hover:text-[var(--ink)]',
 )}
    >
      <span className="relative flex min-w-0 items-center gap-2.5">
        <Icon
          size={16}
          className={cn(
            'shrink-0',
            active ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]',
          )}
        />
        {collapsed && <SidebarViewBadge count={badgeCount} aiDesk={aiDesk} compact />}
        {!collapsed && (
          <span data-r29-nav-label={id} className="min-w-0 truncate whitespace-nowrap">
            {compactLabel ?? label}
          </span>
        )}
      </span>
      {!collapsed && (
        <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
          <SidebarViewBadge count={badgeCount} aiDesk={aiDesk} />
          <kbd className="gn-meta rounded-[4px] border border-[var(--rule)] bg-[var(--surface-tint)] px-1.5 py-0.5 font-medium leading-none text-[var(--ink-subtle)] hidden group-hover:inline group-focus-visible:inline">
            {shortcut}
          </kbd>
        </span>
      )}
    </EditorialButton>
  )
}

function describeViewBadge(
  id: ViewId,
  unreadWatchingCount: number,
  savedArticlesCount: number,
  dueReviewCount: number,
  label: string,
  t: ReturnType<typeof useI18n>['t'],
) {
  if (id === 'watchlist' && unreadWatchingCount > 0) {
    return { count: unreadWatchingCount, aria: t('common.followingUpdates', { label, unreadWatchingCount }) }
  }
  if (id === 'watchlist' && savedArticlesCount > 0) {
    return { count: savedArticlesCount, aria: t('common.collections', { label, savedArticlesCount }) }
  }
  if (id === 'ai_desk' && dueReviewCount > 0) {
    return { count: dueReviewCount, aria: t('common.duePredictions', { label, dueReviewCount }) }
  }
  return { count: 0 }
}

function SidebarQuickJump({
  collapsed, isMac, compactLabel, onOpenCommandPalette,
}: Pick<SidebarNavigationProps, 'collapsed' | 'onOpenCommandPalette'> & {
  isMac: boolean
  compactLabel?: string
}) {
  const { t } = useI18n()
  const commandShortcutLabel = isMac ? '⌘K' : 'Ctrl K'
  const expandedLabelStyle = compactLabel ? 'min-w-0 truncate' : 'max-w-[96px] opacity-100'
  return (
    <div className="mb-3">
      <EditorialButton
        type="button"
        onClick={onOpenCommandPalette}
        aria-label={t('common.openCommandPalette')}
        title={t('common.quickJumpAndCommand', { commandShortcutLabel })}
        variant="plain" className={cn(
 'gn-sidebar-highlight gn-caption flex h-8 w-full items-center rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)]/80 text-[var(--ink-subtle)] transition-[background-color,border-color,color] duration-150 hover:border-[var(--rule-strong)] hover:bg-[var(--surface)] hover:text-[var(--ink)]',
 collapsed ? 'justify-center px-0' : 'justify-between px-2.5',
 )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Search size={14} className="shrink-0" aria-hidden />
          <span
            className={cn(
              'overflow-hidden whitespace-nowrap',
              collapsed ? 'max-w-0 opacity-0' : expandedLabelStyle,
            )}
          >{compactLabel ?? t('common.quickJump')}</span>
        </span>
        {!collapsed && (
          <kbd className="gn-meta shrink-0 rounded-[4px] border border-[var(--rule)] bg-[var(--surface-tint)] px-1.5 py-0.5 font-medium leading-none text-[var(--ink-subtle)] tabular-nums">
            {commandShortcutLabel}
          </kbd>
        )}
      </EditorialButton>
    </div>
  )
}

function SidebarCategoryNavigation({
  collapsed, navigation, calmMode, motionOff, domainFilter, domainCounts, onDomainFilterChange,
  onCreateTopic, getTopicActions, compactCategories,
}: Pick<SidebarNavigationProps,
  'calmMode' | 'collapsed' | 'navigation' | 'motionOff' | 'domainFilter' | 'domainCounts' |
  'onDomainFilterChange' | 'onCreateTopic' | 'getTopicActions'
> & { compactCategories?: NonNullable<ReturnType<typeof desktopCompactLabels>>['categories'] }) {
  const { t } = useI18n()
  const categoryModel = resolveSidebarCategoryModel(navigation)
  const activeCategoryLabel = categoryModel.labels.get(domainFilter) ?? t('common.all')
  if (collapsed) return (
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
  )
  return (
    <>
      <div className="my-3.5 border-t border-[var(--rule)]" />
      <CategoryNavList calmMode={calmMode} navigation={navigation} motionOff={motionOff} compactLabels={compactCategories}
        active={domainFilter} counts={domainCounts} onSelect={onDomainFilterChange}
        onCreate={onCreateTopic} getTopicActions={getTopicActions} />
    </>
  )
}

export function SidebarNavigation({
  view, contextNavigation, onViewChange, domainFilter, onDomainFilterChange, domainCounts, navigation, motionOff,
  onCreateTopic, getTopicActions, collapsed, isMac, onOpenCommandPalette, settingsOpen,
  calmMode, unreadWatchingCount = 0, savedArticlesCount = 0, dueReviewCount = 0,
}: SidebarNavigationProps & { isMac: boolean }) {
  const { t, locale } = useI18n()
  const desktop = getPlatformAdapter().desktop
  const compactLabels = desktopCompactLabels(locale, desktop?.platform)
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = scroll.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const update = () => node.toggleAttribute('data-more-below', node.scrollHeight - node.scrollTop > node.clientHeight + 1)
    const observer = new ResizeObserver(update)
    observer.observe(node)
    for (const child of node.children) observer.observe(child)
    node.addEventListener('scroll', update)
    return () => {
      observer.disconnect()
      node.removeEventListener('scroll', update)
    }
  }, [view, collapsed, settingsOpen])
  const viewButton = (item: ViewItem) => {
    const label = t(VIEW_I18N_KEYS[item.id])
    const badge = calmMode ? { count: 0, aria: undefined } : describeViewBadge(item.id, unreadWatchingCount, savedArticlesCount, dueReviewCount, label, t)
    return <SidebarViewButton
      key={item.id} {...item} active={!settingsOpen && view === item.id} collapsed={collapsed}
      compactLabel={compactLabels?.views[item.id]} label={label}
      badgeCount={badge.count} badgeAria={badge.aria ?? label + ' (' + item.shortcut + ')'}
      onSelect={() => onViewChange(item.id)}
    />
  }

  return (
    <div ref={scroll} className="gn-sidebar-scroll flex-1 overflow-y-auto overflow-x-hidden px-2.5 py-2.5">
      <SidebarQuickJump {...{ collapsed, isMac, onOpenCommandPalette }} compactLabel={compactLabels?.quickJump} />

      <div
        className={cn(
          'gn-meta overflow-hidden whitespace-nowrap px-2.5 font-medium text-[var(--ink-subtle)]',
          collapsed ? 'max-h-0 pb-0 opacity-0' : 'max-h-6 pb-1.5 opacity-100',
        )}
        aria-hidden={collapsed || undefined}
      >{t('common.informationReading')}</div>

      <nav aria-label={t('common.coreView')} className="space-y-0.5">
        {PRIMARY_NAV_ITEMS.filter((item) => item.id !== 'github' || desktop?.github).map(viewButton)}
        <div className="my-2 border-t border-[var(--rule)]" />
        {!collapsed && (
          <div className="gn-meta px-2.5 pt-0.5 pb-1 font-medium text-[var(--ink-subtle)]">{t('common.optionalEnhancements')}</div>
        )}
        <div className="text-[var(--ink-muted)]">{viewButton(AI_DESK_ITEM)}</div>
        {!collapsed && <p className="gn-meta px-2.5 text-[var(--ink-subtle)]">{t('common.aiDeskHint')}</p>}
      </nav>

      {!settingsOpen && view === 'realtime' && (
        <SidebarCategoryNavigation {...{ calmMode, collapsed, navigation, motionOff, domainFilter, domainCounts, onDomainFilterChange,
          onCreateTopic, getTopicActions }} compactCategories={compactLabels?.categories} />
      )}

      {!collapsed && contextNavigation && (
        <div className="mt-3 border-t border-[var(--rule)] pt-3">{contextNavigation}</div>
      )}
    </div>
  )
}
