import { VirtualList } from '@/components/common/VirtualList'
import { EMPTY_VISIBLE_RANGE, RAIL_ROW_HEIGHT } from '@/components/common/virtual-list-model'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import { ListTitleText } from '@/components/common/BilingualText'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Bookmark, BookmarkCheck, Check, CheckCheck, Circle, ExternalLink, RefreshCw, Star, StarOff } from 'lucide-react'
import { RailColumn } from '@/components/common/RailColumn'
import { ReaderTabDeck } from '@/components/reader/ReaderTabDeck'
import { openReaderTabInDeck } from '@/lib/reader-tabs'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { BackendChannelPreview, SourceAdapterStatus } from '@/contracts/backend'
import type { Platform, SourceItem } from '@/contracts/glassnews'
import type { FeedGroupNode } from '@/contracts/r22'
import { formatRelativeTimeZh } from '@/lib/format'
import { cn } from '@/lib/utils'
import { getPlatformAdapter } from '@/platform'
import { getR21Bridge } from '@/platform/r21-bridge'
import { getR22Bridge } from '@/platform/r22-bridge'
import { SourceDirectoryPanel } from '@/components/settings/sections/sources/SourceDirectoryPanel'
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
import { BatchReadButtons, OrganizeActionBar } from '@/components/common/BatchTriageBar'
import { PodcastListenButton } from '@/components/audio/PodcastListenButton'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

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
  backendSyncing?: boolean
  onSyncAdapter: (adapterId: Platform) => Promise<void> | void
  onSyncFeedUrls?: (feedUrls: string[], label?: string) => Promise<{ ok: boolean; imported?: number; failed?: number }> | void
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
    ? tr('channels.million', { v0: (item.engagementScore / 10000).toFixed(1) })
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
  backendSyncing = false,
  onSyncFeedUrls,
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
  const { t } = useI18n()
  
  const scrollRef = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState(EMPTY_VISIBLE_RANGE)
  const [region, setRegion] = useState<NewsstandRegion>('all')
  const [previews, setPreviews] = useState<Record<string, BackendChannelPreview>>({})
  const [previewsLoading, setPreviewsLoading] = useState(false)
  const [previewsError, setPreviewsError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [organize, setOrganize] = useState(false)
  const [selectedUrls, setSelectedUrls] = useState<Set<string>>(new Set())
  const [pinnedReadUrl, setPinnedReadUrl] = useState<string | null>(null)
  const selectedPlatform = activeChannel?.id
  const media = activeChannel?.media
  const [nextPage,setNextPage] = useState<null | (()=>void)>(null)
  const [loadError,setLoadError] = useState('')
  const [items, setItems] = useState<SourceItem[]>([])
  const [loadingItems, setLoadingItems] = useState(false)
  const [selectedSourceUrl, setSelectedSourceUrl] = useState<string | null>(initialSourceUrl ?? null)
  const [feedGroups, setFeedGroups] = useState<FeedGroupNode[]>([])
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null)
  const [directoryOpen, setDirectoryOpen] = useState(false)
  const [folderSyncing, setFolderSyncing] = useState(false)
  const [folderReading, setFolderReading] = useState(false)

  const overviewEntries = useMemo(
    () => filterNewsstandChannels(directory, newsstandFilter, region),
    [directory, newsstandFilter, region],
  )

  useEffect(() => {
    if (mode !== 'overview') return
    const bridge = getR22Bridge()
    if (!bridge) return
    let active = true
    void bridge.feedGroups.list()
      .then((result) => {
        if (active && result && Array.isArray(result.groups)) setFeedGroups(result.groups)
      })
      .catch(() => undefined)
    return () => { active = false }
  }, [mode])

  useEffect(() => {
    if (selectedFolderId && !feedGroups.some((group) => group.id === selectedFolderId)) {
      setSelectedFolderId(null)
    }
  }, [feedGroups, selectedFolderId])

  const folderMemberMap = useMemo(() => {
    const byId = new Map(feedGroups.map((group) => [group.id, group]))
    const children = new Map<string, string[]>()
    for (const group of feedGroups) {
      if (group.parentId && byId.has(group.parentId)) {
        const list = children.get(group.parentId) ?? []
        list.push(group.id)
        children.set(group.parentId, list)
      }
    }
    const collect = (id: string, seen: Set<string>): Set<string> => {
      if (seen.has(id)) return new Set()
      seen.add(id)
      const urls = new Set<string>()
      for (const member of byId.get(id)?.members ?? []) {
        if (member.feedUrl) urls.add(member.feedUrl)
      }
      for (const childId of children.get(id) ?? []) {
        for (const url of collect(childId, seen)) urls.add(url)
      }
      return urls
    }
    const map = new Map<string, Set<string>>()
    for (const group of feedGroups) map.set(group.id, collect(group.id, new Set()))
    return map
  }, [feedGroups])

  const folderScopedEntries = useMemo(() => {
    if (!selectedFolderId) return overviewEntries
    const urls = folderMemberMap.get(selectedFolderId)
    if (!urls || urls.size === 0) return []
    return overviewEntries.filter((entry) => Boolean(entry.feedUrl && urls.has(entry.feedUrl)))
  }, [overviewEntries, selectedFolderId, folderMemberMap])

  const selectedFolder = useMemo(
    () => (selectedFolderId ? feedGroups.find((group) => group.id === selectedFolderId) ?? null : null),
    [feedGroups, selectedFolderId],
  )
  const selectedFolderUrls = useMemo(
    () => (selectedFolderId ? Array.from(folderMemberMap.get(selectedFolderId) ?? []) : []),
    [folderMemberMap, selectedFolderId],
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
    () => folderScopedEntries.flatMap((entry) => previews[entry.key]?.items ?? []).slice(0, 60),
    [folderScopedEntries, previews],
  )

  // 报摊总览：单次批量 IPC 取各频道 Top 5，禁止逐源瀑布。
  useEffect(() => {
    if (mode !== 'overview') return
    const channels = folderScopedEntries.map((entry) => ({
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
        setPreviewsError(t('channels.theLocalDataServiceIs'))
      })
      .finally(() => {
        if (active) setPreviewsLoading(false)
      })
    return () => { active = false }
  }, [
    mode, folderScopedEntries, entryKeyByTarget, adapterStatuses,
    settings.sources.networkMode, settings.sources.mutedKeywords, settings.sources.boostKeywords,
    t,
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
        if (active) { setLoadError(t('channels.channelReadFailed')); setNextPage(()=>()=>load(offset)) }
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
    t,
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

  const handleOpenItemInNewTab = useCallback(
    (item: SourceItem) => {
      openReaderTabInDeck(item)
      handleExplicitSelectItem(item)
    },
    [handleExplicitSelectItem],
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
    onToast?.(t('channels.currentChannelListMarkedAs'))
  }, [keywordFilteredItems, onToast, readState, t])

  const handleSyncFolder = useCallback(async () => {
    if (!selectedFolder || selectedFolderUrls.length === 0 || folderSyncing) return
    setFolderSyncing(true)
    try {
      await onSyncFeedUrls?.(selectedFolderUrls, selectedFolder.name)
    } finally {
      setFolderSyncing(false)
    }
  }, [folderSyncing, onSyncFeedUrls, selectedFolder, selectedFolderUrls])

  const handleMarkFolderRead = useCallback(async () => {
    if (!selectedFolder || folderReading) return
    const bridge = getR21Bridge()
    if (!bridge) {
      onToast?.(t('r22.newsstand.folderReadFailed'))
      return
    }
    setFolderReading(true)
    try {
      const res = await bridge.stats.batchMarkRead({ scope: 'channel', feedUrls: selectedFolderUrls })
      if (!res.ok) {
        onToast?.(t('r22.newsstand.folderReadFailed'))
      } else if (res.affected === 0) {
        onToast?.(t('r22.newsstand.folderReadNone', { name: selectedFolder.name }))
      } else {
        onToast?.(t('r22.newsstand.folderMarkedRead', { name: selectedFolder.name, count: res.affected }))
        await readState?.reload()
      }
    } catch {
      onToast?.(t('r22.newsstand.folderReadFailed'))
    } finally {
      setFolderReading(false)
    }
  }, [folderReading, onToast, readState, selectedFolder, selectedFolderUrls, t])

  const toggleSelectedUrl = useCallback((url: string) => {
    setSelectedUrls((prev) => {
      const next = new Set(prev)
      if (next.has(url)) next.delete(url)
      else next.add(url)
      return next
    })
  }, [])

  const selectedKeys = useMemo(
    () => Array.from(selectedUrls).map((url) => toUrlReadKey(url)).filter(Boolean),
    [selectedUrls],
  )

  const handleToggleItemRead = useCallback(    (item: SourceItem) => {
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
        {directoryOpen && (
          <div className="gn-scroll-fade mb-2 max-h-[52%] shrink-0 overflow-y-auto rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-2.5">
            <div className="mb-1.5 flex justify-end">
              <button type="button" onClick={() => setDirectoryOpen(false)}
                className="gn-meta cursor-pointer text-[var(--accent)] hover:underline">
                {t('r22.directory.close')}
              </button>
            </div>
            <SourceDirectoryPanel settings={settings} onToast={onToast} />
          </div>
        )}
        <div className="min-h-0 flex-1">
          <NewsstandOverview
            entries={folderScopedEntries}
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
            folders={feedGroups}
            selectedFolderId={selectedFolderId}
            onSelectFolder={setSelectedFolderId}
            syncingFolder={folderSyncing || backendSyncing}
            onSyncFolder={handleSyncFolder}
            markingFolderRead={folderReading}
            onMarkFolderRead={handleMarkFolderRead}
            directoryOpen={directoryOpen}
            onToggleDirectory={() => setDirectoryOpen((prev) => !prev)}
          />
        </div>
      </div>
    )
  }

  return (
    <SplitWorkspace
      collapsed={rightRailCollapsed}
      main={
        <section
          aria-label={t('channels.channelTextReadingArea')}
          className="gn-sheet flex h-full flex-col overflow-hidden"
        >
          {!activeChannel ? (
            <div className="flex h-full items-center justify-center p-8 text-center">
              <div className="max-w-md space-y-3">
                <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
                  {initialSourceUrl ? t('channels.theEntrySChannelIs') : t('channels.noPublicChannelsHaveBeen')}
                </h1>
                <p className="gn-body text-[var(--ink-muted)]">{t('channels.youCanTurnOnDomestic')}</p>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button type="button" onClick={() => onModeChange('overview')}
                    className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2.5 py-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)]">{t('channels.backToNewsstand')}</button>
                  <button type="button" onClick={onOpenSourcesSettings}
                    className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5 font-medium text-[var(--accent)]">{t('channels.openSourceManagement')}</button>
                </div>
              </div>
            </div>
          ) : selectedSource ? (
            <ReaderTabDeck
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
                    ? t('channels.loading', { label: activeChannel.label })
                    : missingTarget
                      ? loadError || t('channels.thisEntryIsNotIn')
                      : keyword
                        ? t('channels.hasNoMatchingEntriesFor', { label: activeChannel.label, v1: query.trim() })
                        : t('channels.thereIsNoLocalCache', { label: activeChannel.label })}
                </h1>
                <p className="gn-body text-[var(--ink-muted)]">
                  {missingTarget && !loadingItems && !loadError
                    ? t('channels.mayHaveBeenRemovedFrom')
                    : activeStatus?.lastError
                      ? t('channels.theLatestSyncFailed', { lastError: activeStatus.lastError })
                      : t('channels.youCanRefreshTheSource')}
                </p>
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button type="button" onClick={() => onModeChange('overview')}
                    className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2.5 py-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)]">{t('channels.backToNewsstand')}</button>
                  <button type="button" disabled={syncingThis} onClick={() => void onRefreshChannel(activeChannel)}
                    className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5 font-medium text-[var(--accent)] disabled:opacity-60">
                    {syncingThis ? t('channels.refreshing') : activeChannel.feedUrl ? t('channels.refreshThisSubscription') : t('channels.refreshTheSource')}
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
          ariaLabel={t('channels.channelArticleList')}
          bodyClassName="gn-channel-list"
          header={
            <div className="flex w-full flex-col gap-1.5">
              <div className="flex items-center gap-1.5">
                <button type="button" aria-label={t('channels.returnToNewsstandOverview')} title={t('channels.returnToNewsstandOverview')}
                  onClick={() => onModeChange('overview')} className="gn-icon-btn size-6 shrink-0">
                  <ArrowLeft size={13} aria-hidden />
                </button>
                <span className="gn-caption min-w-0 truncate font-semibold text-[var(--ink)]">
                  {activeChannel?.label ?? t('common.channel')}
                </span>
                <span className="gn-meta shrink-0 font-medium tabular-nums text-[var(--ink-subtle)]">
                  ({visibleItems.length})
                </span>
                {activeChannel && (
                  <span className="ml-auto flex shrink-0 items-center gap-0.5">
                    <button type="button" aria-pressed={pinned}
                      aria-label={pinned ? t('common.unpin2', { label: activeChannel.label }) : t('channels.pin', { label: activeChannel.label })}
                      title={pinned ? t('common.unpin') : t('channels.pinToFrequentlyUsed')}
                      onClick={() => onTogglePinChannel(activeChannel)}
                      className={cn('gn-icon-btn size-6', pinned && 'text-[var(--accent)]')}>
                      {pinned ? <Star size={13} /> : <StarOff size={13} />}
                    </button>
                    <button type="button" aria-label={t('channels.refresh', { label: activeChannel.label })}
                      title={activeChannel.feedUrl ? t('channels.refreshThisRssFeed') : t('channels.refreshTheSource')}
                      disabled={syncingThis} onClick={() => void onRefreshChannel(activeChannel)}
                      className="gn-icon-btn size-6">
                      <RefreshCw size={13} className={syncingThis ? 'animate-spin' : undefined} />
                    </button>
                  </span>
                )}
              </div>
              <input type="search" aria-label={t('channels.quickFilterOfKeywordsIn')} placeholder={t('channels.quickFilterWithinTheChannel')} value={query}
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
                  >{t('channels.viewOnlyUnread')}{unreadItemCount > 0 ? ` (${unreadItemCount})` : ''}
                  </button>
                  <button
                    type="button"
                    disabled={unreadItemCount === 0}
                    onClick={handleMarkAllRead}
                    className="gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] px-2 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--surface-tint)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <CheckCheck size={13} aria-hidden />{t('channels.allMarkedAsRead')}</button>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <BatchReadButtons
                  keys={keywordFilteredItems.map((item) => toUrlReadKey(item.url)).filter(Boolean)}
                  onToast={onToast}
                  onDone={() => setPinnedReadUrl(null)}
                />
                <button
                  type="button"
                  aria-pressed={organize}
                  onClick={() => {
                    setOrganize((prev) => !prev)
                    setSelectedUrls(new Set())
                  }}
                  className={cn(
                    'gn-meta cursor-pointer rounded-[var(--r-sm)] border px-2 py-0.5 transition-colors',
                    organize
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                      : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                  )}
                >{organize ? t('r21.batch.exitOrganize') : t('r21.batch.organize')}</button>
              </div>
              {organize && (
                <OrganizeActionBar
                  selectedKeys={selectedKeys}
                  onToast={onToast}
                  onDone={() => setSelectedUrls(new Set())}
                />
              )}
            </div>
          }
          footer={activeStatus?.lastError && (
            <p className="gn-meta truncate text-[var(--vermilion)]" title={activeStatus.lastError}>{activeStatus.lastError}</p>
          )}
        >
          {nextPage && <button disabled={loadingItems} onClick={nextPage} aria-live="polite">{loadError ? loadError+t('channels.tryAgain') : t('channels.loadMore')}</button>}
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
                ? t('channels.allMessagesInTheCurrent')
                : keyword
                  ? t('channels.thereIsNoMatchingQuick')
                  : t('channels.thereAreCurrentlyNoEntries')}
            </p>
          ) : (
            <VirtualList items={visibleItems} getKey={getKey} scrollRef={scrollRef}
              estimateItemHeight={RAIL_ROW_HEIGHT} enabled={!rightRailCollapsed} onVisibleRangeChange={setRange}
              selectedIndex={visibleItems.findIndex((item) => item.url === selectedSource?.url)}
              renderRow={(item, index) => (
                <ChannelRow item={item} index={index} settings={settings}
                  active={selectedSource?.url === item.url} saved={savedUrls.has(item.url)}
                  read={isItemRead(item)}
                  organize={organize} selected={selectedUrls.has(item.url)}
                  onToggleSelect={() => toggleSelectedUrl(item.url)}
                  onSelect={handleExplicitSelectItem} onOpenInNewTab={handleOpenItemInNewTab} onToggleSave={onToggleSaveArticle}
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
  item, index, settings, active, saved, read = false, organize = false, selected = false, onToggleSelect, onSelect, onOpenInNewTab, onToggleSave, onToggleRead,
}: {
  item: SourceItem
  index: number
  settings: SettingsV1
  active: boolean
  saved: boolean
  read?: boolean
  organize?: boolean
  selected?: boolean
  onToggleSelect?: () => void
  onSelect: (item: SourceItem) => void
  onOpenInNewTab?: (item: SourceItem) => void
  onToggleSave: (item: SourceItem) => void
  onToggleRead?: (item: SourceItem) => void
}) {
  const { t } = useI18n()
  
  const rank = item.sourceRank && item.sourceRank > 0 ? item.sourceRank : index + 1
  const heat = heatLabel(item)
  const markers = [
    item.region === 'en' ? t('common.foreignLanguage') : '',
    item.articleCached ? t('channels.fullText') : '',
  ].filter(Boolean).join(' · ')
  return (
    <div className="group relative" data-read={read ? 'true' : undefined}>
      <button type="button" aria-current={active ? 'true' : undefined}
        className={cn('gn-feed-row', onToggleRead ? 'pr-24' : 'pr-16', read && 'gn-feed-row-read')}
        onClick={(event) => {
          if (onOpenInNewTab && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            onOpenInNewTab(item)
            return
          }
          onSelect(item)
        }}
        onAuxClick={(event) => {
          if (event.button === 1 && onOpenInNewTab) {
            event.preventDefault()
            onOpenInNewTab(item)
          }
        }}>
        <ListTitleText text={item.title} settings={settings} />
        <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]">
          {String(rank).padStart(2, '0')} · {formatRelativeTimeZh(item.publishedAt)}
          {heat ? ` · ${heat}` : ''}
          {markers ? ` · ${markers}` : ''}
        </span>
      </button>
      <div className="absolute top-2 right-2 flex items-center gap-0.5">
        {organize && (
          <input
            type="checkbox"
            checked={selected}
            aria-label={`${t('r21.batch.selected', { count: 1 })} ${item.title}`}
            onChange={() => onToggleSelect?.()}
            className="mr-0.5 cursor-pointer"
          />
        )}
        {item.audioUrl && !organize && (
          <PodcastListenButton
            audioUrl={item.audioUrl}
            title={item.title}
            durationSec={item.audioDurationSec}
            iconOnly
            className="size-7 justify-center px-0"
          />
        )}
        {onOpenInNewTab && (
          <button type="button"
            title={t('r20.tabs.openNew')}
            aria-label={`${t('r20.tabs.openNew')} ${item.title}`}
            className="gn-icon-btn gn-row-action size-7 text-[var(--ink-subtle)]"
            onClick={() => onOpenInNewTab(item)}>
            <ExternalLink size={13} aria-hidden />
          </button>
        )}
        {onToggleRead && (
          <button type="button" aria-pressed={read}
            title={read ? t('channels.markAsUnread') : t('modals.markAsRead')}
            aria-label={(read ? t('channels.markAsUnread2') : t('channels.markAsRead')) + item.title}
            className={cn('gn-icon-btn gn-row-action size-7', read && 'text-[var(--ink-muted)]')}
            onClick={() => onToggleRead(item)}>
            {read ? <Circle size={13} aria-hidden /> : <Check size={14} aria-hidden />}
          </button>
        )}
        <button type="button" aria-label={(saved ? t('channels.cancelFavorites') : t('channels.collect')) + item.title}
          className={cn('gn-icon-btn gn-row-action size-7',
            saved && 'opacity-100 text-[var(--accent)]')}
          onClick={() => onToggleSave(item)}>
          {saved ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
        </button>
      </div>
    </div>
  )
})
