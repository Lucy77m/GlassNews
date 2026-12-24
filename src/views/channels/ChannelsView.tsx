import { ChannelHeader, ChannelStatus } from './channel-controls'
import { ChannelRailControls } from './ChannelRailControls'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ListState, PaneState, StateLine } from '@/components/common/PaneState'
import { VirtualList } from '@/components/common/VirtualList'
import { RAIL_ROW_HEIGHT } from '@/components/common/virtual-list-model'
import { RailColumn } from '@/components/common/RailColumn'
import { ReaderTabDeck } from '@/components/reader/ReaderTabDeck'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import { SourceDirectoryPanel } from '@/components/settings/sections/sources/SourceDirectoryPanel'
import { NewsstandOverview } from './NewsstandOverview'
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
      {directoryOpen && (
        <div className="mb-2 max-h-[52%] shrink-0 overflow-y-auto rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-2.5">
          <div className="mb-1.5 flex justify-end">
            <EditorialButton variant="ghost" onClick={() => setDirectoryOpen(false)}>{t('r22.directory.close')}</EditorialButton>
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
          error={previewsError}
          onRetry={model.retryPreviews}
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
    onModeChange, settings, webViewSuppressed, activeChannel, initialSourceUrl, savedUrls,
    onRefreshChannel, onToggleSaveArticle, onOpenAiDeskForSource, onOpenSourcesSettings,
    onOpenTranslationSettings, onToast, t, query, setQuery, setUnreadOnly, unreadOnly, loadError, items, loadingItems, nextPage,
  } = model
  const { keyword, activeStatus, syncingThis, selectedSource, missingTarget } = feed
  const backToNewsstand = () => onModeChange('overview')
  return (
    <section
      aria-label={t('channels.channelTextReadingArea')}
      className="gn-sheet flex h-full flex-col overflow-hidden"
    >
      {!activeChannel ? (
        <PaneState kind="empty"
          title={initialSourceUrl ? t('channels.theEntrySChannelIs') : t('channels.noPublicChannelsHaveBeen')}
          action={<>
            <EditorialButton variant="primary" size="md" onClick={onOpenSourcesSettings}>{t('channels.openSourceManagement')}</EditorialButton>
            <EditorialButton size="md" onClick={backToNewsstand}>{t('channels.backToNewsstand')}</EditorialButton>
          </>}>
          {t('channels.youCanTurnOnDomestic')}
        </PaneState>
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
        <ChannelStatus activeChannel={activeChannel} status={activeStatus} loading={loadingItems} syncing={syncingThis}
          missingTarget={missingTarget} loadError={loadError} keyword={keyword && query.trim()} unreadOnly={unreadOnly}
          hasItems={items.length > 0} onBack={backToNewsstand} onRefresh={() => void onRefreshChannel(activeChannel)}
          onRetryRead={nextPage ?? undefined} onClearKeyword={() => setQuery('')} onShowAll={() => setUnreadOnly(false)} />
      )}
    </section>
  )
}

function ChannelRailRows({ model, feed }: ChannelPaneProps) {
  const {
    settings, rightRailCollapsed, savedUrls, onToggleSaveArticle, readState, t, scrollRef, setRange,
    unreadOnly, setUnreadOnly, setQuery, organize, selectedUrls, items, loadingItems, loadError,
  } = model
  const {
    keyword, isItemRead, visibleItems, selectedSource, handleExplicitSelectItem, handleOpenItemInNewTab,
    toggleSelectedUrl, handleToggleItemRead,
  } = feed
  if (visibleItems.length === 0) {
    if (loadError) return null
    if (loadingItems) return <ListState kind="loading" title={t('common.loading')} />
    if (items.length && keyword) {
      return <ListState kind="empty" title={t('channels.thereIsNoMatchingQuick')}
        action={<EditorialButton onClick={() => setQuery('')}>{t('pulse.clearFilters')}</EditorialButton>} />
    }
    if (items.length && unreadOnly) {
      return <ListState kind="empty" title={t('channels.allMessagesInTheCurrent')}
        action={<EditorialButton onClick={() => setUnreadOnly(false)}>{t('r31.channels.showAll')}</EditorialButton>} />
    }
    return <ListState kind="empty" title={t('channels.thereAreCurrentlyNoEntries')} />
  }
  return (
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
  )
}

function ChannelSourceRail({ model, feed }: ChannelPaneProps) {
  const { onModeChange, activeChannel, onRefreshChannel, onTogglePinChannel, t, scrollRef, nextPage, loadError, loadingItems, items } = model
  const { visibleItems, activeStatus, syncingThis, pinned } = feed
  const refresh = () => { if (activeChannel) void onRefreshChannel(activeChannel) }
  return (
    <RailColumn
      scrollRef={scrollRef}
      ariaLabel={t('channels.channelArticleList')}
      header={
        <div className="flex w-full flex-col gap-2">
          <ChannelHeader activeChannel={activeChannel} count={visibleItems.length} pinned={pinned} syncing={syncingThis}
            onModeChange={onModeChange} onTogglePin={onTogglePinChannel} onRefresh={refresh} />
          <ChannelRailControls model={model} feed={feed} />
        </div>
      }
      footer={activeStatus?.lastError && items.length > 0 && (
        <div title={activeStatus.lastError}>
          <StateLine kind="stale" title={t('channels.theLatestSyncFailed2')}
            action={<EditorialButton disabled={syncingThis} onClick={refresh}>{t('common.retry')}</EditorialButton>}>
            {t('r31.channels.syncFailedCached')}
          </StateLine>
        </div>
      )}
    >
      <ChannelRailRows model={model} feed={feed} />
      {nextPage && (
        <div data-channel-paging="" className="space-y-2 py-3 text-center">
          {loadError && <p role="alert" className="gn-meta break-words text-[var(--vermilion)]">{loadError}</p>}
          <EditorialButton disabled={loadingItems} onClick={nextPage}>
            {loadError ? t('common.retry') : t('channels.loadMore')}
          </EditorialButton>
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
