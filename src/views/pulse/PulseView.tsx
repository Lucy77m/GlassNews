import { AI_TAG_LABELS } from '@/lib/ai-circle'
import { useCallback } from 'react'
import { displaySourceName } from '@/lib/format'
import { BilingualText } from '@/components/common/BilingualText'
import { useEffect, useMemo, useState } from 'react'
import { Eye, Newspaper, Plus, RefreshCw } from 'lucide-react'
import { MoreActions } from '@/components/common/MoreActions'
import { resolveDistinctSummary } from '@/lib/editorial-display'
import { TemperatureSpectrumBar } from '@/components/charts/TemperatureSpectrumBar'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import { GlassButton } from '@/components/liquid-glass'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { Platform, SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { TopicTracking, TopicTrackingStatus } from '@/contracts/workspace'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { formatRelativeTimeZh } from '@/lib/format'
import { cn } from '@/lib/utils'
import { CATEGORY_LABELS, isCustomCategoryKey, resolveClusterAiTags, type ActiveCategoryKey, type CustomCategoryKey } from '@/lib/workspace-filters'
import { customCategoryKey } from '@/lib/category-preferences'
import { getBuiltInSubtags, orderSubfilterItems, resolveCategorySubtags } from '@/lib/category-subtags'
import { SubfilterBar } from '@/components/common/SubfilterBar'
import type { ContextAction } from '@/components/common/ContextActions'
import { updateSettings } from '@/settings/store'
import { getPlatformAdapter, type PlatformCredentialSummary } from '@/platform'
import { filterUnreadWithPinnedActive, getClusterReadKeys } from '@/lib/read-state-keys'
import { useListKeyboardNav } from '@/lib/use-list-keyboard-nav'
import type { ReadStateController } from '@/lib/use-read-state'
import type { CustomTopicRule, DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { LiveWireRail, type PulseLifecycleFilter, type PulseSortMode } from './LiveWireRail'
import { OpticalPerspectiveLens, type LensMode } from './OpticalPerspectiveLens'
import { BurstRadarView } from './BurstRadarView'
import { TopicSpreadTimeline } from './TopicSpreadTimeline'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'

type PulseViewProps = {
  clusters: TopicCluster[]
  domainFilter: ActiveCategoryKey
  customTopic?: CustomTopicRule
  customTopicMatches: Map<CustomCategoryKey, TopicCluster[]>
  onEditTopic: (scope: CustomTopicRule['scope'], rule?: CustomTopicRule) => void
  getTopicActions: (id: string) => ContextAction[]
  onSubfilterMenuOpenChange: (open: boolean) => void
  defaultLens?: LensMode
  defaultSortMode?: PulseSortMode
  rightRailCollapsed?: boolean
  webViewSuppressed?: boolean
  settings: SettingsV1
  credentials?: Record<string, PlatformCredentialSummary>
  trackings: Record<string, TopicTracking>
  unreadCountByTopic: Record<string, number>
  savedUrls: Set<string>
  syncing?: boolean
  mutedCount?: number
  onResetDomain: () => void
  selectedClusterId: string
  onSelectCluster: (id: string) => void
  onSetTrackingStatus: (
    clusterId: string,
    status: TopicTrackingStatus,
    options?: { pauseDays?: number },
  ) => void
  onTogglePin: (clusterId: string) => void
  onSaveSnapshot: (clusterId: string) => void
  onToggleSaveArticle: (source: SourceItem, clusterId?: string) => void
  onSyncAll: () => void
  onOpenChangeLog: (clusterId: string) => void
  onContrast: (clusterId: string) => void
  onDebate: (clusterId: string) => void
  onOpenChannels: (platform: Platform, sourceUrl?: string, sourceLabel?: string) => void
  onOpenSourcesSettings: () => void
  onCapture: () => void
  onOpenTranslationSettings?: () => void
  onToast?: (message: string) => void
  onOpenBriefing?: () => void
  unreadAlertCount?: number
  readState?: ReadStateController
  hasMoreClusters?: boolean
  onLoadMoreClusters?: () => Promise<boolean>
}

export function PulseView({
  clusters,
  domainFilter,
  customTopic,
  customTopicMatches,
  onEditTopic,
  getTopicActions,
  onSubfilterMenuOpenChange,
  defaultLens = 'dual',
  defaultSortMode = 'heat',
  rightRailCollapsed = false,
  webViewSuppressed = false,
  settings,
  credentials,
  trackings,
  unreadCountByTopic,
  savedUrls,
  syncing = false,
  mutedCount = 0,
  onResetDomain,
  selectedClusterId,
  onSelectCluster,
  onSetTrackingStatus,
  onTogglePin,
  onSaveSnapshot,
  onToggleSaveArticle,
  onSyncAll,
  onOpenChangeLog,
  onContrast,
  onDebate,
  onOpenChannels,
  onOpenSourcesSettings,
  onCapture,
  onOpenTranslationSettings,
  onToast,
  onOpenBriefing,
  unreadAlertCount = 0,
  readState,
  hasMoreClusters = false,
  onLoadMoreClusters,
}: PulseViewProps) {
  const [sortMode, setSortMode] = useState<PulseSortMode>(defaultSortMode)
  const [selection, setSelection] = useState({ category: domainFilter, id: 'all' })
  const [regionFilter, setRegionFilter] = useState<'all' | 'cn' | 'en'>('all')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [viewMode, setViewMode] = useState<'front' | 'radar'>('front')
  const [lifecycleFilter, setLifecycleFilter] = useState<PulseLifecycleFilter>('all')
  const [pinnedReadId, setPinnedReadId] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now)
  const showRegions = settings.sources.networkMode === 'global' || clusters.some(c => c.sources.some(s => s.region === 'en'))
  useEffect(() => {
    setSelection({ category: domainFilter, id: 'all' })
    setRegionFilter('all')
    setPinnedReadId(null)
  }, [domainFilter, settings.sources.networkMode])
  useEffect(() => {
    if (domainFilter !== 'hot') return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [domainFilter])
  const [readingSource, setReadingSource] = useState<{ clusterId: string; source: SourceItem } | null>(null)

  useEffect(() => {
    setSortMode(defaultSortMode)
  }, [defaultSortMode])

  useEffect(() => {
    setReadingSource(null)
  }, [selectedClusterId])

  const baseCategoryClusters = useMemo(() => {
    return [...clusters].sort((a, b) => {
      if (sortMode === 'latest') return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
      if (Boolean(a.boosted) !== Boolean(b.boosted)) {
        return a.boosted ? -1 : 1
      }
      return sortMode === 'gap'
        ? b.temperatureGapScore - a.temperatureGapScore
        : b.heatIndex - a.heatIndex
    })
  }, [clusters, sortMode])

  const category = isCustomCategoryKey(domainFilter) ? null : domainFilter
  const regionClusters = useMemo(() => !showRegions || regionFilter === 'all' ? baseCategoryClusters :
    baseCategoryClusters.filter((item) => item.sources.some((source) => source.region === regionFilter)),
  [baseCategoryClusters, regionFilter, showRegions])
  const subfiltersModel = useMemo(() => {
    const builtIns = category && category !== 'all' ? getBuiltInSubtags(category) : []
    const matches = new Map<string, Set<string>>(builtIns.map(({ id }) => [id, new Set()]))
    if (category && category !== 'all') {
      for (const cluster of regionClusters) {
        for (const id of resolveCategorySubtags(category, cluster, now)) matches.get(id)?.add(cluster.id)
      }
    }
    const visibleIds = new Set(regionClusters.map(({ id }) => id))
    const topics = settings.navigation.customTopics.filter((rule) => rule.scope === category).map((rule) => {
      const id = customCategoryKey(rule.id)
      const hits = new Set((customTopicMatches.get(id) ?? []).map((item) => item.id).filter((key) => visibleIds.has(key)))
      matches.set(id, hits)
      return { rule, count: hits.size }
    })
    const hiddenIds = category ? settings.navigation.hiddenBuiltInSubtags[category] ?? [] : []
    const items = orderSubfilterItems(builtIns.map((item) => ({ ...item, count: matches.get(item.id)?.size ?? 0 })), hiddenIds)
    return { matches, items, topics, hidden: builtIns.filter(({ id }) => hiddenIds.includes(id)) }
  }, [category, settings.navigation, customTopicMatches, regionClusters, now])
  const selectedId = selection.category === domainFilter ? selection.id : 'all'
  const subfilter = subfiltersModel.hidden.some(({ id }) => id === selectedId) ||
    !subfiltersModel.matches.has(selectedId) ? 'all' : selectedId
  const selectSubfilter = (id: string) => setSelection({ category: domainFilter, id })
  const railClusters = useMemo(() => subfilter === 'all' ? regionClusters :
    regionClusters.filter(({ id }) => subfiltersModel.matches.get(subfilter)?.has(id)),
  [regionClusters, subfilter, subfiltersModel])
  const statusFilteredClusters = useMemo(() => {
    if (lifecycleFilter === 'all') return railClusters
    return railClusters.filter((cluster) => {
      const badges = cluster.lifecycleBadges ?? []
      if (lifecycleFilter === 'new') return badges.includes('new')
      if (lifecycleFilter === 'surging') return badges.includes('surging') || (cluster.maxRankDelta ?? 0) >= 5
      const platformCount = cluster.platformCount ?? new Set(cluster.sources.map((source) => source.platform)).size
      return platformCount >= 2
    })
  }, [railClusters, lifecycleFilter])

  const isClusterRead = useCallback(
    (cluster: TopicCluster) => (readState ? readState.isClusterRead(cluster) : false),
    [readState],
  )
  const unreadClusterCount = useMemo(
    () => statusFilteredClusters.reduce((count, cluster) => count + (isClusterRead(cluster) ? 0 : 1), 0),
    [statusFilteredClusters, isClusterRead],
  )
  const visibleRailClusters = useMemo(
    () =>
      filterUnreadWithPinnedActive(
        statusFilteredClusters,
        unreadOnly,
        isClusterRead,
        (cluster) => cluster.id,
        pinnedReadId,
      ),
    [statusFilteredClusters, unreadOnly, isClusterRead, pinnedReadId],
  )

  useEffect(() => {
    setPinnedReadId(null)
  }, [regionFilter, subfilter])

  const handleExplicitSelectCluster = useCallback(
    (id: string) => {
      onSelectCluster(id)
      const target = railClusters.find((item) => item.id === id)
      if (target) {
        readState?.markClusterRead(target)
        if (unreadOnly) setPinnedReadId(target.id)
      }
    },
    [onSelectCluster, railClusters, readState, unreadOnly],
  )

  const handleToggleUnreadOnly = useCallback(() => {
    const next = !unreadOnly
    const current = railClusters.find((item) => item.id === selectedClusterId) ?? railClusters[0]
    setPinnedReadId(next && current && isClusterRead(current) ? current.id : null)
    setUnreadOnly(next)
  }, [isClusterRead, railClusters, selectedClusterId, unreadOnly])

  const handleMarkAllRead = useCallback(() => {
    if (!readState) return
    const keys = statusFilteredClusters.flatMap((cluster) => getClusterReadKeys(cluster))
    readState.markManyRead(keys)
    setPinnedReadId(null)
    onToast?.('已将当前列表标为已读')
  }, [onToast, statusFilteredClusters, readState])

  const handleToggleClusterRead = useCallback(
    (cluster: TopicCluster) => {
      if (!readState) return
      const currentlyRead = readState.isClusterRead(cluster)
      if (currentlyRead) {
        readState.markClusterUnread(cluster)
        if (pinnedReadId === cluster.id) setPinnedReadId(null)
      } else {
        readState.markClusterRead(cluster)
        if (unreadOnly && cluster.id === selectedClusterId) {
          setPinnedReadId(cluster.id)
        }
      }
    },
    [pinnedReadId, readState, selectedClusterId, unreadOnly],
  )

  const toggleRailWatch = useCallback((id: string) => {
    onSetTrackingStatus(id, trackings[id]?.status === 'watching' ? 'untracked' : 'watching')
  }, [onSetTrackingStatus, trackings])

  const visibleCluster = visibleRailClusters.find((cluster) => cluster.id === selectedClusterId) ?? visibleRailClusters[0]

  useEffect(() => {
    if (visibleCluster && visibleCluster.id !== selectedClusterId) onSelectCluster(visibleCluster.id)
  }, [onSelectCluster, selectedClusterId, visibleCluster])

  const selectedRailIndex = visibleCluster
    ? visibleRailClusters.findIndex((item) => item.id === visibleCluster.id)
    : -1

  useListKeyboardNav({
    enabled: !webViewSuppressed,
    items: visibleRailClusters,
    selectedIndex: selectedRailIndex,
    onSelectItem: (cluster) => handleExplicitSelectCluster(cluster.id),
    onOpenExternal: (cluster) => {
      const target = (readingSource?.clusterId === cluster.id ? readingSource.source : null) ?? cluster.sources[0]
      if (!target?.url) return
      readState?.markClusterRead(cluster)
      if (unreadOnly) setPinnedReadId(cluster.id)
      void getPlatformAdapter().external.openUrl(target.url)
    },
    onToggleSave: (cluster) => {
      const target = (readingSource?.clusterId === cluster.id ? readingSource.source : null) ?? cluster.sources[0]
      if (target) onToggleSaveArticle(target, cluster.id)
    },
  })

  const setHidden = (id: string, hide: boolean) => {
    if (!category || category === 'all') return
    if (hide && id === subfilter) selectSubfilter('all')
    updateSettings((current) => {
      const old = current.navigation.hiddenBuiltInSubtags
      const ids = old[category] ?? []
      return { ...current, navigation: { ...current.navigation,
        hiddenBuiltInSubtags: { ...old, [category]: hide ? [...ids, id] : ids.filter((item) => item !== id) } } }
    })
  }

  const viewToggle = (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--rule)] px-4 py-1.5">
      <SegmentedControl
        ariaLabel="实时热点视图切换"
        compact
        value={viewMode}
        onChange={setViewMode}
        options={[
          { value: 'front', label: '头版精读' },
          { value: 'radar', label: '24h 爆发热力榜' },
        ]}
      />
      <span className="gn-meta truncate text-[var(--ink-subtle)]">
        {viewMode === 'front' ? '65% 头版专题 · 35% 实时流' : '24 小时分时段热力与四类爆发视角'}
      </span>
    </div>
  )

  const handleSelectFromRadar = useCallback(
    (topicId: string) => {
      setViewMode('front')
      setLifecycleFilter('all')
      setRegionFilter('all')
      setUnreadOnly(false)
      setPinnedReadId(null)
      setSelection({ category: domainFilter, id: 'all' })
      onSelectCluster(topicId)
      const target = clusters.find((item) => item.id === topicId)
      if (target) readState?.markClusterRead(target)
      window.requestAnimationFrame(() => {
        document.getElementById('topic-spread-timeline')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      })
    },
    [clusters, domainFilter, onSelectCluster, readState],
  )

  if (viewMode === 'radar') {
    return (
      <section aria-label="24 小时爆发热力榜" className="gn-sheet flex h-full flex-col overflow-hidden">
        {viewToggle}
        <BurstRadarView category={category ?? 'all'} onSelectTopic={handleSelectFromRadar} />
      </section>
    )
  }
  const subfilters = customTopic ? (
    <div className="gn-caption flex shrink-0 items-center gap-2 border-b border-[var(--rule)] px-4 py-1.5"
      aria-label="专题规则">
      <strong className="max-w-[35%] shrink-0 truncate">{customTopic.label}</strong>
      <span className="min-w-0 flex-1 truncate text-[var(--ink-muted)]"
        title={customTopic.keywords.join('、')}>
        {CATEGORY_LABELS[customTopic.scope]} · {customTopic.keywords.join('、')}
        {customTopic.excludeKeywords?.length ? ' · 排除 ' + customTopic.excludeKeywords.join('、') : ''}
      </span>
      <EditorialButton variant="ghost" size="sm" onClick={() => onEditTopic(customTopic.scope, customTopic)}>编辑规则</EditorialButton>
    </div>
  ) : category && (category !== 'all' || subfiltersModel.topics.length > 0) ? (
    <SubfilterBar category={category} items={subfiltersModel.items} hidden={subfiltersModel.hidden}
      topics={subfiltersModel.topics} active={subfilter} total={regionClusters.length}
      onSelect={selectSubfilter} onCreate={() => onEditTopic(category)} onHide={(id) => setHidden(id, true)}
      onRestore={(id) => setHidden(id, false)} getTopicActions={getTopicActions}
      onMenuOpenChange={onSubfilterMenuOpenChange} />
  ) : null

  if (!visibleCluster) {
    const isFilteredEmpty = domainFilter !== 'all' || clusters.length > 0
    return (
      <SplitWorkspace
        collapsed={rightRailCollapsed}
        main={
          <section
            aria-label="实时热点主栏"
            className="gn-sheet flex h-full flex-col overflow-hidden"
          >
            {viewToggle}
            {subfilters}
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-8">
            {syncing && clusters.length === 0 ? (
              <div className="mx-auto w-full max-w-[680px] space-y-5" aria-busy="true">
                <div className="gn-caption inline-flex items-center gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-1.5 text-[var(--ink-muted)]">
                  <RefreshCw size={13} className="animate-spin text-[var(--accent)]" aria-hidden />
                  <span>
                    {settings.sources.networkMode === 'global'
                      ? '正在同步全球全源与实时公开热点…'
                      : '正在直连获取国内公开热榜与实时资讯…'}
                  </span>
                </div>
                <div className="h-9 w-4/5 animate-pulse rounded bg-[var(--surface-subtle)]" />
                <div className="h-4 w-full animate-pulse rounded bg-[var(--surface-subtle)]" />
                <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--surface-subtle)]" />
                <div className="grid grid-cols-2 gap-4 pt-4">
                  <div className="h-24 animate-pulse rounded-[var(--r-md)] bg-[var(--surface-tint)]" />
                  <div className="h-24 animate-pulse rounded-[var(--r-md)] bg-[var(--surface-tint)]" />
                </div>
              </div>
            ) : isFilteredEmpty ? (
              <div className="max-w-md text-center">
                <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
                  当前筛选下暂无热点
                </h1>
                <p className="gn-body mt-2 text-[var(--ink-muted)]">
                  可切换筛选条件，或导入链接与文本。
                </p>
                <div className="mt-5 flex items-center justify-center gap-3">
                  <EditorialButton variant="secondary" size="md" onClick={() => {
                    if (unreadOnly) { setUnreadOnly(false); setPinnedReadId(null) }
                    else if (subfilter !== 'all') selectSubfilter('all')
                    else if (regionFilter !== 'all') setRegionFilter('all')
                    else onResetDomain()
                  }}>{unreadOnly ? '查看全部热点' : subfilter !== 'all' || regionFilter !== 'all' ? '清除筛选' : '返回全部内容'}</EditorialButton>
                  <GlassButton
                    size="sm"
                    material="tinted"
                    pull={false}
                    icon={<Plus size={14} />}
                    iconPosition="start"
                    onClick={onCapture}
                    className="bg-[var(--accent)] text-[var(--surface)]"
                  >
                    导入素材
                  </GlassButton>
                </div>
              </div>
            ) : (
              <div className="max-w-md text-center">
                <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
                  当前离线且暂无本地热点缓存
                </h1>
                <p className="gn-body mt-2 text-[var(--ink-muted)]">
                  请检查网络连接后点击「重新获取热点」，或手动导入文章链接与文本开始阅读。
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <GlassButton
                    size="sm"
                    material="tinted"
                    pull={false}
                    icon={<RefreshCw size={14} />}
                    iconPosition="start"
                    onClick={onSyncAll}
                    className="bg-[var(--accent)] text-[var(--surface)]"
                  >
                    重新获取热点
                  </GlassButton>
                  <EditorialButton variant="secondary" size="md" onClick={onCapture}>
                    导入素材
                  </EditorialButton>
                </div>
              </div>
            )}
            </div>
          </section>
        }
        rail={
          <LiveWireRail collapsed={rightRailCollapsed} translationVisible={!webViewSuppressed} settings={settings} regionFilter={regionFilter} onRegionChange={setRegionFilter} showRegions={showRegions}
            clusters={[]}
            lifecycleFilter={lifecycleFilter}
            onLifecycleFilterChange={setLifecycleFilter}
            selectedClusterId=""
            sortMode={sortMode}
            onSortChange={setSortMode}
            trackings={trackings}
            unreadCountByTopic={unreadCountByTopic}
            onToggleWatch={toggleRailWatch}
            syncing={syncing}
            mutedCount={mutedCount}
            onOpenSourcesSettings={onOpenSourcesSettings}
            onSelectCluster={handleExplicitSelectCluster}
            unreadOnly={unreadOnly}
            onToggleUnreadOnly={readState ? handleToggleUnreadOnly : undefined}
            unreadClusterCount={unreadClusterCount}
            onMarkAllRead={readState ? handleMarkAllRead : undefined}
            isClusterRead={readState ? isClusterRead : undefined}
            onToggleClusterRead={readState ? handleToggleClusterRead : undefined}
            hasMoreClusters={hasMoreClusters}
            onLoadMoreClusters={onLoadMoreClusters}
          />
        }
      />
    )
  }

  const leadCluster = visibleCluster
  const leadTracking = trackings[leadCluster.id]
  const leadStatus = leadTracking?.status ?? 'untracked'
  const leadPinned = Boolean(leadTracking?.pinned)
  const leadUnread = unreadCountByTopic[leadCluster.id] ?? 0
  const hasBilingual = leadCluster.cnStances.length > 0 && leadCluster.enStances.length > 0
  const leadPlatforms = Array.from(new Map(leadCluster.sources.map((source) => [displaySourceName(source), source])).values())
  const article = leadCluster.sources.length === 1 ? leadCluster.sources[0]
    : readingSource?.clusterId === leadCluster.id ? readingSource.source : null
  const distinctSummary = resolveDistinctSummary(leadCluster.headline, leadCluster.neutralSummary)
  const ranks = leadCluster.sources.flatMap(({ sourceRank }) => sourceRank && sourceRank > 0 ? [sourceRank] : [])
  const bestRank = ranks.length ? Math.min(...ranks) : null
  const toggleWatch = () => onSetTrackingStatus(
    leadCluster.id, leadStatus === 'watching' ? 'untracked' : 'watching',
  )
  const trackingActions = (
    <>
      <button type="button" onClick={() => onTogglePin(leadCluster.id)}>{leadPinned ? '取消重点' : '设为重点'}</button>
      <button type="button" onClick={() => onSaveSnapshot(leadCluster.id)}>保存快照</button>
      {leadStatus === 'paused' || leadStatus === 'closed' || leadStatus === 'resolved' ? (
        <button type="button" onClick={() => onSetTrackingStatus(leadCluster.id, 'watching')}>恢复关注</button>
      ) : [1, 3, 7].map((days) => (
        <button key={days} type="button" onClick={() => onSetTrackingStatus(leadCluster.id, 'paused', { pauseDays: days })}>
          暂停 {days} 天
        </button>
      ))}
      {leadStatus !== 'resolved' && <button type="button" onClick={() => onSetTrackingStatus(leadCluster.id, 'resolved')}>标记已处理</button>}
      {leadStatus !== 'closed' && <button type="button" onClick={() => onSetTrackingStatus(leadCluster.id, 'closed')}>关闭热点</button>}
      <button type="button" onClick={() => onOpenChangeLog(leadCluster.id)}>查看变化记录</button>
    </>
  )

  return (
    <SplitWorkspace
      collapsed={rightRailCollapsed}
      main={
        <section aria-label="实时热点主栏" className="gn-sheet flex h-full flex-col overflow-hidden">
          {viewToggle}
          {subfilters}
          {article ? (
            <ArticleReaderPane
              key={article.url}
              source={article}
              startInPureMode={leadCluster.sources.length === 1}
              settings={settings}
              webViewSuppressed={webViewSuppressed}
              onBack={leadCluster.sources.length > 1 ? () => setReadingSource(null) : undefined}
              backLabel="返回热点专题"
              isSaved={savedUrls.has(article.url)}
              savedUrls={savedUrls}
              onToggleSave={(source) => onToggleSaveArticle(source, leadCluster.id)}
              onOpenAiDesk={() => onDebate(leadCluster.id)}
              onOpenTranslationSettings={onOpenTranslationSettings}
              onToast={onToast}
              extraActions={leadCluster.sources.length === 1 ? (
                <>
                  <button type="button" onClick={toggleWatch}>{leadStatus === 'watching' ? '取消关注' : '关注热点'}</button>
                  {trackingActions}
                  <button type="button" onClick={() => onOpenChannels(article.platform, article.url, article.sourceLabel)}>去频道浏览</button>
                </>
              ) : undefined}
            />
          ) : (
            <div className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-6 py-5 lg:px-10">
              <div key={leadCluster.id} className="animate-content-fade mx-auto max-w-[760px]">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
                  <div className="gn-meta truncate text-[var(--ink-muted)] tabular-nums">
                    {getClusterCategoryTheme(leadCluster).label} · {leadCluster.sources.length} 条信源 · {formatRelativeTimeZh(leadCluster.updatedAt)}更新
                    {resolveClusterAiTags(leadCluster).slice(0, 2).map((tag) => ' · ' + AI_TAG_LABELS[tag])}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {onOpenBriefing && (
                      <EditorialButton
                        variant="ghost"
                        size="sm"
                        icon={<Newspaper size={13} />}
                        onClick={onOpenBriefing}
                      >
                        今日速览{unreadAlertCount > 0 ? ` (${unreadAlertCount})` : ''}
                      </EditorialButton>
                    )}
                    <EditorialButton variant="ghost" size="sm" icon={<Eye size={13} />}
                      aria-pressed={leadStatus === 'watching'} onClick={toggleWatch}>
                      {leadStatus === 'watching' ? '关注中' : '关注'}
                    </EditorialButton>
                    <MoreActions label="热点更多">{trackingActions}</MoreActions>
                  </div>
                </div>
                <h1 className="font-editorial gn-headline mt-5 font-semibold tracking-[-0.025em] text-[var(--ink)]">
                  <BilingualText inline text={leadCluster.headline} unitId={leadCluster.id + ':headline'} fieldKind="title" settings={settings} />
                </h1>
                {distinctSummary && <p className="gn-lead mt-3 text-[var(--ink-muted)]">
                  <BilingualText inline text={distinctSummary} unitId={leadCluster.id + ':neutralSummary'} fieldKind="excerpt" settings={settings} />
                </p>}
                {(leadStatus === 'watching' || leadPinned) && leadUnread > 0 && (
                  <button type="button" onClick={() => onOpenChangeLog(leadCluster.id)}
                    className="gn-meta mt-3 text-left text-[var(--accent)] hover:underline">
                    较上次快照新增 {leadUnread} 条更新 · 查看 →
                  </button>
                )}
                <div className="mt-4 border-y border-[var(--rule)] py-2">
                  {hasBilingual ? (
                    <TemperatureSpectrumBar cluster={leadCluster} variant="compact" onOpenContrast={() => onContrast(leadCluster.id)} />
                  ) : (
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="gn-meta shrink-0 text-[var(--ink-muted)] tabular-nums">
                        热度 {leadCluster.heatIndex}{bestRank !== null && ' · 最高 #' + bestRank}
                      </span>
                      <div className="gn-no-scrollbar flex min-w-0 gap-1 overflow-x-auto">
                        {leadPlatforms.map((source) => (
                          <button key={displaySourceName(source)} type="button" title="查看频道"
                            onClick={() => onOpenChannels(source.platform, source.url, source.sourceLabel)}
                            className="shrink-0 cursor-pointer hover:opacity-75">
                            <PlatformBadge platform={source.platform} label={displaySourceName(source)} size="sm" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <TopicSpreadTimeline topicId={leadCluster.id} />
                <OpticalPerspectiveLens
                  cluster={leadCluster}
                  defaultLens={defaultLens}
                  settings={settings}
                  credentials={credentials}
                  savedUrls={savedUrls}
                  onReadSource={(source) => {
                    readState?.markClusterRead(leadCluster)
                    readState?.markSourceRead(source)
                    if (unreadOnly) setPinnedReadId(leadCluster.id)
                    setReadingSource({ clusterId: leadCluster.id, source })
                  }}
                  onToggleSaveSource={(source) => onToggleSaveArticle(source, leadCluster.id)}
                  onOpenTranslationSettings={onOpenTranslationSettings}
                  onToast={onToast}
                  onDebate={() => onDebate(leadCluster.id)}
                />
              </div>
            </div>
          )}
        </section>
      }
      rail={
        <LiveWireRail collapsed={rightRailCollapsed} translationVisible={!webViewSuppressed} settings={settings} regionFilter={regionFilter} onRegionChange={setRegionFilter} showRegions={showRegions}
          clusters={visibleRailClusters}
          lifecycleFilter={lifecycleFilter}
          onLifecycleFilterChange={setLifecycleFilter}
          selectedClusterId={leadCluster.id}
          sortMode={sortMode}
          onSortChange={setSortMode}
          trackings={trackings}
          unreadCountByTopic={unreadCountByTopic}
          onToggleWatch={toggleRailWatch}
          syncing={syncing}
          mutedCount={mutedCount}
          onOpenSourcesSettings={onOpenSourcesSettings}
          onSelectCluster={handleExplicitSelectCluster}
          unreadOnly={unreadOnly}
          onToggleUnreadOnly={readState ? handleToggleUnreadOnly : undefined}
          unreadClusterCount={unreadClusterCount}
          onMarkAllRead={readState ? handleMarkAllRead : undefined}
          isClusterRead={readState ? isClusterRead : undefined}
          onToggleClusterRead={readState ? handleToggleClusterRead : undefined}
          hasMoreClusters={hasMoreClusters}
          onLoadMoreClusters={onLoadMoreClusters}
        />
      }
    />
  )
}
