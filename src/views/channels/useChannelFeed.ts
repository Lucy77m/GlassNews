import { EMPTY_VISIBLE_RANGE } from '@/components/common/virtual-list-model'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import { useCallback, useEffect, useMemo } from 'react'
import { openReaderTabInDeck, replaceReaderTabInDeck } from '@/lib/reader-tabs'
import type { SourceItem } from '@/contracts/glassnews'
import { getPlatformAdapter } from '@/platform'
import { getR21Bridge } from '@/platform/r21-bridge'
import { filterUnreadWithPinnedActive, toUrlReadKey } from '@/lib/read-state-keys'
import { useListKeyboardNav } from '@/lib/use-list-keyboard-nav'
import { resolveChannelArticle } from '@/lib/channel-directory'
import { getTitle } from './channel-labels'

import type { useChannelOverview } from './useChannelOverview'

export function useChannelFeed(model: ReturnType<typeof useChannelOverview>) {
  const {
    mode,
    pinnedChannelKeys,
    adapterStatuses,
    settings,
    rightRailCollapsed,
    webViewSuppressed,
    activeChannel,
    initialSourceUrl,
    syncingAdapterId,
    syncingChannelKey,
    onSyncFeedUrls,
    onToggleSaveArticle,
    onToast,
    readState,
    t,
    scrollRef,
    range,
    setRange,
    query,
    setQuery,
    unreadOnly,
    setUnreadOnly,
    selectedUrls,
    setSelectedUrls,
    pinnedReadUrl,
    setPinnedReadUrl,
    selectedPlatform,
    media,
    setNextPage,
    setLoadError,
    items,
    setItems,
    setLoadingItems,
    selectedSourceUrl,
    setSelectedSourceUrl,
    folderSyncing,
    setFolderSyncing,
    folderReading,
    setFolderReading,
    selectedFolder,
    selectedFolderUrls,
  } = model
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
    setRange, setSelectedSourceUrl, setQuery, setPinnedReadUrl, scrollRef,
    setItems, setNextPage, setLoadError, setLoadingItems,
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
      replaceReaderTabInDeck(item)
      setSelectedSourceUrl(item.url)
      readState?.markSourceRead(item)
      if (unreadOnly) setPinnedReadUrl(item.url)
    },
    [setSelectedSourceUrl, setPinnedReadUrl, readState, unreadOnly],
  )

  const handleOpenItemInNewTab = useCallback(
    (item: SourceItem) => {
      const result = openReaderTabInDeck(item)
      if (result.replacedId) onToast?.(t('r20.tabs.maxReached'), 'warning')
      handleExplicitSelectItem(item)
    },
    [handleExplicitSelectItem, onToast, t],
  )

  const handleToggleUnreadOnly = useCallback(() => {
    const next = !unreadOnly
    const current = keywordFilteredItems.find((item) => item.url === selectedSourceUrl) ?? keywordFilteredItems[0]
    setPinnedReadUrl(next && current && isItemRead(current) ? current.url : null)
    setUnreadOnly(next)
  }, [setPinnedReadUrl, setUnreadOnly, isItemRead, keywordFilteredItems, selectedSourceUrl, unreadOnly])

  const handleMarkAllRead = useCallback(() => {
    if (!readState) return
    const keys = keywordFilteredItems.map((item) => toUrlReadKey(item.url)).filter(Boolean)
    readState.markManyRead(keys)
    setPinnedReadUrl(null)
    onToast?.(t('channels.currentChannelListMarkedAs'), 'success')
  }, [setPinnedReadUrl, keywordFilteredItems, onToast, readState, t])

  const handleSyncFolder = useCallback(async () => {
    if (!selectedFolder || selectedFolderUrls.length === 0 || folderSyncing) return
    setFolderSyncing(true)
    try {
      await onSyncFeedUrls?.(selectedFolderUrls, selectedFolder.name)
    } finally {
      setFolderSyncing(false)
    }
  }, [setFolderSyncing, folderSyncing, onSyncFeedUrls, selectedFolder, selectedFolderUrls])

  const handleMarkFolderRead = useCallback(async () => {
    if (!selectedFolder || folderReading) return
    const bridge = getR21Bridge()
    if (!bridge) {
      onToast?.(t('r22.newsstand.folderReadFailed'), 'error')
      return
    }
    setFolderReading(true)
    try {
      const res = await bridge.stats.batchMarkRead({ scope: 'channel', feedUrls: selectedFolderUrls })
      if (!res.ok) {
        onToast?.(t('r22.newsstand.folderReadFailed'), 'error')
      } else if (res.affected === 0) {
        onToast?.(t('r22.newsstand.folderReadNone', { name: selectedFolder.name }), 'warning')
      } else {
        onToast?.(t('r22.newsstand.folderMarkedRead', { name: selectedFolder.name, count: res.affected }), 'success')
        await readState?.reload()
      }
    } catch {
      onToast?.(t('r22.newsstand.folderReadFailed'), 'error')
    } finally {
      setFolderReading(false)
    }
  }, [setFolderReading, folderReading, onToast, readState, selectedFolder, selectedFolderUrls, t])

  const toggleSelectedUrl = useCallback((url: string) => {
    setSelectedUrls((prev) => {
      const next = new Set(prev)
      if (next.has(url)) next.delete(url)
      else next.add(url)
      return next
    })
  }, [setSelectedUrls, ])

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
    [setPinnedReadUrl, pinnedReadUrl, readState, selectedSource?.url, unreadOnly],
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

  return {
    keyword,
    keywordFilteredItems,
    isItemRead,
    unreadItemCount,
    visibleItems,
    activeStatus,
    syncingThis,
    selectedSource,
    missingTarget,
    pinned,
    handleExplicitSelectItem,
    handleOpenItemInNewTab,
    handleToggleUnreadOnly,
    handleMarkAllRead,
    handleSyncFolder,
    handleMarkFolderRead,
    toggleSelectedUrl,
    selectedKeys,
    handleToggleItemRead,
  }
}
