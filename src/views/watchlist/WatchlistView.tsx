import { GlassTabs } from '@/components/liquid-glass'
import { EMPTY_VISIBLE_RANGE, RAIL_ROW_HEIGHT, VirtualList } from '@/components/common/VirtualList'
import { useVisibleTitleTranslation } from '@/lib/use-visible-title-translation'
import { BilingualText, ListTitleText } from '@/components/common/BilingualText'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Bookmark,
  BookOpen,
  CheckCheck,
  ExternalLink,
  Eye,
  Flame,
  Radio,
  Scale,
  Trash2,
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
import { cn } from '@/lib/utils'

import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'

const getTopicTitle = (item: TopicCluster) => item.headline
const getSavedTitle = (item: SavedArticleItem) => item.title
const getTopicKey = (item: TopicCluster) => item.id
const getSavedKey = (item: SavedArticleItem) => item.id

type WatchTab = 'topics' | 'saved'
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
  const [selectedTopicId, setSelectedTopicId] = useState<string>('')
  const [selectedSavedUrl, setSelectedSavedUrl] = useState<string>('')
  const [readingTopicSource, setReadingTopicSource] = useState<SourceItem | null>(null)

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
    if (savedFilter === 'all') return savedArticles
    if (savedFilter === 'unread') return savedArticles.filter((item) => !item.readAt)
    return savedArticles.filter((item) => Boolean(item.readAt))
  }, [savedArticles, savedFilter])

  useVisibleTitleTranslation(filteredTracked, range, settings, getTopicTitle, tab === 'topics' && !rightRailCollapsed && !webViewSuppressed)
  useVisibleTitleTranslation(filteredSaved, range, settings, getSavedTitle, tab === 'saved' && !rightRailCollapsed && !webViewSuppressed)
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
    if (tab === 'saved' && activeSaved && !activeSaved.readAt) {
      onMarkArticleRead(activeSaved.url)
    }
  }, [activeSaved, onMarkArticleRead, tab])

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

  return (
    <SplitWorkspace railPosition="left"
      collapsed={rightRailCollapsed}
      main={
        <section
          aria-label="关注与收藏内容区"
          className="gn-sheet flex h-full flex-col overflow-hidden"
        >
          {tab === 'topics' ? (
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
                      <EditorialButton variant="ghost" size="sm" icon={<Eye size={13} />}
                        aria-pressed={trackings[activeTopic.id]?.status === 'watching'}
                        onClick={() => onSetTrackingStatus(activeTopic.id,
                          trackings[activeTopic.id]?.status === 'watching' ? 'untracked' : 'watching')}>
                        {trackings[activeTopic.id]?.status === 'watching' ? '关注中' : '恢复关注'}
                      </EditorialButton>
                      <MoreActions label="关注议题更多">
                        <button type="button" onClick={() => onTogglePin(activeTopic.id)}>
                          {trackings[activeTopic.id]?.pinned ? '取消重点' : '设为重点'}
                        </button>
                        <button type="button" onClick={() => onSaveSnapshot(activeTopic.id)}>保存快照</button>
                        {[1, 3, 7].map((days) => (
                          <button key={days} type="button"
                            onClick={() => onSetTrackingStatus(activeTopic.id, 'paused', { pauseDays: days })}>暂停 {days} 天</button>
                        ))}
                        <button type="button" onClick={() => onSetTrackingStatus(activeTopic.id, 'resolved')}>标记已处理</button>
                        <button type="button" onClick={() => onSetTrackingStatus(activeTopic.id, 'closed')}>关闭热点</button>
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
                      {settings ? <BilingualText inline text={activeTopic.headline} unitId={activeTopic.id} fieldKind="title" settings={settings} /> : activeTopic.headline}
                    </h1>
                    {distinctSummary && <p className="gn-lead mt-2.5 text-[var(--ink-muted)]">{settings ? <BilingualText inline text={distinctSummary} unitId={activeTopic.id} fieldKind="excerpt" settings={settings} /> : distinctSummary}</p>}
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
                              <PlatformBadge platform={src.platform} label={src.platform === 'rss' ? src.sourceLabel : undefined} size="sm" />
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
            />
          ) : (
            <div className="flex h-full items-center justify-center p-8 text-center">
              <div className="max-w-md space-y-3">
                <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
                  收藏夹暂无文章
                </h1>
                <p className="gn-body text-[var(--ink-muted)]">
                  在「实时热点」或「平台与频道」阅读正文时点击「收藏」，文章与离线正文将保存在本机，随时免网精读。
                </p>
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
              </div>
            </div>
          )}
        </section>
      }
      rail={
        <RailColumn
          scrollRef={scrollRef}
          ariaLabel="关注与收藏列表"
          header={<span className="gn-caption font-semibold">{tab === 'topics' ? '关注议题' : '收藏文章'}</span>}
        >
          {tab === 'topics' ? (
            <div className="space-y-3">
              <GlassTabs size="xs" className="w-full" itemClassName="flex-1"
                aria-label="关注议题筛选" value={topicFilter} onValueChange={setTopicFilter}
                options={([
                    ['all', '全部'],
                    ['pinned', '重点'],
                    ['unread', '有更新'],
                    ['archived', '已归档'],
                  ] as const).map(([value, label]) => ({ value, label }))} />

              {filteredTracked.length === 0 ? (
                <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/75 p-4 text-center text-[var(--ink-subtle)]">
                  当前筛选下暂无关注专题。
                </p>
              ) : (
                <VirtualList items={filteredTracked} getKey={getTopicKey} scrollRef={scrollRef}
                  estimateItemHeight={RAIL_ROW_HEIGHT} enabled={!rightRailCollapsed} onVisibleRangeChange={setRange}
                  selectedIndex={filteredTracked.findIndex((item) => item.id === activeTopic?.id)}
                  renderRow={(cluster) => (
                    <TrackedRow cluster={cluster} active={activeTopic?.id === cluster.id} settings={settings}
                      pinned={Boolean(trackings[cluster.id]?.pinned)} unread={unreadCountByTopic[cluster.id] ?? 0}
                      onSelect={setSelectedTopicId} />
                  )}
                />
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <GlassTabs size="xs" className="w-full" itemClassName="flex-1"
                aria-label="收藏文章筛选" value={savedFilter} onValueChange={setSavedFilter}
                options={([
                    ['all', '全部'],
                    ['unread', '未读'],
                    ['read', '已读'],
                  ] as const).map(([value, label]) => ({ value, label }))} />

              {filteredSaved.length === 0 ? (
                <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/75 p-4 text-center text-[var(--ink-subtle)]">
                  当前筛选下暂无收藏文章。
                </p>
              ) : (
                <VirtualList items={filteredSaved} getKey={getSavedKey} scrollRef={scrollRef}
                  estimateItemHeight={RAIL_ROW_HEIGHT} enabled={!rightRailCollapsed} onVisibleRangeChange={setRange}
                  selectedIndex={filteredSaved.findIndex((item) => item.url === activeSaved?.url)}
                  renderRow={(item) => (
                    <SavedRow item={item} active={activeSaved?.url === item.url} settings={settings}
                      onSelect={setSelectedSavedUrl} onRemove={onToggleSaveArticle} />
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

const TrackedRow = memo(function TrackedRow({ cluster, active, settings, pinned, unread, onSelect }: {
  cluster: TopicCluster
  active: boolean
  settings?: SettingsV1
  pinned: boolean
  unread: number
  onSelect: (id: string) => void
}) {
  return (
    <button type="button" className="gn-feed-row" aria-current={active ? 'true' : undefined}
      onClick={() => onSelect(cluster.id)}>
      <ListTitleText text={cluster.headline} settings={settings} />
      <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]">
        {getClusterCategoryTheme(cluster).label} · {pinned ? '重点 · ' : ''}
        {unread ? unread + ' 条未读' : formatRelativeTimeZh(cluster.updatedAt)}
      </span>
    </button>
  )
})

const SavedRow = memo(function SavedRow({ item, active, settings, onSelect, onRemove }: {
  item: SavedArticleItem
  active: boolean
  settings?: SettingsV1
  onSelect: (url: string) => void
  onRemove: (item: SourceItem, clusterId?: string) => void
}) {
  return (
    <div className="group relative">
      <button type="button" aria-current={active ? 'true' : undefined}
        className="gn-feed-row pr-10" onClick={() => onSelect(item.url)}>
        <ListTitleText text={item.title} settings={settings} />
        <span className="gn-meta mt-1 block truncate text-[var(--ink-subtle)]">
          {displaySourceName(item)} · {formatRelativeTimeZh(item.savedAt)}收藏{!item.readAt && ' · 未读'}
        </span>
      </button>
      <button type="button" aria-label={'取消收藏 ' + item.title}
        className="gn-icon-btn gn-row-action absolute top-2 right-2 size-7"
        onClick={() => onRemove(savedToSourceItem(item), item.clusterId)}>
        <Trash2 size={14} />
      </button>
    </div>
  )
})
