import { EMPTY_VISIBLE_RANGE } from '@/components/common/virtual-list-model'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { BackendChannelPreview } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import type { FeedGroupNode } from '@/contracts/r22'
import { getPlatformAdapter } from '@/platform'
import { getR22Bridge } from '@/platform/r22-bridge'
import { enabledNewsstandEntries, filterNewsstandChannels, type NewsstandRegion } from '@/lib/channel-directory'
import { useI18n } from '@/i18n/useI18n'
import { getTitle, previewKey } from './channel-labels'
import { type ChannelsViewProps } from './channel-types'

export function useChannelOverview({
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
  const [previewsAttempt, setPreviewsAttempt] = useState(0)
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
      setPreviewsLoading(false)
      setPreviewsError(null)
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
    previewsAttempt, t,
  ])

  useVisibleTitleTranslation(previewItems, { start: 0, end: previewItems.length }, settings, getTitle,
    mode === 'overview' && !webViewSuppressed)

  return {
    mode,
    onModeChange,
    directory,
    totalSources: enabledNewsstandEntries(directory).length,
    newsstandFilter,
    onNewsstandFilterChange,
    pinnedChannelKeys,
    adapterStatuses,
    settings,
    rightRailCollapsed,
    webViewSuppressed,
    activeChannel,
    initialSourceUrl,
    savedUrls,
    syncingAdapterId,
    syncingChannelKey,
    backendSyncing,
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
    t,
    scrollRef,
    range,
    setRange,
    region,
    setRegion,
    previews,
    previewsLoading,
    previewsError,
    retryPreviews: () => setPreviewsAttempt((attempt) => attempt + 1),
    query,
    setQuery,
    unreadOnly,
    setUnreadOnly,
    organize,
    setOrganize,
    selectedUrls,
    setSelectedUrls,
    pinnedReadUrl,
    setPinnedReadUrl,
    selectedPlatform,
    media,
    nextPage,
    setNextPage,
    loadError,
    setLoadError,
    items,
    setItems,
    loadingItems,
    setLoadingItems,
    selectedSourceUrl,
    setSelectedSourceUrl,
    feedGroups,
    selectedFolderId,
    setSelectedFolderId,
    directoryOpen,
    setDirectoryOpen,
    folderSyncing,
    setFolderSyncing,
    folderReading,
    setFolderReading,
    folderScopedEntries,
    selectedFolder,
    selectedFolderUrls,
  }
}
