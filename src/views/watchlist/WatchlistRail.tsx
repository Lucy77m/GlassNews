import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField, TextField } from '@/components/common/Field'
import { FilterChip } from '@/components/common/FilterChip'
import { ListState } from '@/components/common/PaneState'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { RailColumn } from '@/components/common/RailColumn'
import { VirtualList } from '@/components/common/VirtualList'
import { RAIL_ROW_HEIGHT } from '@/components/common/virtual-list-model'
import { ReadingStatsCard } from '@/components/watchlist/ReadingStatsCard'
import { isWindowsEditorialMenu } from '@/lib/editorial-context-menu'
import { openEditorialReaderTab } from '@/lib/editorial-workspace'
import { replaceReaderTabInDeck } from '@/lib/reader-tabs'
import { savedToSourceItem } from './watchlist-rows-model'
import type { TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem } from '@/contracts/workspace'
import { useI18n } from '@/i18n/useI18n'
import { HighlightsRail } from './HighlightsRail'
import { LocalDocsRail } from './LocalDocsRail'
import { TrackedRow, SavedRow } from './WatchlistRows'
import type { SavedFilter, TopicFilter, WatchlistRailProps } from './watchlist-rail-types'

export type { SavedFilter, TopicFilter } from './watchlist-rail-types'

const getTopicKey = (item: TopicCluster) => item.id
const getSavedKey = (item: SavedArticleItem) => item.id

function LocalDocsRailSlot({ model }: { model?: import('./LocalDocsRail').LocalDocsRailModel }) {
  const { t } = useI18n()
  if (model) return <LocalDocsRail {...model} />
  return <p className="gn-ui px-2.5 py-3 text-[var(--ink-muted)]">{t('r34.localDocs.railHint')}</p>
}

export function WatchlistRail({
  scrollRef,
  railTitle,
  tab,
  hasMoreClusters,
  onLoadMoreClusters,
  loadingMore,
  setLoadingMore,
  highlightsState,
  topicFilter,
  setTopicFilter,
  filteredTracked,
  activeTopic,
  settings,
  trackings,
  unreadCountByTopic,
  setSelectedTopicId,
  rightRailCollapsed,
  setRange,
  savedSearch,
  setSavedSearch,
  savedFilter,
  setSavedFilter,
  savedSubView = 'saved',
  setSavedSubView,
  localDocsRail,
  onOpenTracks,
  allSavedTags,
  selectedTag,
  setSelectedTag,
  filteredSaved,
  activeSaved,
  isSavedItemRead,
  onToggleSaveArticle,
  setSelectedSavedUrl,
  readState,
  onMarkArticleRead,
}: WatchlistRailProps) {
  const { t } = useI18n()
  const renderTopicFilter = () => (
    <div className="space-y-3">
      <div role="group" aria-label={t('watchlist.filterByTopicsOfConcern')} className="flex flex-wrap gap-1">
        {([
          ['all', t('common.all')],
          ['pinned', t('pulse.focus')],
          ['unread', t('watchlist.thereIsAnUpdate')],
          ['archived', t('watchlist.archived')],
        ] as const).map(([value, label]) => (
          <FilterChip key={value} pressed={topicFilter === value} onClick={() => setTopicFilter(value)}>{label}</FilterChip>
        ))}
      </div>

      {filteredTracked.length === 0 ? (
        <ListState kind="empty" title={t(topicFilter === 'all' ? 'r31.watchlist.railEmpty' : 'watchlist.thereAreCurrentlyNoTopics')}
          action={topicFilter !== 'all' && <EditorialButton onClick={() => setTopicFilter('all')}>{t('pulse.clearFilters')}</EditorialButton>} />
      ) : (
        <VirtualList
          items={filteredTracked}
          getKey={getTopicKey}
          scrollRef={scrollRef}
          estimateItemHeight={RAIL_ROW_HEIGHT}
          enabled={!rightRailCollapsed}
          onVisibleRangeChange={setRange}
          selectedIndex={filteredTracked.findIndex((item) => item.id === activeTopic?.id)}
          renderRow={(cluster) => (
            <TrackedRow
              cluster={cluster}
              active={activeTopic?.id === cluster.id}
              settings={settings}
              pinned={Boolean(trackings[cluster.id]?.pinned)}
              unread={unreadCountByTopic[cluster.id] ?? 0}
              onSelect={setSelectedTopicId}
            />
          )}
        />
      )}
    </div>
  )

  const savedFiltered = Boolean(savedSearch.trim()) || savedFilter !== 'all' || selectedTag !== 'all'
  const clearSavedFilters = () => {
    setSavedSearch('')
    setSavedFilter('all')
    setSelectedTag('all')
  }
  const renderSavedFilters = () => (
    <>
      <TextField type="search" labelHidden label={t('watchlist.searchForFavoriteArticles')}
        placeholder={t('watchlist.searchForCollectionTitlesTags')} value={savedSearch} onChange={setSavedSearch} />
      <div className="flex flex-wrap items-center gap-1">
        <div role="group" aria-label={t('watchlist.filterCollectionArticles')} className="contents">
          {([
            ['all', t('common.all')],
            ['unread', t('watchlist.unread')],
            ['read', t('modals.read')],
          ] as const).map(([value, label]) => (
            <FilterChip key={value} pressed={savedFilter === value} onClick={() => setSavedFilter(value)}>{label}</FilterChip>
          ))}
        </div>
        {allSavedTags.length > 0 && (
          <SelectField size="sm" labelHidden label={t('watchlist.filterByFavoriteTags')} className="min-w-0 flex-[1_1_5rem]"
            value={selectedTag} onChange={setSelectedTag}
            options={[{ value: 'all', label: t('watchlist.allTags') }, ...allSavedTags.map((tag) => ({ value: tag, label: '#' + tag }))]} />
        )}
      </div>
    </>
  )

  const renderSavedList = () => (
    filteredSaved.length === 0 ? (
      <ListState kind="empty" title={t(savedFiltered ? 'watchlist.thereAreNoCollectionArticles' : 'r31.watchlist.railEmpty')}
        action={savedFiltered && <EditorialButton onClick={clearSavedFilters}>{t('pulse.clearFilters')}</EditorialButton>} />
    ) : (
      <VirtualList
        items={filteredSaved}
        getKey={getSavedKey}
        scrollRef={scrollRef}
        estimateItemHeight={RAIL_ROW_HEIGHT}
        enabled={!rightRailCollapsed}
        onVisibleRangeChange={setRange}
        selectedIndex={filteredSaved.findIndex((item) => item.url === activeSaved?.url)}
        renderRow={(item) => (
          <SavedRow
            item={item}
            active={activeSaved?.url === item.url}
            isRead={isSavedItemRead(item)}
            settings={settings}
            onSelect={(url) => {
              if (isWindowsEditorialMenu()) replaceReaderTabInDeck(savedToSourceItem(item))
              setSelectedSavedUrl(url)
              readState?.markSourceRead(item)
              onMarkArticleRead(url)
            }}
            onOpenInNewTab={isWindowsEditorialMenu() ? (source) => {
              openEditorialReaderTab(source)
              setSelectedSavedUrl(source.url)
              readState?.markSourceRead(source)
              onMarkArticleRead(source.url)
            } : undefined}
            onRemove={onToggleSaveArticle}
          />
        )}
      />
    )
  )

  return (
        <RailColumn
          scrollRef={scrollRef}
          ariaLabel={t('watchlist.followAndFavoriteList')}
          header={
            <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
              {tab === 'saved' && setSavedSubView
                ? <SegmentedControl compact ariaLabel={t('r23.history.title')} value={savedSubView} onChange={setSavedSubView}
                  options={[
                    { value: 'saved', label: t('r23.history.subTabSaved') },
                    { value: 'local', label: t('r34.localDocs.subTab') },
                    { value: 'history', label: t('r23.history.subTabHistory') },
                  ]} />
                : <span className="gn-ui min-w-0 truncate font-semibold text-[var(--ink)]">{railTitle}</span>}
              {onOpenTracks && <EditorialButton variant="ghost" className="ml-auto shrink-0" onClick={onOpenTracks}>{t('pulse.r16.tracks')}</EditorialButton>}
            </div>
          }
          footer={tab === 'topics' && hasMoreClusters && onLoadMoreClusters ? (
            <EditorialButton className="w-full justify-center" disabled={loadingMore} onClick={() => {
              if (loadingMore) return
              setLoadingMore(true)
              void onLoadMoreClusters().finally(() => setLoadingMore(false))
            }}>
              {loadingMore ? t('pulse.loadingMoreTopics') : t('pulse.loadMoreTopics')}
            </EditorialButton>
          ) : undefined}
        >
          {tab === 'highlights' ? (
            <HighlightsRail state={highlightsState} />
          ) : tab === 'topics' ? (
            renderTopicFilter()
          ) : (
            <div className="space-y-2.5">
              {savedSubView === 'history' ? (
                <p className="gn-ui px-2.5 py-3 text-[var(--ink-muted)]">{t('r23.history.railHint')}</p>
              ) : savedSubView === 'local' ? (
                <LocalDocsRailSlot model={localDocsRail} />
              ) : (
                <>
              <ReadingStatsCard />
              {renderSavedFilters()}

              {renderSavedList()}
                </>
              )}
            </div>
          )}
        </RailColumn>
  )
}
