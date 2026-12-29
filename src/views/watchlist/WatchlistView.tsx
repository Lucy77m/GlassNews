import type { ToastFn } from '@/lib/toast-store'
import { getProgressBridge } from '@/platform/progress-bridge'
import { WatchlistRail } from './WatchlistRail'
import { TrackedTopicDetail } from './TrackedTopicDetail'
import { SavedArticlePane } from './SavedArticlePane'
import { PersonalTracks } from './PersonalTracks'
import { useCallback, useEffect, useRef, useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PaneState } from '@/components/common/PaneState'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem, TopicChange, TopicTracking, TopicTrackingStatus } from '@/contracts/workspace'
import type { ReadStateController } from '@/lib/use-read-state'
import { HighlightsMainPane } from './HighlightsTab'
import { LocalDocsPane } from './LocalDocsPane'
import { ReadingHistoryPane } from './ReadingHistoryPane'
import { DossierWorkspace } from './dossier/DossierWorkspace'
import type { LocalDocPassageTarget } from '@/lib/library-passage-jump'
import {
  consumePendingLocalDocTarget,
  consumeWatchlistSavedView,
  peekPendingLocalDocTarget,
  peekWatchlistSavedView,
  subscribeOpenLocalDoc,
  subscribeOpenDossier,
  subscribeWatchlistSavedView,
} from '@/lib/watchlist-intent'

import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'
import { useLocalDocsData } from './useLocalDocsData'
import { useWatchlistController } from './useWatchlistController'

export type WatchTab = 'topics' | 'local' | 'history' | 'saved' | 'highlights' | 'dossiers'
type WatchlistViewProps = {
  initialTarget?:{id:string;highlight?:import('@/contracts/r8').ArticleHighlight}
  tab: WatchTab
  onTabChange: (tab: WatchTab) => void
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
  onToast?: ToastFn
  hasMoreClusters?: boolean
  onLoadMoreClusters?: () => Promise<boolean>
}

export function WatchlistView({
  initialTarget,
  tab, onTabChange,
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
  const [localDocTarget, setLocalDocTarget] = useState<LocalDocPassageTarget | null>(
    () => peekPendingLocalDocTarget(),
  )
  const manualLocalDocSeq = useRef(0)
  useEffect(() => {
    const pending = peekWatchlistSavedView()
    if (pending) onTabChange(pending)
    consumeWatchlistSavedView()
    consumePendingLocalDocTarget()
    return subscribeWatchlistSavedView((view) => {
      consumeWatchlistSavedView()
      onTabChange(view)
    })
  }, [onTabChange])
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
  useEffect(
    () =>
      subscribeOpenLocalDoc((_docId, target) => {
        consumeWatchlistSavedView()
        consumePendingLocalDocTarget()
        setShowTracks(false)
        onTabChange('local')
        setLocalDocTarget(target)
      }),
    [setShowTracks, onTabChange],
  )
  useEffect(() => subscribeOpenDossier(() => setShowTracks(false)), [setShowTracks])
  const selectLocalDoc = useCallback((id: string | null) => {
    setLocalDocTarget(id ? { docId: id, requestId: -(++manualLocalDocSeq.current) } : null)
  }, [])
  const localDocs = useLocalDocsData({
    readingId: localDocTarget?.docId ?? null,
    targetRequestId: localDocTarget?.requestId ?? 0,
    selectDoc: selectLocalDoc,
    onToast,
    enabled: tab === 'local',
  })
  const [importingView, setImportingView] = useState(false)
  const firstDoc = localDocs.docs[0]?.id
  useEffect(() => {
    if (tab === 'local' && !localDocTarget && !importingView && !localDocs.batchEntries.length && firstDoc) selectLocalDoc(firstDoc)
  }, [tab, localDocTarget, importingView, localDocs.batchEntries.length, firstDoc, selectLocalDoc])
  const railTitle =
    tab === 'topics' ? t('common.focusOnIssues') : tab === 'saved' ? t('common.collectArticles') :
      tab === 'local' ? t('r34.localDocs.subTab') : tab === 'history' ? t('r23.history.subTabHistory') : t('common.highlightExcerpt')

  if (showTracks && settings) {
    return <section className="gn-sheet flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-[var(--rule)] px-4 py-1">
        <EditorialButton aria-pressed onClick={() => setShowTracks(false)}>{t('pulse.r16.tracks')}</EditorialButton>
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
  const renderActiveTopic = () => (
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
  )

  const renderSavedArticles = () => savedArticles.length === 0 ? (
    <PaneState kind="empty" title={t('watchlist.thereAreNoArticlesIn')} action={<>
      <EditorialButton variant="primary" size="md" onClick={onGoRealtime}>{t('watchlist.browseRealTimeHotSpots')}</EditorialButton>
      <EditorialButton size="md" onClick={onGoChannels}>{t('watchlist.browsePlatformsAndChannels')}</EditorialButton>
    </>}>{t('watchlist.clickCollectWhenReadingThe')}</PaneState>
  ) : (
    <PaneState kind="empty" title={t('watchlist.thereAreCurrentlyNoFavorite')} action={
      <EditorialButton variant="primary" size="md" onClick={() => { setSavedSearch(''); setSavedFilter('all'); setSelectedTag('all') }}>
        {t('pulse.clearFilters')}
      </EditorialButton>
    }>{t('watchlist.tryClearingTheSearchKeywords')}</PaneState>
  )

  const renderSavedContent = () => (
    <section
      aria-label={t('watchlist.followAndCollectContentArea')}
      className="gn-sheet flex h-full flex-col overflow-hidden"
    >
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
          renderActiveTopic()
        ) : (
          <PaneState kind="empty" title={t('watchlist.notFollowingAnyHotTopics')} action={
            <EditorialButton variant="primary" size="md" onClick={onGoRealtime}>{t('watchlist.browseRealTimeHotSpots')}</EditorialButton>
          }>{t('watchlist.clickFollowOrSetAs')}</PaneState>
        )
      ) : tab === 'local' ? (
        <LocalDocsPane
          model={localDocs}
          selectedDocId={localDocTarget?.docId ?? null}
          selectedTarget={localDocTarget}
          onSelectDocId={(id) => { setImportingView(!id); selectLocalDoc(id) }}
          settings={settings}
          savedUrlSet={savedUrlSet}
          webViewSuppressed={webViewSuppressed}
          onToggleSaveArticle={onToggleSaveArticle}
          onOpenTranslationSettings={onOpenTranslationSettings}
          onToast={onToast}
        />
      ) : tab === 'history' ? (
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
          savedArticles={savedArticles}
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
        renderSavedArticles()
      )}
    </section>
  )

  return (
    <SplitWorkspace
      railPosition="left"
      collapsed={rightRailCollapsed}
      main={
        renderSavedContent()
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
          localDocsRail={{
            query: localDocs.query,
            setQuery: localDocs.setQuery,
            format: localDocs.format,
            setFormat: localDocs.setFormat,
            docs: localDocs.docs,
            total: localDocs.total,
            formatCounts: localDocs.formatCounts,
            hasMore: localDocs.hasMore,
            listStatus: localDocs.listStatus,
            loadingMore: localDocs.loadingMore,
            loadMore: () => { void localDocs.loadMore() },
            retry: () => { void localDocs.refresh(true) },
            activeDocId: localDocTarget?.docId ?? null,
            onRemove: (doc) => void localDocs.handleRemove(doc),
            onSelectDoc: (doc) => { setImportingView(false); selectLocalDoc(doc.id) },
          }}
          onOpenTracks={getProgressBridge() ? () => setShowTracks(true) : undefined}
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
