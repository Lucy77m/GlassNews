import { GlassTabs } from '@/components/liquid-glass'
import { EMPTY_VISIBLE_RANGE, RAIL_ROW_HEIGHT, VirtualList } from '@/components/common/VirtualList'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import { BilingualText, ListTitleText } from '@/components/common/BilingualText'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  CheckCheck,
  CloudCheck,
  CloudOff,
  ExternalLink,
  Eye,
  Flame,
  Loader2,
  Plus,
  Radio,
  RotateCw,
  Scale,
  Search,
  StickyNote,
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

import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'

const getTopicTitle = (item: TopicCluster) => item.headline
const getSavedTitle = (item: SavedArticleItem) => item.title
const getTopicKey = (item: TopicCluster) => item.id
const getSavedKey = (item: SavedArticleItem) => item.id

export type WatchTab = 'topics' | 'saved' | 'highlights'
type TopicFilter = 'all' | 'pinned' | 'unread' | 'archived'
type SavedFilter = 'all' | 'unread' | 'read'

type WatchlistViewProps = {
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
  onGoRealtime: () => void
  onGoChannels: () => void
  onToast?: (message: string) => void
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
  onGoRealtime,
  onGoChannels,
  onToast,
}: WatchlistViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState(EMPTY_VISIBLE_RANGE)
  const [topicFilter, setTopicFilter] = useState<TopicFilter>('all')
  const [savedFilter, setSavedFilter] = useState<SavedFilter>('all')
  const [savedSearch, setSavedSearch] = useState('')
  const [selectedTag, setSelectedTag] = useState<string>('all')
  const [selectedTopicId, setSelectedTopicId] = useState<string>('')
  const [selectedSavedUrl, setSelectedSavedUrl] = useState<string>('')
  const [readingTopicSource, setReadingTopicSource] = useState<SourceItem | null>(null)
  const highlightsState = useHighlightsWallState(tab === 'highlights')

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
    tab === 'topics' ? '关注议题' : tab === 'saved' ? '收藏文章' : '高亮摘录'

  return (
    <SplitWorkspace
      railPosition="left"
      collapsed={rightRailCollapsed}
      main={
        <section
          aria-label="关注与收藏内容区"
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
                backLabel="返回关注详情"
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
                      <span className="tabular-nums">{activeTopic.sources.length} 条信源</span>
                      <span>·</span>
                      <span className="tabular-nums">
                        {formatRelativeTimeZh(activeTopic.updatedAt)}更新
                      </span>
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
                        {trackings[activeTopic.id]?.status === 'watching' ? '关注中' : '恢复关注'}
                      </EditorialButton>
                      <MoreActions label="关注议题更多">
                        <button type="button" onClick={() => onTogglePin(activeTopic.id)}>
                          {trackings[activeTopic.id]?.pinned ? '取消重点' : '设为重点'}
                        </button>
                        <button type="button" onClick={() => onSaveSnapshot(activeTopic.id)}>
                          保存快照
                        </button>
                        {[1, 3, 7].map((days) => (
                          <button
                            key={days}
                            type="button"
                            onClick={() =>
                              onSetTrackingStatus(activeTopic.id, 'paused', { pauseDays: days })
                            }
                          >
                            暂停 {days} 天
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => onSetTrackingStatus(activeTopic.id, 'resolved')}
                        >
                          标记已处理
                        </button>
                        <button
                          type="button"
                          onClick={() => onSetTrackingStatus(activeTopic.id, 'closed')}
                        >
                          关闭热点
                        </button>
                      </MoreActions>
                      <EditorialButton
                        variant="secondary"
                        size="sm"
                        icon={<Scale size={13} />}
                        onClick={() => onOpenDebate(activeTopic.id)}
                      >
                        AI 研判
                      </EditorialButton>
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

                  <section aria-label="追踪变化记录" className="space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
                      <h2 className="gn-caption font-semibold text-[var(--ink)]">
                        快照变化时间线 ({activeTopicChanges.length})
                      </h2>
                      {(unreadCountByTopic[activeTopic.id] ?? 0) > 0 && (
                        <EditorialButton
                          variant="ghost"
                          size="sm"
                          icon={<CheckCheck size={13} />}
                          onClick={() => onMarkAllTopicChangesRead(activeTopic.id)}
                        >
                          全部标为已读
                        </EditorialButton>
                      )}
                    </div>

                    {activeTopicChanges.length === 0 ? (
                      <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3 text-[var(--ink-subtle)]">
                        暂无快照变化记录。从更多菜单保存快照或在「实时热点」刷新新来源后，将自动记录增量变化。
                      </p>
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
                                  <span className="rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-semibold text-[var(--accent)]">
                                    未读
                                  </span>
                                )}
                              </div>
                              <p className="gn-caption text-[var(--ink)]">{ch.summary}</p>
                            </div>
                            {!ch.readAt && (
                              <EditorialButton
                                variant="ghost"
                                size="sm"
                                onClick={() => onMarkChangeRead(ch.id)}
                              >
                                已读
                              </EditorialButton>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section aria-label="关联信源列表" className="space-y-2.5">
                    <div className="flex items-center justify-between border-b border-[var(--rule)] pb-2">
                      <h2 className="gn-caption font-semibold text-[var(--ink)]">
                        关联信源 ({activeTopic.sources.length})
                      </h2>
                      <button
                        type="button"
                        onClick={() => onSelectClusterInRealtime(activeTopic.id)}
                        className="gn-meta cursor-pointer font-medium text-[var(--accent)] hover:underline"
                      >
                        在实时热点中查看 →
                      </button>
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
                            >
                              阅读
                            </EditorialButton>
                            {/^https?:\/\//i.test(src.url) && (
                              <button
                                type="button"
                                aria-label={`在浏览器打开 ${src.title}`}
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
                  <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
                    尚未关注任何热点专题
                  </h1>
                  <p className="gn-body text-[var(--ink-muted)]">
                    在「实时热点」中点击任意热点的「关注」或「设为重点」，即可在此追踪后续变化与时间线。
                  </p>
                  <div className="pt-2">
                    <EditorialButton
                      variant="primary"
                      size="md"
                      icon={<Flame size={14} />}
                      onClick={onGoRealtime}
                    >
                      前往实时热点
                    </EditorialButton>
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
                  {savedArticles.length === 0 ? '收藏夹暂无文章' : '当前筛选下暂无收藏文章'}
                </h1>
                <p className="gn-body text-[var(--ink-muted)]">
                  {savedArticles.length === 0
                    ? '在「实时热点」或「平台与频道」阅读正文时点击「收藏」，文章与离线配图将自动保存在本机，随时免网精读。'
                    : '尝试清空搜索关键词或切换标签与已读筛选条件。'}
                </p>
                {savedArticles.length === 0 && (
                  <div className="flex items-center justify-center gap-2.5 pt-2">
                    <EditorialButton
                      variant="primary"
                      size="md"
                      icon={<Flame size={14} />}
                      onClick={onGoRealtime}
                    >
                      浏览实时热点
                    </EditorialButton>
                    <EditorialButton
                      variant="secondary"
                      size="md"
                      icon={<Radio size={14} />}
                      onClick={onGoChannels}
                    >
                      逛逛平台与频道
                    </EditorialButton>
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
          ariaLabel="关注与收藏列表"
          header={<span className="gn-caption font-semibold">{railTitle}</span>}
        >
          {tab === 'highlights' ? (
            <HighlightsRail state={highlightsState} />
          ) : tab === 'topics' ? (
            <div className="space-y-3">
              <GlassTabs
                size="xs"
                className="w-full"
                itemClassName="flex-1"
                aria-label="关注议题筛选"
                value={topicFilter}
                onValueChange={setTopicFilter}
                options={(
                  [
                    ['all', '全部'],
                    ['pinned', '重点'],
                    ['unread', '有更新'],
                    ['archived', '已归档'],
                  ] as const
                ).map(([value, label]) => ({ value, label }))}
              />

              {filteredTracked.length === 0 ? (
                <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/75 p-4 text-center text-[var(--ink-subtle)]">
                  当前筛选下暂无关注专题。
                </p>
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
                  placeholder="搜索收藏标题、标签或备注"
                  aria-label="搜索收藏文章"
                  className="gn-watchlist-search-input"
                />
                {savedSearch && (
                  <button
                    type="button"
                    aria-label="清空收藏搜索"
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
                aria-label="收藏文章筛选"
                value={savedFilter}
                onValueChange={setSavedFilter}
                options={(
                  [
                    ['all', '全部'],
                    ['unread', '未读'],
                    ['read', '已读'],
                  ] as const
                ).map(([value, label]) => ({ value, label }))}
              />

              {allSavedTags.length > 0 && (
                <div className="gn-pill-strip" role="group" aria-label="按收藏标签筛选">
                  <button
                    type="button"
                    aria-pressed={selectedTag === 'all'}
                    onClick={() => setSelectedTag('all')}
                    className={cn(
                      'gn-filter-pill',
                      selectedTag === 'all' && 'gn-filter-pill-active',
                    )}
                  >
                    全部标签
                  </button>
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
                <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/75 p-4 text-center text-[var(--ink-subtle)]">
                  当前筛选下暂无收藏文章。
                </p>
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

function SavedArticleMetaBar({
  item,
  onUpdateMeta,
  onRetryOffline,
  onToast,
}: {
  item: SavedArticleItem
  onUpdateMeta?: (url: string, patch: { tags?: string[]; note?: string }) => void
  onRetryOffline?: (item: SavedArticleItem) => void
  onToast?: (message: string) => void
}) {
  const [addingTag, setAddingTag] = useState(false)
  const [tagDraft, setTagDraft] = useState('')
  const [noteOpen, setNoteOpen] = useState(Boolean(item.note))
  const [noteDraft, setNoteDraft] = useState(item.note ?? '')

  useEffect(() => {
    setNoteDraft(item.note ?? '')
    setNoteOpen(Boolean(item.note))
    setAddingTag(false)
    setTagDraft('')
  }, [item.url, item.note])

  const tags = item.tags ?? []

  const commitTag = () => {
    const clean = tagDraft.trim().replace(/^#+/, '').slice(0, 24)
    setTagDraft('')
    setAddingTag(false)
    if (!clean || tags.includes(clean)) return
    onUpdateMeta?.(item.url, { tags: [...tags, clean] })
    onToast?.(`已添加标签 #${clean}`)
  }

  const removeTag = (target: string) => {
    onUpdateMeta?.(item.url, { tags: tags.filter((t) => t !== target) })
  }

  const saveNote = () => {
    onUpdateMeta?.(item.url, { note: noteDraft })
    onToast?.(noteDraft.trim() ? '已保存收藏备注' : '已清空收藏备注')
  }

  return (
    <div className="gn-saved-meta-bar">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {item.offlineStatus === 'ready' && (
            <span className="gn-offline-badge gn-offline-badge-ready" title="正文与配图已离线锁存">
              <CloudCheck size={12} aria-hidden="true" />
              <span>已离线</span>
            </span>
          )}
          {item.offlineStatus === 'saving' && (
            <span className="gn-offline-badge gn-offline-badge-saving">
              <Loader2 size={12} className="animate-spin" aria-hidden="true" />
              <span>正在离线缓存…</span>
            </span>
          )}
          {item.offlineStatus === 'failed' && (
            <button
              type="button"
              onClick={() => onRetryOffline?.(item)}
              className="gn-offline-badge gn-offline-badge-failed cursor-pointer"
              title="点击重试离线快照"
            >
              <CloudOff size={12} aria-hidden="true" />
              <span>离线失败 · 重试</span>
            </button>
          )}
          {(!item.offlineStatus || item.offlineStatus === 'none') && onRetryOffline && (
            <button
              type="button"
              onClick={() => onRetryOffline(item)}
              className="gn-offline-badge gn-offline-badge-idle cursor-pointer"
              title="立即生成离线快照"
            >
              <RotateCw size={12} aria-hidden="true" />
              <span>缓存离线</span>
            </button>
          )}

          <span className="gn-meta text-[var(--ink-subtle)]" aria-hidden="true">
            |
          </span>

          {tags.map((tag) => (
            <span key={tag} className="gn-saved-tag-chip">
              <Tag size={11} aria-hidden="true" />
              <span>{tag}</span>
              {onUpdateMeta && (
                <button
                  type="button"
                  aria-label={`移除标签 ${tag}`}
                  onClick={() => removeTag(tag)}
                  className="gn-saved-tag-remove"
                >
                  <X size={11} />
                </button>
              )}
            </span>
          ))}

          {onUpdateMeta &&
            (addingTag ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  commitTag()
                }}
                className="inline-flex items-center gap-1"
              >
                <input
                  type="text"
                  autoFocus
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  onBlur={commitTag}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setAddingTag(false)
                      setTagDraft('')
                    }
                  }}
                  placeholder="输入标签后回车"
                  aria-label="新增收藏标签"
                  className="gn-saved-tag-input"
                />
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setAddingTag(true)}
                className="gn-filter-pill"
              >
                <Plus size={12} aria-hidden="true" />
                <span>标签</span>
              </button>
            ))}
        </div>

        {onUpdateMeta && (
          <button
            type="button"
            aria-expanded={noteOpen}
            onClick={() => setNoteOpen((prev) => !prev)}
            className={cn('gn-filter-pill', noteOpen && 'gn-filter-pill-active')}
          >
            <StickyNote size={12} aria-hidden="true" />
            <span>{item.note ? '备注已填' : '添加备注'}</span>
          </button>
        )}
      </div>

      {noteOpen && onUpdateMeta && (
        <div className="mt-2 flex items-start gap-2">
          <textarea
            rows={2}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder="记录收藏这篇文章的原因、要点或后续跟进…"
            aria-label="收藏文章备注"
            className="gn-watchlist-note-textarea flex-1"
          />
          <EditorialButton
            variant="secondary"
            size="sm"
            disabled={noteDraft.trim() === (item.note ?? '').trim()}
            onClick={saveNote}
          >
            保存备注
          </EditorialButton>
        </div>
      )}
    </div>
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
  return (
    <button
      type="button"
      className="gn-feed-row"
      aria-current={active ? 'true' : undefined}
      onClick={() => onSelect(cluster.id)}
    >
      <ListTitleText text={cluster.headline} settings={settings} />
      <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]">
        {getClusterCategoryTheme(cluster).label} · {pinned ? '重点 · ' : ''}
        {unread ? unread + ' 条未读' : formatRelativeTimeZh(cluster.updatedAt)}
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
  const offlineHint =
    item.offlineStatus === 'ready'
      ? ' · 已离线'
      : item.offlineStatus === 'saving'
        ? ' · 缓存中'
        : item.offlineStatus === 'failed'
          ? ' · 离线失败'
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
          {displaySourceName(item)} · {formatRelativeTimeZh(item.savedAt)}收藏
          {!isRead && ' · 未读'}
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
        aria-label={'取消收藏 ' + item.title}
        className="gn-icon-btn gn-row-action absolute top-2 right-2 size-7"
        onClick={() => onRemove(savedToSourceItem(item), item.clusterId)}
      >
        <Trash2 size={14} />
      </button>
    </div>
  )
})
