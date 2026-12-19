import { useEffect, useMemo, useState } from 'react'
import { Bot, CalendarDays, Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { listMobileDossiers, type OfflinePackProgress, type ReadMobileArticleInput } from '@/mobile/engine'
import type { DossierSummary } from '@/contracts/dossier'
import type {
  MobileArticleCacheRow,
  MobileBookmarkRow,
  MobileHighlightRow,
  MobileReadItemRow,
  MobileRepository,
  MobileSourceRow,
  MobileTopicTrackingRow,
} from '@/mobile/storage'
import {
  MobileLibraryBookmarksList,
  MobileLibraryDossiersList,
  MobileLibraryHighlightsList,
  MobileLibraryOfflineList,
  MobileLibraryReadList,
  MobileLibraryTrackingsList,
} from './MobileLibrarySegments'
import type { MobileTranslateFn } from './time-format'

type LibrarySegment = 'bookmarks' | 'trackings' | 'offline' | 'read' | 'highlights' | 'dossiers'

const PAGE_SIZE = 30

interface MobileLibraryTabProps {
  repo: MobileRepository | null
  bookmarks: MobileBookmarkRow[]
  trackings: MobileTopicTrackingRow[]
  articles: MobileArticleCacheRow[]
  readItems: MobileReadItemRow[]
  highlights: MobileHighlightRow[]
  sources: MobileSourceRow[]
  offlinePackProgress: OfflinePackProgress | null
  t: MobileTranslateFn
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
  onOpenTopic: (topicId: string) => void
  onOpenDossier: (dossierId: string) => void
  onOpenBriefing: () => void
  onOpenCopilot: () => void
  onRemoveBookmark: (bookmark: MobileBookmarkRow) => Promise<void>
  onRemoveTracking: (tracking: MobileTopicTrackingRow) => Promise<void>
  onUnpinOffline: (url: string) => Promise<void>
  onUnmarkRead: (itemKey: string) => Promise<void>
  onDeleteHighlight: (id: string) => Promise<boolean>
  onRunOfflinePack: (items: ReadMobileArticleInput[]) => Promise<void>
}

export function MobileLibraryTab({
  repo,
  bookmarks,
  trackings,
  articles,
  readItems,
  highlights,
  sources,
  offlinePackProgress,
  t,
  onOpenReader,
  onOpenTopic,
  onOpenDossier,
  onOpenBriefing,
  onOpenCopilot,
  onRemoveBookmark,
  onRemoveTracking,
  onUnpinOffline,
  onUnmarkRead,
  onDeleteHighlight,
  onRunOfflinePack,
}: MobileLibraryTabProps) {
  const [segment, setSegment] = useState<LibrarySegment>('bookmarks')
  const [filter, setFilter] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [dossiers, setDossiers] = useState<DossierSummary[]>([])

  useEffect(() => {
    if (!repo) return
    let active = true
    const load = () => {
      void listMobileDossiers(repo).then((rows) => {
        if (active) setDossiers(rows)
      })
    }
    load()
    const onChanged = () => load()
    window.addEventListener('mobile:dossiers-changed', onChanged)
    return () => {
      active = false
      window.removeEventListener('mobile:dossiers-changed', onChanged)
    }
  }, [repo])

  const offlineArticles = useMemo(() => articles.filter((a) => a.pinned_offline === 1), [articles])
  const sourceByNormUrl = useMemo(
    () => new Map(sources.map((s) => [s.normalized_url, s])),
    [sources],
  )
  const q = filter.trim().toLowerCase()

  useEffect(() => {
    setVisibleCount(PAGE_SIZE)
  }, [segment, q])

  const filteredBookmarks = useMemo(
    () =>
      q
        ? bookmarks.filter((b) => `${b.title} ${b.excerpt} ${b.platform}`.toLowerCase().includes(q))
        : bookmarks,
    [bookmarks, q],
  )
  const filteredTrackings = useMemo(
    () => (q ? trackings.filter((tr) => tr.headline.toLowerCase().includes(q)) : trackings),
    [trackings, q],
  )
  const filteredOffline = useMemo(
    () =>
      q
        ? offlineArticles.filter((a) => `${a.title} ${a.plain_text}`.toLowerCase().includes(q))
        : offlineArticles,
    [offlineArticles, q],
  )
  const filteredReads = useMemo(() => {
    const sorted = [...readItems].sort((a, b) => b.read_at.localeCompare(a.read_at))
    if (!q) return sorted
    return sorted.filter((r) => {
      const src = sourceByNormUrl.get(r.item_key)
      return `${src?.title ?? r.item_key}`.toLowerCase().includes(q)
    })
  }, [readItems, sourceByNormUrl, q])
  const filteredHighlights = useMemo(
    () =>
      q
        ? highlights.filter((h) =>
            `${h.quote_text} ${h.note} ${h.article_title}`.toLowerCase().includes(q),
          )
        : highlights,
    [highlights, q],
  )

  const activeTotal =
    segment === 'dossiers'
      ? dossiers.length
      : segment === 'bookmarks'
        ? filteredBookmarks.length
        : segment === 'highlights'
          ? filteredHighlights.length
          : segment === 'trackings'
            ? filteredTrackings.length
            : segment === 'offline'
              ? filteredOffline.length
              : filteredReads.length
  const remainingCount = Math.max(0, activeTotal - visibleCount)

  const renderLibraryTabs = () => (
    <div className="gn-mobile-no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
      {(
        [
          { id: 'bookmarks', label: t('mobile.library.bookmarks', { count: bookmarks.length }) },
          { id: 'highlights', label: t('mobile.a2.library.highlights', { count: highlights.length }) },
          { id: 'dossiers', label: t('mobile.a3.dossier.title', { count: dossiers.length }) },
          { id: 'trackings', label: t('mobile.library.trackings', { count: trackings.length }) },
          { id: 'offline', label: t('mobile.library.offline', { count: offlineArticles.length }) },
          { id: 'read', label: t('mobile.library.readHistory', { count: readItems.length }) },
        ] as const
      ).map((seg) => (
        <button
          key={seg.id}
          type="button"
          data-testid={`library-seg-${seg.id}`}
          onClick={() => setSegment(seg.id)}
          className={cn(
            'gn-mobile-touch shrink-0 rounded-full border px-3.5 text-xs font-medium',
            segment === seg.id
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
              : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink)]',
          )}
        >
          {seg.label}
        </button>
      ))}
    </div>
  )

  const renderReadHistory = () => (
    segment === 'read' ? (
      <MobileLibraryReadList
        items={filteredReads.slice(0, visibleCount)}
        sourceByNormUrl={sourceByNormUrl}
        t={t}
        onOpenReader={onOpenReader}
        onUnmarkRead={onUnmarkRead}
      />
    ) : null
  )

  const renderLoadMore = () => (
    remainingCount > 0 ? (
      <button
        type="button"
        onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
        className="gn-mobile-touch w-full rounded-xl border border-[var(--rule-strong)] bg-[var(--sheet)] text-xs font-medium text-[var(--ink)]"
        data-testid="library-load-more"
      >
        {t('mobile.a2.hot.loadMore', { remaining: remainingCount })}
      </button>
    ) : null
  )

  const renderBookmarks = () => (
    segment === 'bookmarks' ? (
      <MobileLibraryBookmarksList
        bookmarks={filteredBookmarks.slice(0, visibleCount)}
        offlinePackProgress={offlinePackProgress}
        t={t}
        onOpenReader={onOpenReader}
        onRemoveBookmark={onRemoveBookmark}
        onRunOfflinePack={onRunOfflinePack}
      />
    ) : null
  )

  return (
    <section className="space-y-4" aria-label={t('mobile.nav.library')}>
      <div className="grid grid-cols-2 gap-2" data-testid="library-a3-entries">
        <button
          type="button"
          onClick={onOpenBriefing}
          className="gn-mobile-touch flex items-center gap-2 rounded-xl border border-[var(--rule)] bg-[var(--sheet)] px-3 text-xs font-medium"
        >
          <CalendarDays className="h-4 w-4 shrink-0" />
          <span className="truncate">{t('mobile.a3.briefing.title')}</span>
        </button>
        <button
          type="button"
          onClick={onOpenCopilot}
          className="gn-mobile-touch flex items-center gap-2 rounded-xl border border-[var(--rule)] bg-[var(--sheet)] px-3 text-xs font-medium"
        >
          <Bot className="h-4 w-4 shrink-0" />
          <span className="truncate">{t('mobile.a3.copilot.title')}</span>
        </button>
      </div>

      {renderLibraryTabs()}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t('mobile.library.searchPlaceholder')}
          className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--sheet)] pl-9 pr-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
        />
      </div>

      {segment === 'dossiers' ? (
        <MobileLibraryDossiersList
          dossiers={dossiers.slice(0, visibleCount)}
          t={t}
          onOpenDossier={onOpenDossier}
        />
      ) : null}
      {renderBookmarks()}
      {segment === 'highlights' ? (
        <MobileLibraryHighlightsList
          highlights={filteredHighlights.slice(0, visibleCount)}
          t={t}
          onOpenReader={onOpenReader}
          onDeleteHighlight={onDeleteHighlight}
        />
      ) : null}
      {segment === 'trackings' ? (
        <MobileLibraryTrackingsList
          trackings={filteredTrackings.slice(0, visibleCount)}
          t={t}
          onOpenTopic={onOpenTopic}
          onRemoveTracking={onRemoveTracking}
        />
      ) : null}
      {segment === 'offline' ? (
        <MobileLibraryOfflineList
          articles={filteredOffline.slice(0, visibleCount)}
          t={t}
          onOpenReader={onOpenReader}
          onUnpinOffline={onUnpinOffline}
        />
      ) : null}
      {renderReadHistory()}

      {renderLoadMore()}
    </section>
  )
}
