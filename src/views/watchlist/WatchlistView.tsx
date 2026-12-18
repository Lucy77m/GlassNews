import { EmptyHotspotState } from '@/components/common/EmptyHotspotState'
import { getProgressBridge } from '@/platform/progress-bridge'
import { WatchlistRail } from './WatchlistRail'
import { TrackedTopicDetail } from './TrackedTopicDetail'
import { SavedArticlePane } from './SavedArticlePane'
import { savedToSourceItem } from './watchlist-rows-model'
import { PersonalTracks } from './PersonalTracks'
import {SavedArticleMetaBar} from './SavedArticleMetaBar'
import { GlassTabs } from '@/components/liquid-glass'
import { VirtualList } from '@/components/common/VirtualList'
import { EMPTY_VISIBLE_RANGE, RAIL_ROW_HEIGHT } from '@/components/common/virtual-list-model'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import { BilingualText, ListTitleText } from '@/components/common/BilingualText'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  CheckCheck,
  ExternalLink,
  Eye,
  Flame,
  Radio,
  Scale,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react'
import { MoreActions } from '@/components/common/MoreActions'
import { resolveDistinctSummary } from '@/lib/editorial-display'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import { RailColumn } from '@/components/common/RailColumn'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem, TopicChange, TopicTracking, TopicTrackingStatus } from '@/contracts/workspace'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { displaySourceName, formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { useListKeyboardNav } from '@/lib/use-list-keyboard-nav'
import type { ReadStateController } from '@/lib/use-read-state'
import { cn } from '@/lib/utils'
import {
  HighlightsMainPane,
  HighlightsRail,
  useHighlightsWallState,
} from './HighlightsTab'
import { ReadingHistoryPane } from './ReadingHistoryPane'
import { DossierWorkspace } from './dossier/DossierWorkspace'
import { consumeWatchlistSavedView, subscribeWatchlistSavedView } from '@/lib/watchlist-intent'

import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'
import { useWatchlistController } from './useWatchlistController'

const getTopicTitle = (item: TopicCluster) => item.headline
const getSavedTitle = (item: SavedArticleItem) => item.title
const getTopicKey = (item: TopicCluster) => item.id
const getSavedKey = (item: SavedArticleItem) => item.id

export type WatchTab = 'topics' | 'saved' | 'highlights' | 'dossiers'
type TopicFilter = 'all' | 'pinned' | 'unread' | 'archived'
type SavedFilter = 'all' | 'unread' | 'read'

type WatchlistViewProps = {
  initialTarget?:{id:string;highlight?:import('@/contracts/r8').ArticleHighlight}
  tab: WatchTab
  clusters: TopicCluster[]
  settings?: SettingsV1
  trackings: Record<string, TopicTracking>
  changes: TopicChange[]
  unreadCountByTopic: Record<string, number>
  savedArticles: SavedArticleItem[]
  readState?: ReadStateController
  rightRailCollapsed?: boolean
  webViewSuppressed?: boolean
  onSelectClusterInRealtime: (id: string) => void
  onSetTrackingStatus: (
    clusterId: string,
    status: TopicTrackingStatus,
    options?: { pauseDays?: number },
  ) => void
  onTogglePin: (clusterId: string) => void
  onSaveSnapshot: (clusterId: string) => void
  onMarkChangeRead: (changeId: string) => void
  onMarkAllTopicChangesRead: (topicId: string) => void
  onToggleSaveArticle: (source: SourceItem, clusterId?: string) => void
  onMarkArticleRead: (url: string) => void
  onUpdateSavedArticleMeta?: (
    url: string,
    patch: { tags?: string[]; note?: string },
  ) => void
  onRetryOfflineSnapshot?: (item: SavedArticleItem) => void
  onOpenDebate: (clusterId: string) => void
  onOpenTranslationSettings?: () => void
  revision?: number
  onGoRealtime: () => void
  onGoChannels: () => void
  onToast?: (message: string) => void
  hasMoreClusters?: boolean
  onLoadMoreClusters?: () => Promise<boolean>
}

export function WatchlistView({
  initialTarget,
  tab,
  clusters,
  settings,
  trackings,
  changes,
  unreadCountByTopic,
  savedArticles,
  readState,
  rightRailCollapsed = false,
  webViewSuppressed = false,
  onSelectClusterInRealtime,
  onSetTrackingStatus,
  onTogglePin,
  onSaveSnapshot,
  onMarkChangeRead,
  onMarkAllTopicChangesRead,
  onToggleSaveArticle,
  onMarkArticleRead,
  onUpdateSavedArticleMeta,
  onRetryOfflineSnapshot,
  onOpenDebate,
  onOpenTranslationSettings,
  onGoRealtime, revision,
  onGoChannels,
  onToast,
  hasMoreClusters = false,
  onLoadMoreClusters,
}: WatchlistViewProps) {
  const { t } = useI18n()
  const [savedSubView, setSavedSubView] = useState<'saved' | 'history'>(
    () => consumeWatchlistSavedView() ?? 'saved',
  )
  useEffect(() => subscribeWatchlistSavedView((view) => setSavedSubView(view)), [])
  const {
    scrollRef, showTracks, setShowTracks, range, setRange, loadingMore, setLoadingMore,
    topicFilter, setTopicFilter, savedFilter, setSavedFilter, savedSearch, setSavedSearch,
    selectedTag, setSelectedTag, setSelectedTopicId, selectedSavedUrl, setSelectedSavedUrl,
    readingTopicSource, setReadingTopicSource, highlightsState, isSavedItemRead, allSavedTags,
    filteredTracked, filteredSaved, activeTopic, distinctSummary, activeSaved, savedUrlSet,
    activeTopicChanges,
  } = useWatchlistController({
    initialTarget, tab, clusters, settings, trackings, changes, unreadCountByTopic, savedArticles,
    readState, rightRailCollapsed, webViewSuppressed, onToggleSaveArticle, onMarkArticleRead,
  })
  const railTitle =
    tab === 'topics' ? t('common.focusOnIssues') : tab === 'saved' ? t('common.collectArticles') : t('common.highlightExcerpt')

  if (showTracks && settings) {
    return <section className="gn-sheet flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-[var(--rule)] px-4 py-1">
        <EditorialButton size="sm" aria-pressed onClick={() => setShowTracks(false)}>{t('pulse.r16.tracks')}</EditorialButton>
      </div>
      <PersonalTracks settings={settings} revision={revision} savedUrls={savedUrlSet}
        onSave={onToggleSaveArticle} webViewSuppressed={webViewSuppressed} />
    </section>
  }
  if (tab === 'dossiers') {
    return (
      <DossierWorkspace
        settings={settings}
        rightRailCollapsed={rightRailCollapsed}
        onToast={onToast}
      />
    )
  }
  return (
    <SplitWorkspace
      railPosition="left"
      collapsed={rightRailCollapsed}
      main={
        <section
          aria-label={t('watchlist.followAndCollectContentArea')}
          className="gn-sheet flex h-full flex-col overflow-hidden"
        >
          {getProgressBridge() && (
            <div className="shrink-0 border-b border-[var(--rule)] px-4 py-1">
              <EditorialButton size="sm" aria-pressed={showTracks} onClick={() => setShowTracks((value) => !value)}>{t('pulse.r16.tracks')}</EditorialButton>
            </div>
          )}
          {tab === 'highlights' ? (
            <HighlightsMainPane
              state={highlightsState}
              settings={settings}
              webViewSuppressed={webViewSuppressed}
              savedUrlSet={savedUrlSet}
              onToggleSaveArticle={onToggleSaveArticle}
              onOpenTranslationSettings={onOpenTranslationSettings}
              onGoRealtime={onGoRealtime}
              onToast={onToast}
            />
          ) : tab === 'topics' ? (
            readingTopicSource && activeTopic ? (
              <ArticleReaderPane
                source={readingTopicSource}
                settings={settings}
                webViewSuppressed={webViewSuppressed}
                onBack={() => setReadingTopicSource(null)}
                backLabel={t('watchlist.returnToFollowDetails')}
                isSaved={savedUrlSet.has(readingTopicSource.url)}
                savedUrls={savedUrlSet}
                onToggleSave={(src) => onToggleSaveArticle(src, activeTopic.id)}
                onOpenAiDesk={() => onOpenDebate(activeTopic.id)}
                onOpenTranslationSettings={onOpenTranslationSettings}
                onToast={onToast}
              />
            ) : activeTopic ? (
              <TrackedTopicDetail
                activeTopic={activeTopic}
                activeTopicChanges={activeTopicChanges}
                distinctSummary={distinctSummary ?? undefined}
                settings={settings}
                trackings={trackings}
                unreadCountByTopic={unreadCountByTopic}
                onSetTrackingStatus={onSetTrackingStatus}
                onTogglePin={onTogglePin}
                onSaveSnapshot={onSaveSnapshot}
                onMarkChangeRead={onMarkChangeRead}
                onMarkAllTopicChangesRead={onMarkAllTopicChangesRead}
                onOpenDebate={onOpenDebate}
                onSelectClusterInRealtime={onSelectClusterInRealtime}
                onReadSource={setReadingTopicSource}
              />
            ) : (
              <EmptyHotspotState
                title={t('watchlist.notFollowingAnyHotTopics')}
                description={t('watchlist.clickFollowOrSetAs')}
                onGoRealtime={onGoRealtime}
              />
            )
          ) : tab === 'saved' && savedSubView === 'history' ? (
            <ReadingHistoryPane
              settings={settings}
              savedUrlSet={savedUrlSet}
              webViewSuppressed={webViewSuppressed}
              onToggleSaveArticle={onToggleSaveArticle}
              onOpenTranslationSettings={onOpenTranslationSettings}
              onToast={onToast}
            />
          ) : activeSaved ? (
            <SavedArticlePane
              activeSaved={activeSaved}
              settings={settings}
              webViewSuppressed={webViewSuppressed}
              savedUrlSet={savedUrlSet}
              onToggleSaveArticle={onToggleSaveArticle}
              onOpenDebate={onOpenDebate}
              onOpenTranslationSettings={onOpenTranslationSettings}
              onToast={onToast}
              onUpdateSavedArticleMeta={onUpdateSavedArticleMeta}
              onRetryOfflineSnapshot={onRetryOfflineSnapshot}
            />
          ) : (
            <div className="flex h-full items-center justify-center p-8 text-center">
              <div className="max-w-md space-y-3">
                <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
                  {savedArticles.length === 0 ? t('watchlist.thereAreNoArticlesIn') : t('watchlist.thereAreCurrentlyNoFavorite')}
                </h1>
                <p className="gn-body text-[var(--ink-muted)]">
                  {savedArticles.length === 0
                    ? t('watchlist.clickCollectWhenReadingThe')
                    : t('watchlist.tryClearingTheSearchKeywords')}
                </p>
                {savedArticles.length === 0 && (
                  <div className="flex items-center justify-center gap-2.5 pt-2">
                    <EditorialButton
                      variant="primary"
                      size="md"
                      icon={<Flame size={14} />}
                      onClick={onGoRealtime}
                    >{t('watchlist.browseRealTimeHotSpots')}</EditorialButton>
                    <EditorialButton
                      variant="secondary"
                      size="md"
                      icon={<Radio size={14} />}
                      onClick={onGoChannels}
                    >{t('watchlist.browsePlatformsAndChannels')}</EditorialButton>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      }
      rail={
        <WatchlistRail
          scrollRef={scrollRef}
          railTitle={railTitle}
          tab={tab}
          hasMoreClusters={hasMoreClusters}
          onLoadMoreClusters={onLoadMoreClusters}
          loadingMore={loadingMore}
          setLoadingMore={setLoadingMore}
          highlightsState={highlightsState}
          topicFilter={topicFilter}
          setTopicFilter={setTopicFilter}
          filteredTracked={filteredTracked}
          activeTopic={activeTopic}
          settings={settings}
          trackings={trackings}
          unreadCountByTopic={unreadCountByTopic}
          setSelectedTopicId={setSelectedTopicId}
          rightRailCollapsed={rightRailCollapsed}
          setRange={setRange}
          savedSearch={savedSearch}
          setSavedSearch={setSavedSearch}
          savedFilter={savedFilter}
          setSavedFilter={setSavedFilter}
          savedSubView={savedSubView}
          setSavedSubView={setSavedSubView}
          allSavedTags={allSavedTags}
          selectedTag={selectedTag}
          setSelectedTag={setSelectedTag}
          filteredSaved={filteredSaved}
          activeSaved={activeSaved}
          isSavedItemRead={isSavedItemRead}
          onToggleSaveArticle={onToggleSaveArticle}
          setSelectedSavedUrl={setSelectedSavedUrl}
          readState={readState}
          onMarkArticleRead={onMarkArticleRead}
        />
      }
    />
  )
}
