import { useMobileHotFeed } from '@/mobile/hooks/useMobileHotFeed'
import type { OfflinePackProgress, ReadMobileArticleInput } from '@/mobile/engine'
import type {
  MobileAdapterStateRow,
  MobileBookmarkRow,
  MobileRepository,
  MobileSettings,
  MobileSourceRow,
  MobileTopicRow,
  MobileTopicSourceRow,
} from '@/mobile/storage'
import { MobileHotControls } from './MobileHotControls'
import { MobileHotFrontPage } from './MobileHotFrontPage'
import { MobileHotNotices } from './MobileHotNotices'
import { MobileHotSearchPanel } from './MobileHotSearchPanel'
import { MobileHotTopicCard } from './MobileHotTopicCard'
import type { MobileTranslateFn } from './time-format'

export type { MobileHotCategory } from './MobileHotSearchPanel'
export type MobileHotSort = 'heat' | 'latest' | 'gap'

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

/** Stage A4 W6 — slimmed hot tab: state/feed logic lives in useMobileHotFeed, rows & toolbars extracted. */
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
  const feed = useMobileHotFeed({
    repo,
    settings,
    topics,
    sources,
    topicSources,
    adapterStates,
    bookmarks,
    readKeys,
    syncing,
    onRefresh,
    onRunOfflinePack,
  })

  return (
    <section
      className="space-y-4"
      aria-label={t('mobile.nav.hot')}
      onTouchStart={feed.handleTouchStart}
      onTouchMove={feed.handleTouchMove}
      onTouchEnd={feed.handleTouchEnd}
      onTouchCancel={feed.handleTouchEnd}
    >
      <MobileHotNotices
        pullDistance={feed.pullDistance}
        syncing={syncing}
        showNonZhBanner={feed.showNonZhBanner}
        failedAdaptersCount={feed.failedAdaptersCount}
        t={t}
        onRefresh={onRefresh}
        onSwitchToGlobal={onSwitchToGlobal}
        onDismissGlobalHint={onDismissGlobalHint}
        onOpenDiagnostics={onOpenDiagnostics}
      />

      <MobileHotSearchPanel
        open={feed.searchOpen}
        query={feed.searchQuery}
        results={feed.searchResults}
        category={feed.category}
        spotlightKeywords={settings.spotlightKeywords}
        t={t}
        onSelectCategory={feed.setCategory}
        onToggleSearch={() => {
          feed.setSearchOpen((prev: boolean) => !prev)
          if (feed.searchOpen) feed.setSearchQuery('')
        }}
        onQueryChange={feed.setSearchQuery}
        onOpenTopic={onOpenTopic}
        onOpenReader={onOpenReader}
      />

      {!feed.showSearchResults && topics.length === 0 ? (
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
      ) : null}

      {!feed.showSearchResults && topics.length > 0 ? (
        <>
          {feed.category === 'all' ? (
            <MobileHotFrontPage
              overview={feed.frontPageOverview}
              spotlightKeywords={settings.spotlightKeywords}
              offlinePackProgress={offlinePackProgress}
              t={t}
              onOpenTopic={onOpenTopic}
              onRunOfflinePack={feed.handleFrontPageOfflinePack}
            />
          ) : null}

          <MobileHotControls
            hideUnverifiedRumorsInFeed={settings.hideUnverifiedRumorsInFeed}
            itemCount={feed.filteredTopics.length}
            mutedCount={feed.mutedCount}
            sortBy={feed.sortBy}
            unreadOnly={feed.unreadOnly}
            t={t}
            onOpenRumorDesk={onOpenRumorDesk}
            onToggleHideRumors={onToggleHideRumors}
            onSetSortBy={feed.setSortBy}
            onToggleUnreadOnly={() => feed.setUnreadOnly((prev: boolean) => !prev)}
            onMarkReadByScope={onMarkReadByScope}
          />

          <div className="space-y-3">
            {feed.visibleTopics.map((topic) => {
              const linked = feed.topicSourceMap.get(topic.id) ?? []
              const lead = linked[0]
              const badgeKey = feed.rumorBadgeKey(topic.id)
              return (
                <MobileHotTopicCard
                  key={topic.id}
                  topic={topic}
                  lead={lead}
                  linkedCount={linked.length}
                  isRead={lead ? readKeys.has(lead.normalized_url) : false}
                  isBookmarked={lead ? feed.bookmarkedUrls.has(lead.normalized_url) : false}
                  rumorBadge={badgeKey ? t(badgeKey) : null}
                  swipeEnabled={settings.swipeGesturesEnabled}
                  spotlightKeywords={settings.spotlightKeywords}
                  t={t}
                  onOpenTopic={onOpenTopic}
                  onToggleBookmark={onToggleBookmark}
                  onMarkRead={onMarkRead}
                  onUnmarkRead={onUnmarkRead}
                />
              )
            })}
          </div>

          {feed.remainingCount > 0 ? (
            <button
              type="button"
              onClick={feed.loadMore}
              className="gn-mobile-touch w-full rounded-xl border border-[var(--rule-strong)] bg-[var(--sheet)] text-xs font-medium text-[var(--ink)]"
              data-testid="mobile-hot-load-more"
            >
              {t('mobile.a2.hot.loadMore', { remaining: feed.remainingCount })}
            </button>
          ) : null}
        </>
      ) : null}
    </section>
  )
}
