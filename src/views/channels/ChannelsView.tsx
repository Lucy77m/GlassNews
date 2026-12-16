import { EMPTY_VISIBLE_RANGE, RAIL_ROW_HEIGHT, VirtualList } from '@/components/common/VirtualList'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import { ListTitleText } from '@/components/common/BilingualText'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Bookmark, BookmarkCheck, Check, CheckCheck, Circle, RefreshCw, Star, StarOff } from 'lucide-react'
import { RailColumn } from '@/components/common/RailColumn'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { BackendChannelPreview, SourceAdapterStatus } from '@/contracts/backend'
import type { Platform, SourceItem } from '@/contracts/glassnews'
import { formatRelativeTimeZh } from '@/lib/format'
import { cn } from '@/lib/utils'
import { getPlatformAdapter } from '@/platform'
import { filterUnreadWithPinnedActive, toUrlReadKey } from '@/lib/read-state-keys'
import { useListKeyboardNav } from '@/lib/use-list-keyboard-nav'
import type { ReadStateController } from '@/lib/use-read-state'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import {
  filterNewsstandChannels,
  resolveChannelArticle,
  type ChannelDirectoryModel,
  type ChannelEntry,
  type NewsstandFilter,
  type NewsstandRegion,
} from '@/lib/channel-directory'
import { NewsstandOverview } from './NewsstandOverview'

const getTitle = (item: SourceItem) => item.title
const getKey = (item: SourceItem) => item.id

type ChannelMode = 'overview' | 'reader'

type ChannelsViewProps = {
  mode: ChannelMode
  onModeChange: (mode: ChannelMode) => void
  directory: ChannelDirectoryModel
  newsstandFilter: NewsstandFilter
  onNewsstandFilterChange: (filter: NewsstandFilter) => void
  pinnedChannelKeys: string[]
  adapterStatuses: SourceAdapterStatus[]
  settings: SettingsV1
  rightRailCollapsed?: boolean
  webViewSuppressed?: boolean
  activeChannel?: ChannelEntry
  initialSourceUrl?: string
  savedUrls: Set<string>
  syncingAdapterId: Platform | null
  syncingChannelKey?: string | null
  onSyncAdapter: (adapterId: Platform) => Promise<void> | void
  onRefreshChannel: (entry: ChannelEntry) => Promise<void> | void
  onTogglePinChannel: (entry: ChannelEntry) => void
  onSelectChannel: (entry: ChannelEntry, sourceUrl?: string) => void
  onToggleSaveArticle: (source: SourceItem) => void
  onOpenAiDeskForSource: (source: SourceItem) => void
  onOpenSourcesSettings: () => void
  onOpenTranslationSettings?: () => void
  onToast?: (message: string) => void
  readState?: ReadStateController
}

function previewKey(platform: Platform, sourceLabel?: string): string {
  return `${platform}::${sourceLabel ?? ''}`
}

function heatLabel(item: SourceItem): string {
  const raw = item.heatRaw?.trim()
  if (raw) return raw
  if (item.engagementScore <= 0) return ''
  return item.engagementScore >= 10000
    ? `${(item.engagementScore / 10000).toFixed(1)}万`
    : String(Math.round(item.engagementScore))
}

export function ChannelsView({
  mode,
  onModeChange,
  directory,
  newsstandFilter,
  onNewsstandFilterChange,
  pinnedChannelKeys,
  adapterStatuses,
  settings,
  rightRailCollapsed = false,
  webViewSuppressed = false,
  activeChannel,
  initialSourceUrl,
  savedUrls,
  syncingAdapterId,
  syncingChannelKey = null,
  onRefreshChannel,
  onTogglePinChannel,
  onSelectChannel,
  onToggleSaveArticle,
  onOpenAiDeskForSource,
  onOpenSourcesSettings,
  onOpenTranslationSettings,
  onToast,
  readState,
}: ChannelsViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState(EMPTY_VISIBLE_RANGE)
  const [region, setRegion] = useState<NewsstandRegion>('all')
  const [previews, setPreviews] = useState<Record<string, BackendChannelPreview>>({})
  const [previewsLoading, setPreviewsLoading] = useState(false)
  const [previewsError, setPreviewsError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [pinnedReadUrl, setPinnedReadUrl] = useState<string | null>(null)
  const selectedPlatform = activeChannel?.id
  const media = activeChannel?.media
  const [nextPage,setNextPage] = useState<null | (()=>void)>(null)
  const [loadError,setLoadError] = useState('')
  const [items, setItems] = useState<SourceItem[]>([])
  const [loadingItems, setLoadingItems] = useState(false)
  const [selectedSourceUrl, setSelectedSourceUrl] = useState<string | null>(initialSourceUrl ?? null)

  const overviewEntries = useMemo(
    () => filterNewsstandChannels(directory, newsstandFilter, region),
    [directory, newsstandFilter, region],
  )
  const entryKeyByTarget = useMemo(() => {
    const map = new Map<string, string>()
    for (const entry of directory.entries) {
      map.set(previewKey(entry.id, entry.feedId ?? entry.media), entry.key)
    }
    for (const entry of directory.customSubscriptions) {
      map.set(previewKey(entry.id, entry.feedId ?? entry.media), entry.key)
    }
    return map
  }, [directory])
  const previewItems = useMemo(
    () => overviewEntries.flatMap((entry) => previews[entry.key]?.items ?? []).slice(0, 60),
    [overviewEntries, previews],
  )

  // 报摊总览：单次批量 IPC 取各频道 Top 5，禁止逐源瀑布。
  useEffect(() => {
    if (mode !== 'overview') return
    const channels = overviewEntries.map((entry) => ({
      platform: entry.id,
      feedId: entry.feedId,
      sourceLabel: entry.media,
    }))
    if (!channels.length) {
      setPreviews({})
      return
    }
    let active = true
    setPreviewsLoading(true)
    setPreviewsError(null)
    void getPlatformAdapter().backend
      .listChannelPreviews({
        networkMode: settings.sources.networkMode,
        channels,
        limit: 5,
        mutedKeywords: settings.sources.mutedKeywords,
        boostKeywords: settings.sources.boostKeywords,
      })
      .then((result) => {
        if (!active) return
        const next: Record<string, BackendChannelPreview> = {}
        for (const preview of result.previews) {
          const key = entryKeyByTarget.get(previewKey(preview.platform, preview.feedId ?? preview.sourceLabel))
          if (key) next[key] = preview
        }
        setPreviews(next)
      })
      .catch(() => {
        if (!active) return
        setPreviewsError('本地数据服务暂不可用，请重启桌面客户端后重试')
      })
      .finally(() => {
        if (active) setPreviewsLoading(false)
      })
    return () => { active = false }
  }, [
    mode, overviewEntries, entryKeyByTarget, adapterStatuses,
    settings.sources.networkMode, settings.sources.mutedKeywords, settings.sources.boostKeywords,
  ])

  useVisibleTitleTranslation(previewItems, { start: 0, end: previewItems.length }, settings, getTitle,
    mode === 'overview' && !webViewSuppressed)

  useEffect(() => {
    setRange(EMPTY_VISIBLE_RANGE)
    setSelectedSourceUrl(initialSourceUrl ?? null)
    setQuery('')
    setPinnedReadUrl(initialSourceUrl ?? null)
    if (scrollRef.current) scrollRef.current.scrollTop = 0
    if (!selectedPlatform) {
      setItems([])
      return
    }
    let active = true
    setItems([])
    setNextPage(null)
    function load(offset:number) {
    setLoadError('')
    setLoadingItems(true)
    void getPlatformAdapter()
      .backend.listChannelItems({
        platform: selectedPlatform!, offset,
        networkMode: activeChannel?.kind === 'custom_rss' ? undefined : settings.sources.networkMode,
        feedId: activeChannel?.feedId,
        sourceLabel: selectedPlatform === 'rss' ? media : undefined,
        anchorUrl: initialSourceUrl,
        limit: 80,
        mutedKeywords: settings.sources.mutedKeywords,
        boostKeywords: settings.sources.boostKeywords,
      })
      .then((rows) => {
        if (!active) return
        setNextPage(rows.length >= 80 ? ()=>()=>load(offset+80) : null)
        setItems(prev=>offset ? [...new Map([...prev,...rows].map(r=>[r.id,r])).values()] : rows)
        if(offset) return
        setSelectedSourceUrl((current) => {
          if (initialSourceUrl) return initialSourceUrl
          if (current && rows.some((row) => row.url === current)) return current
          return rows[0]?.url ?? null
        })
      })
      .catch(() => {
        if (active) { setLoadError('频道读取失败'); setNextPage(()=>()=>load(offset)) }
      })
      .finally(() => {
        if (active) setLoadingItems(false)
      })
    }
    load(0)
    return () => {
      active = false
    }
  }, [
    adapterStatuses,
    initialSourceUrl,
    selectedPlatform, media, activeChannel?.feedId, activeChannel?.kind, settings.sources.networkMode,
    settings.sources.boostKeywords,
    settings.sources.mutedKeywords,
  ])

  const keyword = query.trim().toLowerCase()
  const keywordFilteredItems = useMemo(
    () => (keyword ? items.filter((item) => item.title.toLowerCase().includes(keyword)) : items),
    [items, keyword],
  )
  const isItemRead = useCallback(
    (item: SourceItem) => (readState ? readState.isSourceRead(item) : false),
    [readState],
  )
  const unreadItemCount = useMemo(
    () => keywordFilteredItems.reduce((count, item) => count + (isItemRead(item) ? 0 : 1), 0),
    [keywordFilteredItems, isItemRead],
  )
  const visibleItems = useMemo(
    () =>
      filterUnreadWithPinnedActive(
        keywordFilteredItems,
        unreadOnly,
        isItemRead,
        (item) => item.url,
        pinnedReadUrl,
      ),
    [keywordFilteredItems, unreadOnly, isItemRead, pinnedReadUrl],
  )

  useVisibleTitleTranslation(visibleItems, range, settings, getTitle,
    mode === 'reader' && !rightRailCollapsed && !webViewSuppressed)

  const activeStatus = activeChannel?.status
  const syncingThis = syncingAdapterId === selectedPlatform ||
    (activeChannel ? syncingChannelKey === activeChannel.key : false)
  const { selectedSource, missingTarget } = resolveChannelArticle(
    items, visibleItems, selectedSourceUrl, initialSourceUrl,
  )
  const pinned = activeChannel ? pinnedChannelKeys.includes(activeChannel.key) : false

  const handleExplicitSelectItem = useCallback(
    (item: SourceItem) => {
      setSelectedSourceUrl(item.url)
      readState?.markSourceRead(item)
      if (unreadOnly) setPinnedReadUrl(item.url)
    },
    [readState, unreadOnly],
  )

  const handleToggleUnreadOnly = useCallback(() => {
    const next = !unreadOnly
    const current = keywordFilteredItems.find((item) => item.url === selectedSourceUrl) ?? keywordFilteredItems[0]
    setPinnedReadUrl(next && current && isItemRead(current) ? current.url : null)
    setUnreadOnly(next)
  }, [isItemRead, keywordFilteredItems, selectedSourceUrl, unreadOnly])

  const handleMarkAllRead = useCallback(() => {
    if (!readState) return
    const keys = keywordFilteredItems.map((item) => toUrlReadKey(item.url)).filter(Boolean)
    readState.markManyRead(keys)
    setPinnedReadUrl(null)
    onToast?.('已将当前频道列表标为已读')
  }, [keywordFilteredItems, onToast, readState])

  const handleToggleItemRead = useCallback(
    (item: SourceItem) => {
      if (!readState) return
      if (readState.isSourceRead(item)) {
        readState.markSourceUnread(item)
        if (pinnedReadUrl === item.url) setPinnedReadUrl(null)
      } else {
        readState.markSourceRead(item)
        if (unreadOnly && selectedSource?.url === item.url) {
          setPinnedReadUrl(item.url)
        }
      }
    },
    [pinnedReadUrl, readState, selectedSource?.url, unreadOnly],
  )

  const selectedItemIndex = selectedSource
    ? visibleItems.findIndex((item) => item.url === selectedSource.url)
    : -1

  useListKeyboardNav({
    enabled: mode === 'reader' && !webViewSuppressed && !missingTarget,
    items: visibleItems,
    selectedIndex: selectedItemIndex,
    onSelectItem: (item) => handleExplicitSelectItem(item),
    onOpenExternal: (item) => {
      if (!item.url) return
      readState?.markSourceRead(item)
      if (unreadOnly) setPinnedReadUrl(item.url)
      void getPlatformAdapter().external.openUrl(item.url)
    },
    onToggleSave: (item) => onToggleSaveArticle(item),
  })

  if (mode === 'overview') {
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[var(--canvas)] p-2.5 pt-1 pb-3">
        {previewsError && (
          <p className="gn-meta mb-1.5 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-1 text-[var(--vermilion)]">
            {previewsError}
          </p>
        )}
        <NewsstandOverview
          entries={overviewEntries}
          previews={previews}
          loading={previewsLoading}
          settings={settings}
          filter={newsstandFilter}
          onFilterChange={onNewsstandFilterChange}
          region={region}
          onRegionChange={setRegion}
          showRegionSwitch={settings.sources.networkMode === 'global'}
          showMineFilter={directory.customSubscriptions.length > 0}
          pinnedKeys={pinnedChannelKeys}
          syncingKey={syncingChannelKey}
          onTogglePin={onTogglePinChannel}
          onRefresh={(entry) => void onRefreshChannel(entry)}
          onOpenChannel={onSelectChannel}
          onManageSources={onOpenSourcesSettings}
        />
      </div>
    )
  }

  return (
    <SplitWorkspace
      collapsed={rightRailCollapsed}
      main={
        <section
          aria-label="频道正文阅读区"
          className="gn-sheet flex h-full flex-col overflow-hidden"
        >
          {!activeChannel ? (
            <div className="flex h-full items-center justify-center p-8 text-center">
              <div className="max-w-md space-y-3">
                <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
                  {initialSourceUrl ? '该条目的频道已停用或不可用' : '尚未启用任何公开频道'}
                </h1>
                <p className="gn-body text-[var(--ink-muted)]">
                  可在「设置 → 信源管理」中开启国内直连源或添加自定义 RSS 订阅。
                </p>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button type="button" onClick={() => onModeChange('overview')}
                    className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2.5 py-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)]">
                    ← 返回报摊
                  </button>
                  <button type="button" onClick={onOpenSourcesSettings}
                    className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5 font-medium text-[var(--accent)]">
                    打开信源管理
                  </button>
                </div>
              </div>
            </div>
          ) : selectedSource ? (
            <ArticleReaderPane
              source={selectedSource}
              settings={settings}
              webViewSuppressed={webViewSuppressed}
              isSaved={savedUrls.has(selectedSource.url)}
              savedUrls={savedUrls}
              onToggleSave={onToggleSaveArticle}
              onOpenAiDesk={onOpenAiDeskForSource}
              onOpenTranslationSettings={onOpenTranslationSettings}
              onToast={onToast}
            />
          ) : (
            <div className="flex h-full items-center justify-center p-8 text-center">
              <div className="max-w-md space-y-3">
                <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
                  {loadingItems
                    ? `正在载入「${activeChannel.label}」…`
                    : missingTarget
                      ? loadError || '该条目不在当前频道列表中'
                      : keyword
                        ? `「${activeChannel.label}」没有匹配「${query.trim()}」的条目`
                        : `「${activeChannel.label}」暂无本地缓存条目`}
                </h1>
                <p className="gn-body text-[var(--ink-muted)]">
                  {missingTarget && !loadingItems && !loadError
                    ? '可能已下榜或被筛选。可选择其他条目，或通过全站搜索的「正文」查找本机缓存。'
                    : activeStatus?.lastError
                      ? `最近一次同步失败：${activeStatus.lastError}`
                      : '可刷新本源以获取最新条目。'}
                </p>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button type="button" onClick={() => onModeChange('overview')}
                    className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2.5 py-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)]">
                    ← 返回报摊
                  </button>
                  <button type="button" disabled={syncingThis} onClick={() => void onRefreshChannel(activeChannel)}
                    className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5 font-medium text-[var(--accent)] disabled:opacity-60">
                    {syncingThis ? '刷新中…' : activeChannel.feedUrl ? '刷新该订阅' : '刷新本源'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      }
      rail={
        <RailColumn
          scrollRef={scrollRef}
          ariaLabel="频道文章列表"
          bodyClassName="gn-channel-list"
          header={
            <div className="flex w-full flex-col gap-1.5">
              <div className="flex items-center gap-1.5">
                <button type="button" aria-label="返回报摊总览" title="返回报摊总览"
                  onClick={() => onModeChange('overview')} className="gn-icon-btn size-6 shrink-0">
                  <ArrowLeft size={13} aria-hidden />
                </button>
                <span className="gn-caption min-w-0 truncate font-semibold text-[var(--ink)]">
                  {activeChannel?.label ?? '频道'}
                </span>
                <span className="gn-meta shrink-0 font-medium tabular-nums text-[var(--ink-subtle)]">
                  ({visibleItems.length})
                </span>
                {activeChannel && (
                  <span className="ml-auto flex shrink-0 items-center gap-0.5">
                    <button type="button" aria-pressed={pinned}
                      aria-label={pinned ? `取消置顶 ${activeChannel.label}` : `置顶 ${activeChannel.label}`}
                      title={pinned ? '取消置顶' : '置顶到常用'}
                      onClick={() => onTogglePinChannel(activeChannel)}
                      className={cn('gn-icon-btn size-6', pinned && 'text-[var(--accent)]')}>
                      {pinned ? <Star size={13} /> : <StarOff size={13} />}
                    </button>
                    <button type="button" aria-label={`刷新 ${activeChannel.label}`}
                      title={activeChannel.feedUrl ? '刷新该 RSS 订阅' : '刷新本源'}
                      disabled={syncingThis} onClick={() => void onRefreshChannel(activeChannel)}
                      className="gn-icon-btn size-6">
                      <RefreshCw size={13} className={syncingThis ? 'animate-spin' : undefined} />
                    </button>
                  </span>
                )}
              </div>
              <input type="search" aria-label="频道内关键词快筛" placeholder="频道内快筛…" value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="gn-meta h-7 w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-2" />
              {readState && (
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    aria-pressed={unreadOnly}
                    onClick={handleToggleUnreadOnly}
                    className={cn(
                      'gn-meta cursor-pointer rounded-[var(--r-sm)] border px-2 py-0.5 transition-colors',
                      unreadOnly
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                        : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                    )}
                  >
                    仅看未读{unreadItemCount > 0 ? ` (${unreadItemCount})` : ''}
                  </button>
                  <button
                    type="button"
                    disabled={unreadItemCount === 0}
                    onClick={handleMarkAllRead}
                    className="gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] px-2 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--surface-tint)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <CheckCheck size={13} aria-hidden />
                    全部标已读
                  </button>
                </div>
              )}
            </div>
          }
          footer={activeStatus?.lastError && (
            <p className="gn-meta truncate text-[var(--vermilion)]" title={activeStatus.lastError}>{activeStatus.lastError}</p>
          )}
        >
          {nextPage && <button disabled={loadingItems} onClick={nextPage} aria-live="polite">{loadError ? loadError+'，重试' : '加载更多'}</button>}
          {loadingItems && items.length === 0 ? (
            <div className="space-y-2">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="h-16 animate-pulse rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/70"
                />
              ))}
            </div>
          ) : visibleItems.length === 0 ? (
            <p className="gn-caption p-4 text-center text-[var(--ink-muted)]">
              {unreadOnly
                ? '当前频道下已全部阅读。'
                : keyword
                  ? '没有匹配的快筛关键词。'
                  : '当前频道暂无条目。'}
            </p>
          ) : (
            <VirtualList items={visibleItems} getKey={getKey} scrollRef={scrollRef}
              estimateItemHeight={RAIL_ROW_HEIGHT} enabled={!rightRailCollapsed} onVisibleRangeChange={setRange}
              selectedIndex={visibleItems.findIndex((item) => item.url === selectedSource?.url)}
              renderRow={(item, index) => (
                <ChannelRow item={item} index={index} settings={settings}
                  active={selectedSource?.url === item.url} saved={savedUrls.has(item.url)}
                  read={isItemRead(item)}
                  onSelect={handleExplicitSelectItem} onToggleSave={onToggleSaveArticle}
                  onToggleRead={readState ? handleToggleItemRead : undefined} />
              )}
            />
          )}
        </RailColumn>
      }
    />
  )
}

const ChannelRow = memo(function ChannelRow({
  item, index, settings, active, saved, read = false, onSelect, onToggleSave, onToggleRead,
}: {
  item: SourceItem
  index: number
  settings: SettingsV1
  active: boolean
  saved: boolean
  read?: boolean
  onSelect: (item: SourceItem) => void
  onToggleSave: (item: SourceItem) => void
  onToggleRead?: (item: SourceItem) => void
}) {
  const rank = item.sourceRank && item.sourceRank > 0 ? item.sourceRank : index + 1
  const heat = heatLabel(item)
  const markers = [
    item.region === 'en' ? '外文' : '',
    item.articleCached ? '全文' : '',
  ].filter(Boolean).join(' · ')
  return (
    <div className="group relative" data-read={read ? 'true' : undefined}>
      <button type="button" aria-current={active ? 'true' : undefined}
        className={cn('gn-feed-row', onToggleRead ? 'pr-16' : 'pr-10', read && 'gn-feed-row-read')}
        onClick={() => onSelect(item)}>
        <ListTitleText text={item.title} settings={settings} />
        <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]">
          {String(rank).padStart(2, '0')} · {formatRelativeTimeZh(item.publishedAt)}
          {heat ? ` · ${heat}` : ''}
          {markers ? ` · ${markers}` : ''}
        </span>
      </button>
      <div className="absolute top-2 right-2 flex items-center gap-0.5">
        {onToggleRead && (
          <button type="button" aria-pressed={read}
            title={read ? '标为未读' : '标为已读'}
            aria-label={(read ? '标为未读 ' : '标为已读 ') + item.title}
            className={cn('gn-icon-btn gn-row-action size-7', read && 'text-[var(--ink-muted)]')}
            onClick={() => onToggleRead(item)}>
            {read ? <Circle size={13} aria-hidden /> : <Check size={14} aria-hidden />}
          </button>
        )}
        <button type="button" aria-label={(saved ? '取消收藏 ' : '收藏 ') + item.title}
          className={cn('gn-icon-btn gn-row-action size-7',
            saved && 'opacity-100 text-[var(--accent)]')}
          onClick={() => onToggleSave(item)}>
          {saved ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
        </button>
      </div>
    </div>
  )
})
