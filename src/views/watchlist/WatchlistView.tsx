import { getProgressBridge } from '@/platform/progress-bridge'
import { PersonalTracks } from './PersonalTracks'
import {SavedArticleMetaBar} from './SavedArticleMetaBar'
import { GlassTabs } from '@/components/liquid-glass'
import { EMPTY_VISIBLE_RANGE, RAIL_ROW_HEIGHT, VirtualList } from '@/components/common/VirtualList'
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
import { DossierWorkspace } from './dossier/DossierWorkspace'
import { ReadingStatsCard } from '@/components/watchlist/ReadingStatsCard'

import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'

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

function savedToSourceItem(item: SavedArticleItem): SourceItem {
  return {
    id: item.id,
    platform: item.platform,
    sourceLabel: item.sourceLabel,
    region: 'cn',
    title: item.title,
    excerpt: item.excerpt || item.title,
    url: item.url,
    publishedAt: item.publishedAt,
    engagementScore: 0,
    sentiment: 'neutral',
  }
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
  const scrollRef = useRef<HTMLDivElement>(null)
  const [showTracks, setShowTracks] = useState(false)
  const [range, setRange] = useState(EMPTY_VISIBLE_RANGE)
  const [loadingMore, setLoadingMore] = useState(false)
  const [topicFilter, setTopicFilter] = useState<TopicFilter>('all')
  const [savedFilter, setSavedFilter] = useState<SavedFilter>('all')
  const [savedSearch, setSavedSearch] = useState('')
  const [selectedTag, setSelectedTag] = useState<string>('all')
  const [selectedTopicId, setSelectedTopicId] = useState<string>('')
  const [selectedSavedUrl, setSelectedSavedUrl] = useState<string>(initialTarget?.highlight?'':initialTarget?.id??'')
  const [readingTopicSource, setReadingTopicSource] = useState<SourceItem | null>(null)
  const highlightsState = useHighlightsWallState(tab === 'highlights',initialTarget?.highlight)

  const isSavedItemRead = useCallback(
    (item: SavedArticleItem): boolean => {
      if (readState) {
        return readState.isSourceRead(item) || Boolean(item.readAt)
      }
      return Boolean(item.readAt)
    },
    [readState],
  )

  const allSavedTags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of savedArticles) {
      for (const tag of item.tags ?? []) {
        const clean = tag.trim()
        if (!clean) continue
        counts.set(clean, (counts.get(clean) ?? 0) + 1)
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag]) => tag)
  }, [savedArticles])

  useEffect(() => {
    if (selectedTag !== 'all' && !allSavedTags.includes(selectedTag)) {
      setSelectedTag('all')
    }
  }, [allSavedTags, selectedTag])

  const trackedClusters = useMemo(() => {
    const list = clusters.filter((cluster) => {
      const tr = trackings[cluster.id]
      if (!tr) return false
      return tr.pinned || tr.status !== 'untracked'
    })
    return list.sort((a, b) => {
      const pinA = trackings[a.id]?.pinned ? 1 : 0
      const pinB = trackings[b.id]?.pinned ? 1 : 0
      if (pinA !== pinB) return pinB - pinA
      const unreadA = unreadCountByTopic[a.id] ?? 0
      const unreadB = unreadCountByTopic[b.id] ?? 0
      if (unreadA !== unreadB) return unreadB - unreadA
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    })
  }, [clusters, trackings, unreadCountByTopic])

  const filteredTracked = useMemo(() => {
    if (topicFilter === 'all') return trackedClusters
    return trackedClusters.filter((cluster) => {
      const tr = trackings[cluster.id]
      if (topicFilter === 'pinned') return Boolean(tr?.pinned)
      if (topicFilter === 'unread') return (unreadCountByTopic[cluster.id] ?? 0) > 0
      return tr?.status === 'resolved' || tr?.status === 'closed'
    })
  }, [topicFilter, trackedClusters, trackings, unreadCountByTopic])

  const filteredSaved = useMemo(() => {
    const q = savedSearch.trim().toLowerCase()
    return savedArticles.filter((item) => {
      const read = isSavedItemRead(item)
      if (savedFilter === 'unread' && read) return false
      if (savedFilter === 'read' && !read) return false
      if (selectedTag !== 'all' && !(item.tags ?? []).includes(selectedTag)) return false
      if (q) {
        const hay = [
          item.title,
          item.excerpt,
          item.note ?? '',
          item.sourceLabel ?? '',
          ...(item.tags ?? []),
        ]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [isSavedItemRead, savedArticles, savedFilter, savedSearch, selectedTag])

  useVisibleTitleTranslation(
    filteredTracked,
    range,
    settings,
    getTopicTitle,
    tab === 'topics' && !rightRailCollapsed && !webViewSuppressed,
  )
  useVisibleTitleTranslation(
    filteredSaved,
    range,
    settings,
    getSavedTitle,
    tab === 'saved' && !rightRailCollapsed && !webViewSuppressed,
  )
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [tab])

  useEffect(() => {
    setReadingTopicSource(null)
  }, [selectedTopicId, tab])

  const activeTopic =
    filteredTracked.find((item) => item.id === selectedTopicId) ??
    filteredTracked[0] ??
    null
  const distinctSummary = activeTopic && resolveDistinctSummary(activeTopic.headline, activeTopic.neutralSummary)
  const activeSaved =
    filteredSaved.find((item) => item.url === selectedSavedUrl) ??
    filteredSaved[0] ??
    null

  useEffect(() => {
    if (tab === 'saved' && activeSaved) {
      if (!activeSaved.readAt) {
        onMarkArticleRead(activeSaved.url)
      }
      if (readState && !readState.isSourceRead(activeSaved)) {
        readState.markSourceRead(activeSaved)
      }
    }
  }, [activeSaved, onMarkArticleRead, readState, tab])

  // J/K/O/S keyboard navigation for topics tab
  const selectedTopicIndex = filteredTracked.findIndex((item) => item.id === activeTopic?.id)
  useListKeyboardNav({
    enabled: tab === 'topics' && !webViewSuppressed && !readingTopicSource,
    items: filteredTracked,
    selectedIndex: selectedTopicIndex,
    onSelectItem: (cluster) => {
      setSelectedTopicId(cluster.id)
      readState?.markClusterRead(cluster)
    },
    onOpenExternal: (cluster) => {
      const leadUrl = cluster.sources[0]?.url
      if (leadUrl && /^https?:\/\//i.test(leadUrl)) {
        void openExternalUrl(leadUrl)
      }
    },
    onToggleSave: (cluster) => {
      const leadSource = cluster.sources[0]
      if (leadSource) {
        onToggleSaveArticle(leadSource, cluster.id)
      }
    },
  })

  // J/K/O/S keyboard navigation for saved tab
  const selectedSavedIndex = filteredSaved.findIndex((item) => item.url === activeSaved?.url)
  useListKeyboardNav({
    enabled: tab === 'saved' && !webViewSuppressed,
    items: filteredSaved,
    selectedIndex: selectedSavedIndex,
    onSelectItem: (item) => {
      setSelectedSavedUrl(item.url)
      readState?.markSourceRead(item)
      onMarkArticleRead(item.url)
    },
    onOpenExternal: (item) => {
      if (/^https?:\/\//i.test(item.url)) {
        void openExternalUrl(item.url)
      }
    },
    onToggleSave: (item) => {
      onToggleSaveArticle(savedToSourceItem(item), item.clusterId)
    },
  })

  const savedUrlSet = useMemo(
    () => new Set(savedArticles.map((item) => item.url)),
    [savedArticles],
  )

  const activeTopicChanges = useMemo(
    () =>
      activeTopic
        ? changes
            .filter((ch) => ch.topicId === activeTopic.id)
            .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        : [],
    [activeTopic, changes],
  )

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
              <div className="gn-section-py gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 pb-10 lg:px-10">
                <div className="mx-auto max-w-[760px] space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule)] pb-3">
                    <div className="gn-caption flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
                      <span className="font-semibold text-[var(--accent)]">
                        {getClusterCategoryTheme(activeTopic).label}
                      </span>
                      <span>·</span>
                      <span className="tabular-nums">{activeTopic.sources.length}{' '}{t('modals.newsSource')}</span>
                      <span>·</span>
                      <span className="tabular-nums">
                        {formatRelativeTimeZh(activeTopic.updatedAt)}{t('github.renew')}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <EditorialButton
                        variant="ghost"
                        size="sm"
                        icon={<Eye size={13} />}
                        aria-pressed={trackings[activeTopic.id]?.status === 'watching'}
                        onClick={() =>
                          onSetTrackingStatus(
                            activeTopic.id,
                            trackings[activeTopic.id]?.status === 'watching'
                              ? 'untracked'
                              : 'watching',
                          )
                        }
                      >
                        {trackings[activeTopic.id]?.status === 'watching' ? t('pulse.following') : t('pulse.restoreAttention')}
                      </EditorialButton>
                      <MoreActions label={t('watchlist.followMoreTopics')}>
                        <button type="button" onClick={() => onTogglePin(activeTopic.id)}>
                          {trackings[activeTopic.id]?.pinned ? t('pulse.unemphasis') : t('pulse.setAsFocus')}
                        </button>
                        <button type="button" onClick={() => onSaveSnapshot(activeTopic.id)}>{t('pulse.saveSnapshot')}</button>
                        {[1, 3, 7].map((days) => (
                          <button
                            key={days}
                            type="button"
                            onClick={() =>
                              onSetTrackingStatus(activeTopic.id, 'paused', { pauseDays: days })
                            }
                          >{t('pulse.pause')}{' '}{days}{' '}{t('aiDesk.sky')}</button>
                        ))}
                        <button
                          type="button"
                          onClick={() => onSetTrackingStatus(activeTopic.id, 'resolved')}
                        >{t('pulse.flagProcessed')}</button>
                        <button
                          type="button"
                          onClick={() => onSetTrackingStatus(activeTopic.id, 'closed')}
                        >{t('pulse.turnOffHotspot')}</button>
                      </MoreActions>
                      <EditorialButton
                        variant="secondary"
                        size="sm"
                        icon={<Scale size={13} />}
                        onClick={() => onOpenDebate(activeTopic.id)}
                      >{t('watchlist.aiResearchAndJudgment')}</EditorialButton>
                    </div>
                  </div>

                  <div>
                    <h1 className="font-editorial gn-headline font-semibold tracking-[-0.025em] text-[var(--ink)]">
                      {settings ? (
                        <BilingualText
                          inline
                          text={activeTopic.headline}
                          unitId={activeTopic.id}
                          fieldKind="title"
                          settings={settings}
                        />
                      ) : (
                        activeTopic.headline
                      )}
                    </h1>
                    {distinctSummary && (
                      <p className="gn-lead mt-2.5 text-[var(--ink-muted)]">
                        {settings ? (
                          <BilingualText
                            inline
                            text={distinctSummary}
                            unitId={activeTopic.id}
                            fieldKind="excerpt"
                            settings={settings}
                          />
                        ) : (
                          distinctSummary
                        )}
                      </p>
                    )}
                  </div>

                  <section aria-label={t('watchlist.trackChanges')} className="space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
                      <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('watchlist.snapshotChangeTimeline')}{activeTopicChanges.length})
                      </h2>
                      {(unreadCountByTopic[activeTopic.id] ?? 0) > 0 && (
                        <EditorialButton
                          variant="ghost"
                          size="sm"
                          icon={<CheckCheck size={13} />}
                          onClick={() => onMarkAllTopicChangesRead(activeTopic.id)}
                        >{t('modals.markAllAsRead')}</EditorialButton>
                      )}
                    </div>

                    {activeTopicChanges.length === 0 ? (
                      <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3 text-[var(--ink-subtle)]">{t('watchlist.thereIsNoSnapshotChange')}</p>
                    ) : (
                      <div className="divide-y divide-[var(--rule)] rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] px-4">
                        {activeTopicChanges.map((ch) => (
                          <div
                            key={ch.id}
                            className="flex items-start justify-between gap-3 py-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="gn-meta flex items-center gap-2 text-[var(--ink-subtle)] tabular-nums">
                                <span>{formatRelativeTimeZh(ch.createdAt)}</span>
                                {!ch.readAt && (
                                  <span className="rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-semibold text-[var(--accent)]">{t('watchlist.unread')}</span>
                                )}
                              </div>
                              <p className="gn-caption text-[var(--ink)]">{ch.summary}</p>
                            </div>
                            {!ch.readAt && (
                              <EditorialButton
                                variant="ghost"
                                size="sm"
                                onClick={() => onMarkChangeRead(ch.id)}
                              >{t('modals.read')}</EditorialButton>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section aria-label={t('watchlist.listOfAssociatedSources')} className="space-y-2.5">
                    <div className="flex items-center justify-between border-b border-[var(--rule)] pb-2">
                      <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('watchlist.associatedSources')}{activeTopic.sources.length})
                      </h2>
                      <button
                        type="button"
                        onClick={() => onSelectClusterInRealtime(activeTopic.id)}
                        className="gn-meta cursor-pointer font-medium text-[var(--accent)] hover:underline"
                      >{t('watchlist.viewInLiveHotspot')}</button>
                    </div>
                    <div className="divide-y divide-[var(--rule)]">
                      {activeTopic.sources.map((src) => (
                        <div
                          key={src.id}
                          className="flex items-start justify-between gap-3 py-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="gn-meta flex items-center gap-2 text-[var(--ink-subtle)]">
                              <PlatformBadge
                                platform={src.platform}
                                label={src.platform === 'rss' ? src.sourceLabel : undefined}
                                size="sm"
                              />
                              <span>{formatRelativeTimeZh(src.publishedAt)}</span>
                            </div>
                            <div className="gn-ui font-medium text-[var(--ink)]">{src.title}</div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <EditorialButton
                              variant="secondary"
                              size="sm"
                              icon={<BookOpen size={12} />}
                              onClick={() => setReadingTopicSource(src)}
                            >{t('watchlist.read')}</EditorialButton>
                            {/^https?:\/\//i.test(src.url) && (
                              <button
                                type="button"
                                aria-label={t('watchlist.openInYourBrowser', { title: src.title })}
                                onClick={() => void openExternalUrl(src.url)}
                                className="gn-icon-btn size-7"
                              >
                                <ExternalLink size={13} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center p-8 text-center">
                <div className="max-w-md space-y-3">
                  <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('watchlist.notFollowingAnyHotTopics')}</h1>
                  <p className="gn-body text-[var(--ink-muted)]">{t('watchlist.clickFollowOrSetAs')}</p>
                  <div className="pt-2">
                    <EditorialButton
                      variant="primary"
                      size="md"
                      icon={<Flame size={14} />}
                      onClick={onGoRealtime}
                    >{t('aiDesk.goToLiveHotspots')}</EditorialButton>
                  </div>
                </div>
              </div>
            )
          ) : activeSaved ? (
            <div className="flex h-full min-h-0 flex-col">
              <SavedArticleMetaBar
                item={activeSaved}
                onUpdateMeta={onUpdateSavedArticleMeta}
                onRetryOffline={onRetryOfflineSnapshot}
                onToast={onToast}
              />
              <div className="min-h-0 flex-1">
                <ArticleReaderPane
                  source={savedToSourceItem(activeSaved)}
                  settings={settings}
                  webViewSuppressed={webViewSuppressed}
                  isSaved
                  savedUrls={savedUrlSet}
                  onToggleSave={(src) => onToggleSaveArticle(src, activeSaved.clusterId)}
                  onOpenAiDesk={
                    activeSaved.clusterId
                      ? () => onOpenDebate(activeSaved.clusterId!)
                      : undefined
                  }
                  onOpenTranslationSettings={onOpenTranslationSettings}
                  onToast={onToast}
                  savedNote={activeSaved.note}
                  savedTags={activeSaved.tags}
                />
              </div>
            </div>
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
            </div>
          )}
        </RailColumn>
      }
    />
  )
}

const TrackedRow = memo(function TrackedRow({
  cluster,
  active,
  settings,
  pinned,
  unread,
  onSelect,
}: {
  cluster: TopicCluster
  active: boolean
  settings?: SettingsV1
  pinned: boolean
  unread: number
  onSelect: (id: string) => void
}) {
  const { t } = useI18n()
  return (
    <button
      type="button"
      className="gn-feed-row"
      aria-current={active ? 'true' : undefined}
      onClick={() => onSelect(cluster.id)}
    >
      <ListTitleText text={cluster.headline} settings={settings} />
      <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]">
        {getClusterCategoryTheme(cluster).label} · {pinned ? t('watchlist.highlights') : ''}
        {unread ? unread + t('watchlist.unreadItems') : formatRelativeTimeZh(cluster.updatedAt)}
      </span>
    </button>
  )
})

const SavedRow = memo(function SavedRow({
  item,
  active,
  isRead,
  settings,
  onSelect,
  onRemove,
}: {
  item: SavedArticleItem
  active: boolean
  isRead: boolean
  settings?: SettingsV1
  onSelect: (url: string) => void
  onRemove: (item: SourceItem, clusterId?: string) => void
}) {
  const { t } = useI18n()
  const offlineHint =
    item.offlineStatus === 'ready'
      ? t('watchlist.offline')
      : item.offlineStatus === 'saving'
        ? t('watchlist.caching')
        : item.offlineStatus === 'failed'
          ? t('watchlist.offlineFailure')
          : ''

  return (
    <div className="group relative">
      <button
        type="button"
        aria-current={active ? 'true' : undefined}
        className={cn('gn-feed-row pr-10', isRead && 'gn-feed-row-read')}
        onClick={() => onSelect(item.url)}
      >
        <ListTitleText text={item.title} settings={settings} />
        <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]">
          {displaySourceName(item)} · {formatRelativeTimeZh(item.savedAt)}{t('modals.collect')}{!isRead && t('watchlist.unread2')}
          {offlineHint}
        </span>
        {item.tags && item.tags.length > 0 && (
          <span className="gn-meta mt-0.5 block truncate text-[var(--accent)]">
            {item.tags.slice(0, 3).map((t) => `#${t}`).join(' ')}
          </span>
        )}
      </button>
      <button
        type="button"
        aria-label={t('channels.cancelFavorites') + item.title}
        className="gn-icon-btn gn-row-action absolute top-2 right-2 size-7"
        onClick={() => onRemove(savedToSourceItem(item), item.clusterId)}
      >
        <Trash2 size={14} />
      </button>
    </div>
  )
})
