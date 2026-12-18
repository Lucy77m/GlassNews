import { Search, X } from 'lucide-react'
import { GlassTabs } from '@/components/liquid-glass'
import { RailColumn } from '@/components/common/RailColumn'
import { VirtualList } from '@/components/common/VirtualList'
import { RAIL_ROW_HEIGHT } from '@/components/common/virtual-list-model'
import { ReadingStatsCard } from '@/components/watchlist/ReadingStatsCard'
import type { TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem } from '@/contracts/workspace'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'
import { HighlightsRail } from './HighlightsTab'
import { TrackedRow, SavedRow } from './WatchlistRows'
import type { SavedFilter, TopicFilter, WatchlistRailProps } from './watchlist-rail-types'

export type { SavedFilter, TopicFilter } from './watchlist-rail-types'

const getTopicKey = (item: TopicCluster) => item.id
const getSavedKey = (item: SavedArticleItem) => item.id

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
  return (
        <RailColumn
          scrollRef={scrollRef}
          ariaLabel={t('watchlist.followAndFavoriteList')}
          header={<span className="gn-caption font-semibold">{railTitle}</span>}
          footer={tab === 'topics' && hasMoreClusters && onLoadMoreClusters ? (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => {
                if (loadingMore) return
                setLoadingMore(true)
                void onLoadMoreClusters().finally(() => setLoadingMore(false))
              }}
              className="gn-meta w-full cursor-pointer rounded-[var(--r-sm)] border border-[var(--rule)] px-3 py-1.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:cursor-wait disabled:opacity-50"
            >
              {loadingMore ? t('pulse.loadingMoreTopics') : t('pulse.loadMoreTopics')}
            </button>
          ) : undefined}
        >
          {tab === 'highlights' ? (
            <HighlightsRail state={highlightsState} />
          ) : tab === 'topics' ? (
            <div className="space-y-3">
              <GlassTabs
                size="xs"
                className="w-full"
                itemClassName="flex-1"
                aria-label={t('watchlist.filterByTopicsOfConcern')}
                value={topicFilter}
                onValueChange={setTopicFilter}
                options={(
                  [
                    ['all', t('common.all')],
                    ['pinned', t('pulse.focus')],
                    ['unread', t('watchlist.thereIsAnUpdate')],
                    ['archived', t('watchlist.archived')],
                  ] as const
                ).map(([value, label]) => ({ value, label }))}
              />

              {filteredTracked.length === 0 ? (
                <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/75 p-4 text-center text-[var(--ink-subtle)]">{t('watchlist.thereAreCurrentlyNoTopics')}</p>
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
          ) : (
            <div className="space-y-2.5">
              {setSavedSubView && (
                <GlassTabs
                  size="xs"
                  className="w-full"
                  itemClassName="flex-1"
                  aria-label={t('r23.history.title')}
                  value={savedSubView}
                  onValueChange={(value) => setSavedSubView(value as 'saved' | 'history')}
                  options={[
                    { value: 'saved', label: t('r23.history.subTabSaved') },
                    { value: 'history', label: t('r23.history.subTabHistory') },
                  ]}
                />
              )}
              {savedSubView === 'history' ? (
                <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/75 p-4 text-center text-[var(--ink-subtle)]">
                  {t('r23.history.railHint')}
                </p>
              ) : (
                <>
              <ReadingStatsCard />
              <div className="gn-watchlist-search">
                <Search
                  size={13}
                  className="shrink-0 text-[var(--ink-subtle)]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={savedSearch}
                  onChange={(e) => setSavedSearch(e.target.value)}
                  placeholder={t('watchlist.searchForCollectionTitlesTags')}
                  aria-label={t('watchlist.searchForFavoriteArticles')}
                  className="gn-watchlist-search-input"
                />
                {savedSearch && (
                  <button
                    type="button"
                    aria-label={t('watchlist.clearFavoriteSearch')}
                    onClick={() => setSavedSearch('')}
                    className="gn-icon-btn size-5"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              <GlassTabs
                size="xs"
                className="w-full"
                itemClassName="flex-1"
                aria-label={t('watchlist.filterCollectionArticles')}
                value={savedFilter}
                onValueChange={setSavedFilter}
                options={(
                  [
                    ['all', t('common.all')],
                    ['unread', t('watchlist.unread')],
                    ['read', t('modals.read')],
                  ] as const
                ).map(([value, label]) => ({ value, label }))}
              />

              {allSavedTags.length > 0 && (
                <div className="gn-pill-strip" role="group" aria-label={t('watchlist.filterByFavoriteTags')}>
                  <button
                    type="button"
                    aria-pressed={selectedTag === 'all'}
                    onClick={() => setSelectedTag('all')}
                    className={cn(
                      'gn-filter-pill',
                      selectedTag === 'all' && 'gn-filter-pill-active',
                    )}
                  >{t('watchlist.allTags')}</button>
                  {allSavedTags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      aria-pressed={selectedTag === tag}
                      onClick={() => setSelectedTag(selectedTag === tag ? 'all' : tag)}
                      className={cn(
                        'gn-filter-pill',
                        selectedTag === tag && 'gn-filter-pill-active',
                      )}
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              )}

              {filteredSaved.length === 0 ? (
                <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/75 p-4 text-center text-[var(--ink-subtle)]">{t('watchlist.thereAreNoCollectionArticles')}</p>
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
                        setSelectedSavedUrl(url)
                        readState?.markSourceRead(item)
                        onMarkArticleRead(url)
                      }}
                      onRemove={onToggleSaveArticle}
                    />
                  )}
                />
              )}
                </>
              )}
            </div>
          )}
        </RailColumn>
  )
}
