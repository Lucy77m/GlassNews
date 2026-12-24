import { renderReadFilter, renderChannelHeader, renderChannelStatus } from './channel-controls'
import { VirtualList } from '@/components/common/VirtualList'
import { RAIL_ROW_HEIGHT } from '@/components/common/virtual-list-model'
import { RailColumn } from '@/components/common/RailColumn'
import { ReaderTabDeck } from '@/components/reader/ReaderTabDeck'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import { cn } from '@/lib/utils'
import { SourceDirectoryPanel } from '@/components/settings/sections/sources/SourceDirectoryPanel'
import { toUrlReadKey } from '@/lib/read-state-keys'
import { NewsstandOverview } from './NewsstandOverview'
import { BatchReadButtons, OrganizeActionBar } from '@/components/common/BatchTriageBar'
import { getKey } from './channel-labels'
import { type ChannelsViewProps } from './channel-types'
import { ChannelRow } from './ChannelRow'

import { useChannelOverview } from './useChannelOverview'
import { useChannelFeed } from './useChannelFeed'


function ChannelsNewsstandPane({ model, feed }: {
  model: ReturnType<typeof useChannelOverview>
  feed: ReturnType<typeof useChannelFeed>
}) {
  const {
    previewsError,
    directoryOpen,
    setDirectoryOpen,
    t,
    settings,
    onToast,
    folderScopedEntries,
    previews,
    previewsLoading,
    newsstandFilter,
    onNewsstandFilterChange,
    region,
    setRegion,
    directory,
    pinnedChannelKeys,
    syncingChannelKey,
    onTogglePinChannel,
    onRefreshChannel,
    onSelectChannel,
    onOpenSourcesSettings,
    feedGroups,
    selectedFolderId,
    setSelectedFolderId,
    folderSyncing,
    backendSyncing,
    folderReading,
  } = model
  const { handleSyncFolder, handleMarkFolderRead } = feed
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
          totalSources={model.totalSources}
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

type ChannelPaneProps = {
  model: ReturnType<typeof useChannelOverview>
  feed: ReturnType<typeof useChannelFeed>
}

function ChannelReaderMain({ model, feed }: ChannelPaneProps) {
  const {
    onModeChange,
    settings,
    webViewSuppressed,
    activeChannel,
    initialSourceUrl,
    savedUrls,
    onRefreshChannel,
    onToggleSaveArticle,
    onOpenAiDeskForSource,
    onOpenSourcesSettings,
    onOpenTranslationSettings,
    onToast,
    t,
    query,
    loadError,
    items,
    loadingItems,
  } = model
  const {
    keyword,
    activeStatus,
    syncingThis,
    selectedSource,
    missingTarget,
  } = feed
  return (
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
        renderChannelStatus({ loadingItems, t, activeChannel, missingTarget, loadError, keyword, query, activeStatus, onModeChange, syncingThis, onRefreshChannel })
      )}
    </section>
  )
}

function ChannelRailRows({ model, feed }: ChannelPaneProps) {
  const {
    settings,
    rightRailCollapsed,
    savedUrls,
    onToggleSaveArticle,
    readState,
    t,
    scrollRef,
    setRange,
    unreadOnly,
    organize,
    selectedUrls,
    items,
    loadingItems,
  } = model
  const {
    keyword,
    isItemRead,
    visibleItems,
    selectedSource,
    handleExplicitSelectItem,
    handleOpenItemInNewTab,
    toggleSelectedUrl,
    handleToggleItemRead,
  } = feed
  return (
    <>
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
    </>
  )
}

function ChannelSourceRail({ model, feed }: ChannelPaneProps) {
  const {
    onModeChange,
    activeChannel,
    onRefreshChannel,
    onTogglePinChannel,
    onToast,
    readState,
    t,
    scrollRef,
    query,
    setQuery,
    unreadOnly,
    organize,
    setOrganize,
    setSelectedUrls,
    setPinnedReadUrl,
    nextPage,
    loadError,
    loadingItems,
  } = model
  const {
    keywordFilteredItems,
    unreadItemCount,
    visibleItems,
    activeStatus,
    syncingThis,
    pinned,
    handleToggleUnreadOnly,
    handleMarkAllRead,
    selectedKeys,
  } = feed
  return (
    <RailColumn
      scrollRef={scrollRef}
      ariaLabel={t('channels.channelArticleList')}
      bodyClassName="gn-channel-list"
      header={
        <div className="flex w-full flex-col gap-1.5">
          {renderChannelHeader({ t, onModeChange, activeChannel, visibleItems, pinned, onTogglePinChannel, syncingThis, onRefreshChannel })}
          <input type="search" aria-label={t('channels.quickFilterOfKeywordsIn')} placeholder={t('channels.quickFilterWithinTheChannel')} value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="gn-meta h-7 w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-2" />
          {renderReadFilter({ readState, unreadOnly, handleToggleUnreadOnly, t, unreadItemCount, handleMarkAllRead })}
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
      <ChannelRailRows model={model} feed={feed} />
      {nextPage && (
        <div data-channel-paging="" className="space-y-2 px-3 py-3">
          {loadError && <p role="alert" className="gn-meta break-words text-[var(--vermilion)]">{loadError}</p>}
          <button type="button" disabled={loadingItems} onClick={nextPage}
            className="gn-meta w-full cursor-pointer rounded-[var(--r-sm)] border border-[var(--rule)] px-3 py-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:cursor-wait disabled:opacity-50">
            {loadError ? t('common.retry') : t('channels.loadMore')}
          </button>
        </div>
      )}
    </RailColumn>
  )
}

export function ChannelsView(props: ChannelsViewProps) {
  const model = useChannelOverview(props)
  const feed = useChannelFeed(model)
  if (model.mode === 'overview') return <ChannelsNewsstandPane model={model} feed={feed} />
  return (
    <SplitWorkspace collapsed={model.rightRailCollapsed}
      main={<ChannelReaderMain model={model} feed={feed} />}
      rail={<ChannelSourceRail model={model} feed={feed} />} />
  )
}
