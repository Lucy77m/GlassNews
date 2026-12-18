import { useEffect, useMemo, useRef, useState, type TouchEvent } from 'react'
import { AlertTriangle, Bookmark, CheckCheck, Globe, MessageSquareWarning, RefreshCw, Search, X } from 'lucide-react'
import { filterByKeywordBlocklist } from '@/core'
import { cn } from '@/lib/utils'
import type { FrontPageOverview } from '@/contracts/front-page'
import {
  buildMobileFrontPageOverview,
  searchMobileLocal,
  type MobileSearchResults,
  type OfflinePackProgress,
  type ReadMobileArticleInput,
} from '@/mobile/engine'
import type {
  MobileAdapterStateRow,
  MobileBookmarkRow,
  MobileRepository,
  MobileSettings,
  MobileSourceRow,
  MobileTopicRow,
  MobileTopicRumorStateRow,
  MobileTopicSourceRow,
} from '@/mobile/storage'
import { MobileHotFrontPage } from './MobileHotFrontPage'
import { SpotlightText } from './SpotlightText'
import { SwipeableMobileRow } from './SwipeableMobileRow'
import { formatHonestMobileTime, type MobileTranslateFn } from './time-format'

export type MobileHotCategory =
  | 'all'
  | 'ai'
  | 'tech'
  | 'finance'
  | 'society'
  | 'global'
  | 'culture'
  | 'sports'

export type MobileHotSort = 'heat' | 'latest' | 'gap'

const PAGE_SIZE = 40

interface MobileHotTabProps {
  repo: MobileRepository | null
  settings: MobileSettings
  topics: MobileTopicRow[]
  sources: MobileSourceRow[]
  topicSources: MobileTopicSourceRow[]
  adapterStates: MobileAdapterStateRow[]
  bookmarks: MobileBookmarkRow[]
  readKeys: Set<string>
  syncing: boolean
  offlinePackProgress: OfflinePackProgress | null
  t: MobileTranslateFn
  onRefresh: () => void
  onSwitchToGlobal: () => void
  onDismissGlobalHint: () => void
  onOpenTopic: (topicId: string) => void
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
  onOpenDiagnostics: () => void
  onOpenRumorDesk: () => void
  onToggleHideRumors: () => void
  onToggleBookmark: (source: MobileSourceRow, topicId?: string | null) => void
  onMarkRead?: (source: MobileSourceRow) => void | Promise<void>
  onUnmarkRead?: (itemKey: string) => void | Promise<void>
  onMarkReadByScope: (scope: 'older-24h' | 'all') => void
  onRunOfflinePack: (items: ReadMobileArticleInput[]) => void
}

const CATEGORIES: Array<{ id: MobileHotCategory; labelKey: Parameters<MobileTranslateFn>[0] }> = [
  { id: 'all', labelKey: 'mobile.hot.catAll' },
  { id: 'ai', labelKey: 'mobile.hot.catAi' },
  { id: 'tech', labelKey: 'mobile.hot.catTech' },
  { id: 'finance', labelKey: 'mobile.hot.catFinance' },
  { id: 'society', labelKey: 'mobile.hot.catSociety' },
  { id: 'global', labelKey: 'mobile.hot.catGlobal' },
  { id: 'culture', labelKey: 'mobile.hot.catCulture' },
  { id: 'sports', labelKey: 'mobile.hot.catSports' },
]

export function MobileHotTab({
  repo,
  settings,
  topics,
  sources,
  topicSources,
  adapterStates,
  bookmarks,
  readKeys,
  syncing,
  offlinePackProgress,
  t,
  onRefresh,
  onSwitchToGlobal,
  onDismissGlobalHint,
  onOpenTopic,
  onOpenReader,
  onOpenDiagnostics,
  onOpenRumorDesk,
  onToggleHideRumors,
  onToggleBookmark,
  onMarkRead,
  onUnmarkRead,
  onMarkReadByScope,
  onRunOfflinePack,
}: MobileHotTabProps) {
  const [category, setCategory] = useState<MobileHotCategory>('all')
  const [sortBy, setSortBy] = useState<MobileHotSort>('heat')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<MobileSearchResults | null>(null)
  const [pullDistance, setPullDistance] = useState(0)
  const [frontPageOverview, setFrontPageOverview] = useState<FrontPageOverview | null>(null)
  const [rumorStates, setRumorStates] = useState<MobileTopicRumorStateRow[]>([])
  const pullStartYRef = useRef<number | null>(null)

  useEffect(() => {
    if (!repo) return
    let active = true
    void buildMobileFrontPageOverview(repo).then((overview) => {
      if (active) setFrontPageOverview(overview)
    })
    return () => {
      active = false
    }
  }, [repo, topics, sources])

  useEffect(() => {
    if (!repo) return
    let active = true
    void repo.listTopicRumorStates().then((rows) => {
      if (active) setRumorStates(rows)
    })
    return () => {
      active = false
    }
  }, [repo, topics])

  useEffect(() => {
    setVisibleCount(PAGE_SIZE)
  }, [category, sortBy, unreadOnly])

  const handleTouchStart = (e: TouchEvent<HTMLElement>) => {
    if (syncing || e.touches.length !== 1) return
    if (typeof window !== 'undefined' && window.scrollY > 2) return
    pullStartYRef.current = e.touches[0]?.clientY ?? null
  }

  const handleTouchMove = (e: TouchEvent<HTMLElement>) => {
    if (pullStartYRef.current === null || syncing) return
    const currentY = e.touches[0]?.clientY ?? 0
    const delta = currentY - pullStartYRef.current
    if (delta <= 0) {
      setPullDistance(0)
      return
    }
    setPullDistance(Math.min(96, Math.round(delta * 0.5)))
  }

  const handleTouchEnd = () => {
    if (pullStartYRef.current === null) return
    const shouldRefresh = pullDistance >= 64 && !syncing
    pullStartYRef.current = null
    setPullDistance(0)
    if (shouldRefresh) {
      onRefresh()
    }
  }

  const showNonZhBanner =
    settings.locale !== 'zh-CN' &&
    settings.networkMode === 'cn-direct' &&
    !settings.dismissedGlobalHint

  const failedAdaptersCount = useMemo(
    () => adapterStates.filter((s) => s.consecutive_failures > 0).length,
    [adapterStates],
  )

  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources])

  const topicSourceMap = useMemo(() => {
    const map = new Map<string, MobileSourceRow[]>()
    for (const link of topicSources) {
      const src = sourceMap.get(link.source_id)
      if (!src) continue
      const list = map.get(link.topic_id) ?? []
      list.push(src)
      map.set(link.topic_id, list)
    }
    return map
  }, [topicSources, sourceMap])

  const bookmarkedUrls = useMemo(
    () => new Set(bookmarks.map((b) => b.normalized_url)),
    [bookmarks],
  )

  useEffect(() => {
    if (!repo || !searchOpen || !searchQuery.trim()) {
      setSearchResults(null)
      return
    }
    let active = true
    void searchMobileLocal(repo, searchQuery, 25).then((res) => {
      if (active) setSearchResults(res)
    })
    return () => {
      active = false
    }
  }, [repo, searchOpen, searchQuery])

  const unmutedTopics = useMemo(
    () =>
      filterByKeywordBlocklist(
        topics,
        settings.mutedKeywords,
        (topic) => `${topic.headline} ${topic.neutral_summary}`,
      ),
    [topics, settings.mutedKeywords],
  )

  const mutedCount = Math.max(0, topics.length - unmutedTopics.length)

  const rumorByTopic = useMemo(
    () => new Map(rumorStates.map((r) => [r.topic_id, r.effective_state])),
    [rumorStates],
  )

  const feedTopics = useMemo(() => {
    if (!settings.hideUnverifiedRumorsInFeed) return unmutedTopics
    return unmutedTopics.filter((topic) => rumorByTopic.get(topic.id) !== 'unverified')
  }, [unmutedTopics, settings.hideUnverifiedRumorsInFeed, rumorByTopic])

  const rumorBadgeKey = (topicId: string): Parameters<MobileTranslateFn>[0] | null => {
    const state = rumorByTopic.get(topicId)
    if (state === 'unverified') return 'mobile.a3.rumor.badge'
    if (state === 'debunked') return 'mobile.a3.rumorDesk.status.debunked'
    if (state === 'confirmed') return 'mobile.a3.rumorDesk.status.confirmed'
    return null
  }

  const frontPageStories = useMemo(() => {
    return [...feedTopics]
      .map((topic) => {
        const linked = topicSourceMap.get(topic.id) ?? []
        const distinctPlatforms = new Set(linked.map((s) => s.source_label || s.platform)).size
        return {
          topic,
          distinctPlatforms: Math.max(1, distinctPlatforms),
          sourceCount: linked.length,
        }
      })
      .sort(
        (a, b) =>
          b.distinctPlatforms - a.distinctPlatforms || b.topic.heat_index - a.topic.heat_index,
      )
      .slice(0, 3)
  }, [feedTopics, topicSourceMap])

  const filteredTopics = useMemo(() => {
    const list = feedTopics.filter((topic) => {
      if (category === 'ai') {
        if (topic.is_ai_related !== 1 && topic.category !== 'ai') return false
      } else if (category !== 'all' && topic.category !== category) {
        return false
      }
      if (unreadOnly) {
        const linked = topicSourceMap.get(topic.id) ?? []
        const lead = linked[0]
        if (lead && readKeys.has(lead.normalized_url)) return false
      }
      return true
    })
    return [...list].sort((a, b) => {
      if (sortBy === 'latest') return b.updated_at.localeCompare(a.updated_at)
      if (sortBy === 'gap') return b.temperature_gap_score - a.temperature_gap_score
      return b.heat_index - a.heat_index
    })
  }, [feedTopics, category, unreadOnly, topicSourceMap, readKeys, sortBy])

  const handleFrontPageOfflinePack = () => {
    const targets: ReadMobileArticleInput[] = []
    const seen = new Set<string>()
    const candidates = [
      ...frontPageStories.map((e) => e.topic),
      ...filteredTopics.slice(0, 15),
    ]
    for (const topic of candidates) {
      const lead = (topicSourceMap.get(topic.id) ?? [])[0]
      if (!lead || seen.has(lead.normalized_url)) continue
      seen.add(lead.normalized_url)
      targets.push({ url: lead.url, title: lead.title, topicId: topic.id })
      if (targets.length >= 15) break
    }
    onRunOfflinePack(targets)
  }

  const visibleTopics = filteredTopics.slice(0, visibleCount)
  const remainingCount = Math.max(0, filteredTopics.length - visibleTopics.length)
  const hasSearchQuery = searchOpen && searchQuery.trim().length > 0

  return (
    <section
      className="space-y-4"
      aria-label={t('mobile.nav.hot')}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {pullDistance > 12 ? (
        <div
          className="flex items-center justify-center gap-1.5 py-1 text-xs text-[var(--muted)]"
          style={{ height: `${Math.min(44, Math.round(pullDistance * 0.55))}px` }}
          data-testid="mobile-pull-to-refresh-indicator"
        >
          <RefreshCw
            className={cn(
              'h-3.5 w-3.5 transition-transform',
              pullDistance >= 64 && 'rotate-180 text-[var(--ink)]',
            )}
          />
          <span>{t('mobile.sync.refresh')}</span>
        </div>
      ) : null}

      {showNonZhBanner ? (
        <div
          className="gn-mobile-card flex flex-col gap-2 border-[var(--rule-strong)] p-3 text-xs"
          data-testid="mobile-cn-direct-hint"
        >
          <div className="flex items-start gap-2">
            <Globe className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink)]" />
            <p className="flex-1 leading-relaxed text-[var(--ink)]">
              {t('mobile.mode.cnDirectHint')}
            </p>
            <button
              type="button"
              onClick={onDismissGlobalHint}
              className="gn-mobile-touch -mr-1 -mt-1 inline-flex items-center justify-center rounded-full p-1 text-[var(--muted)]"
              aria-label={t('mobile.mode.dismiss')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div>
            <button
              type="button"
              onClick={onSwitchToGlobal}
              className="gn-mobile-touch rounded-full border border-[var(--ink)] bg-[var(--ink)] px-3.5 text-xs font-medium text-[var(--canvas)]"
            >
              {t('mobile.mode.switchToGlobal')}
            </button>
          </div>
        </div>
      ) : null}

      {failedAdaptersCount > 0 ? (
        <button
          type="button"
          onClick={onOpenDiagnostics}
          className="gn-mobile-touch flex w-full items-center gap-2 rounded-lg border border-[var(--rule-strong)] bg-[var(--sheet)] px-3 py-2 text-left text-xs text-[var(--ink)]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="truncate">
            {t('mobile.hot.partialBanner', { failed: failedAdaptersCount })}
          </span>
        </button>
      ) : null}

      <div className="flex items-center gap-2">
        <div className="gn-mobile-no-scrollbar flex flex-1 gap-1.5 overflow-x-auto pb-0.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={cn(
                'gn-mobile-touch shrink-0 rounded-full border px-3.5 text-xs font-medium',
                category === cat.id
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                  : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink)]',
              )}
            >
              {t(cat.labelKey)}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            setSearchOpen((prev) => !prev)
            if (searchOpen) setSearchQuery('')
          }}
          className={cn(
            'gn-mobile-touch inline-flex shrink-0 items-center justify-center rounded-full border px-2.5',
            searchOpen
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
              : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink)]',
          )}
          aria-label={t('mobile.hot.searchPlaceholder')}
        >
          {searchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
        </button>
      </div>

      {searchOpen ? (
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t('mobile.hot.searchPlaceholder')}
          className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--sheet)] px-3.5 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
        />
      ) : null}

      {hasSearchQuery && searchResults ? (
        <div className="space-y-3" data-testid="mobile-search-results">
          {searchResults.topics.length === 0 && searchResults.sources.length === 0 ? (
            <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
              {t('mobile.hot.searchEmpty')}
            </div>
          ) : (
            <>
              {searchResults.topics.map((topic) => (
                <article key={topic.id} className="gn-mobile-card p-3.5">
                  <button
                    type="button"
                    onClick={() => onOpenTopic(topic.id)}
                    className="w-full text-left"
                  >
                    <h3 className="gn-mobile-masthead-title text-base font-semibold">
                      <SpotlightText text={topic.headline} keywords={settings.spotlightKeywords} />
                    </h3>
                    {topic.neutral_summary ? (
                      <p className="mt-1 line-clamp-2 text-xs text-[var(--muted)]">
                        {topic.neutral_summary}
                      </p>
                    ) : null}
                  </button>
                </article>
              ))}
              {searchResults.sources.map((src) => (
                <article key={src.id} className="gn-mobile-card p-3.5">
                  <button
                    type="button"
                    onClick={() => onOpenReader(src.url, src.title, null)}
                    className="w-full text-left"
                  >
                    <p className="text-xs text-[var(--muted)]">{src.source_label || src.platform}</p>
                    <h3 className="mt-0.5 text-sm font-medium text-[var(--ink)]">
                      <SpotlightText text={src.title} keywords={settings.spotlightKeywords} />
                    </h3>
                  </button>
                </article>
              ))}
            </>
          )}
        </div>
      ) : topics.length === 0 ? (
        <div className="gn-mobile-card p-6 text-center" data-testid="mobile-empty-state">
          <p className="font-medium text-[var(--ink)]">{t('mobile.sync.emptyTitle')}</p>
          <p className="mt-1 text-sm text-[var(--muted)]">{t('mobile.sync.emptyDesc')}</p>
          <button
            type="button"
            disabled={syncing}
            onClick={onRefresh}
            className="gn-mobile-touch mt-4 rounded-full border border-[var(--rule-strong)] px-5 text-sm font-medium disabled:opacity-60"
          >
            {t('mobile.sync.retry')}
          </button>
        </div>
      ) : (
        <>
          {category === 'all' ? (
            <MobileHotFrontPage
              overview={frontPageOverview}
              spotlightKeywords={settings.spotlightKeywords}
              offlinePackProgress={offlinePackProgress}
              t={t}
              onOpenTopic={onOpenTopic}
              onRunOfflinePack={handleFrontPageOfflinePack}
            />
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenRumorDesk}
              className="gn-mobile-capsule gap-1.5"
              data-testid="mobile-open-rumor-desk"
            >
              <MessageSquareWarning className="h-3.5 w-3.5" />
              {t('mobile.a3.rumorDesk.title')}
            </button>
            <button
              type="button"
              onClick={onToggleHideRumors}
              className="gn-mobile-capsule gap-1.5"
              data-testid="mobile-toggle-hide-rumors"
            >
              {settings.hideUnverifiedRumorsInFeed
                ? t('mobile.a3.rumor.show')
                : t('mobile.a3.rumor.hide')}
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                <span>{t('mobile.channels.itemsCount', { count: filteredTopics.length })}</span>
                {mutedCount > 0 ? (
                  <span data-testid="mobile-muted-count">
                    · {t('mobile.a2.hot.mutedCount', { count: mutedCount })}
                  </span>
                ) : null}
              </div>
              <div className="flex gap-1">
                {(
                  [
                    { id: 'heat', key: 'mobile.hot.sortHeat' },
                    { id: 'latest', key: 'mobile.hot.sortLatest' },
                    { id: 'gap', key: 'mobile.hot.sortGap' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSortBy(s.id)}
                    className={cn(
                      'gn-mobile-touch rounded-full border px-3 text-xs',
                      sortBy === s.id
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                        : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--muted)]',
                    )}
                  >
                    {t(s.key)}
                  </button>
                ))}
              </div>
            </div>

            <div className="gn-mobile-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                aria-pressed={unreadOnly}
                onClick={() => setUnreadOnly((prev) => !prev)}
                className={cn(
                  'gn-mobile-touch shrink-0 rounded-full border px-3 text-xs font-medium',
                  unreadOnly
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                    : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink)]',
                )}
                data-testid="mobile-unread-only-btn"
              >
                {t('mobile.a2.hot.unreadOnly')}
              </button>
              <button
                type="button"
                onClick={() => onMarkReadByScope('older-24h')}
                className="gn-mobile-touch inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--rule)] bg-[var(--sheet)] px-3 text-xs text-[var(--muted)]"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>{t('mobile.a2.hot.markOlder24h')}</span>
              </button>
              <button
                type="button"
                onClick={() => onMarkReadByScope('all')}
                className="gn-mobile-touch inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--rule)] bg-[var(--sheet)] px-3 text-xs text-[var(--muted)]"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>{t('mobile.a2.hot.markAllRead')}</span>
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {visibleTopics.map((topic) => {
              const linked = topicSourceMap.get(topic.id) ?? []
              const lead = linked[0]
              const isRead = lead ? readKeys.has(lead.normalized_url) : false
              const isBookmarked = lead ? bookmarkedUrls.has(lead.normalized_url) : false
              return (
                <SwipeableMobileRow
                  key={topic.id}
                  enabled={settings.swipeGesturesEnabled && Boolean(lead)}
                  t={t}
                  onSwipeLeft={lead && !isRead ? () => onMarkRead?.(lead) : undefined}
                  leftMessage={t('mobile.a4.swipe.markRead')}
                  onUndoLeft={lead ? () => onUnmarkRead?.(lead.normalized_url) : undefined}
                  onSwipeRight={lead ? () => onToggleBookmark(lead, topic.id) : undefined}
                  rightMessage={
                    isBookmarked
                      ? t('mobile.a4.swipe.unbookmark')
                      : t('mobile.a4.swipe.bookmark')
                  }
                  onUndoRight={lead ? () => onToggleBookmark(lead, topic.id) : undefined}
                  testId="hot-swipeable-row"
                >
                <article
                  className={cn('gn-mobile-card p-3.5', isRead && 'opacity-70')}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenTopic(topic.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <h3 className="gn-mobile-masthead-title text-base font-semibold leading-snug">
                        <SpotlightText text={topic.headline} keywords={settings.spotlightKeywords} />
                      </h3>
                      {topic.neutral_summary ? (
                        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[var(--muted)]">
                          {topic.neutral_summary}
                        </p>
                      ) : null}
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                        <span>{t('mobile.hot.sourceCountBadge', { count: linked.length })}</span>
                        {rumorBadgeKey(topic.id) ? (
                          <span
                            className="rounded-full border border-[var(--rule-strong)] bg-[var(--canvas)] px-2 py-0.5 text-xs text-[var(--ink)]"
                            data-testid="topic-rumor-badge"
                          >
                            {t(rumorBadgeKey(topic.id)!)}
                          </span>
                        ) : null}
                        {lead ? <span>· {formatHonestMobileTime(lead, t)}</span> : null}
                      </div>
                    </button>
                    {lead ? (
                      <button
                        type="button"
                        onClick={() => onToggleBookmark(lead, topic.id)}
                        className="gn-mobile-touch -mr-1 -mt-1 inline-flex shrink-0 items-center justify-center rounded-full p-2 text-[var(--muted)]"
                        aria-label={
                          isBookmarked ? t('mobile.reader.bookmarked') : t('mobile.reader.bookmark')
                        }
                      >
                        <Bookmark
                          className={cn('h-4 w-4', isBookmarked && 'fill-current text-[var(--ink)]')}
                        />
                      </button>
                    ) : null}
                  </div>
                </article>
                </SwipeableMobileRow>
              )
            })}
          </div>

          {remainingCount > 0 ? (
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
              className="gn-mobile-touch w-full rounded-xl border border-[var(--rule-strong)] bg-[var(--sheet)] text-xs font-medium text-[var(--ink)]"
              data-testid="mobile-hot-load-more"
            >
              {t('mobile.a2.hot.loadMore', { remaining: remainingCount })}
            </button>
          ) : null}
        </>
      )}
    </section>
  )
}
