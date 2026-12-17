import { useMemo, useState } from 'react'
import { Search, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import type {
  MobileArticleCacheRow,
  MobileBookmarkRow,
  MobileReadItemRow,
  MobileSourceRow,
  MobileTopicTrackingRow,
} from '@/mobile/storage'
import { formatShortClock, type MobileTranslateFn } from './time-format'

type LibrarySegment = 'bookmarks' | 'trackings' | 'offline' | 'read'

interface MobileLibraryTabProps {
  bookmarks: MobileBookmarkRow[]
  trackings: MobileTopicTrackingRow[]
  articles: MobileArticleCacheRow[]
  readItems: MobileReadItemRow[]
  sources: MobileSourceRow[]
  t: MobileTranslateFn
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
  onOpenTopic: (topicId: string) => void
  onRemoveBookmark: (bookmark: MobileBookmarkRow) => Promise<void>
  onRemoveTracking: (tracking: MobileTopicTrackingRow) => Promise<void>
  onUnpinOffline: (url: string) => Promise<void>
  onUnmarkRead: (itemKey: string) => Promise<void>
}

export function MobileLibraryTab({
  bookmarks,
  trackings,
  articles,
  readItems,
  sources,
  t,
  onOpenReader,
  onOpenTopic,
  onRemoveBookmark,
  onRemoveTracking,
  onUnpinOffline,
  onUnmarkRead,
}: MobileLibraryTabProps) {
  const [segment, setSegment] = useState<LibrarySegment>('bookmarks')
  const [filter, setFilter] = useState('')

  const offlineArticles = useMemo(
    () => articles.filter((a) => a.pinned_offline === 1),
    [articles],
  )

  const sourceByNormUrl = useMemo(
    () => new Map(sources.map((s) => [s.normalized_url, s])),
    [sources],
  )

  const q = filter.trim().toLowerCase()

  const filteredBookmarks = useMemo(
    () =>
      q
        ? bookmarks.filter((b) => `${b.title} ${b.excerpt} ${b.platform}`.toLowerCase().includes(q))
        : bookmarks,
    [bookmarks, q],
  )

  const filteredTrackings = useMemo(
    () =>
      q ? trackings.filter((tr) => tr.headline.toLowerCase().includes(q)) : trackings,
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

  return (
    <section className="space-y-4" aria-label={t('mobile.nav.library')}>
      <div className="gn-mobile-no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
        {(
          [
            { id: 'bookmarks', label: t('mobile.library.bookmarks', { count: bookmarks.length }) },
            { id: 'trackings', label: t('mobile.library.trackings', { count: trackings.length }) },
            { id: 'offline', label: t('mobile.library.offline', { count: offlineArticles.length }) },
            { id: 'read', label: t('mobile.library.readHistory', { count: readItems.length }) },
          ] as const
        ).map((seg) => (
          <button
            key={seg.id}
            type="button"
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

      {segment === 'bookmarks' ? (
        filteredBookmarks.length === 0 ? (
          <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
            {t('mobile.library.emptyBookmarks')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredBookmarks.map((b) => (
              <article key={b.item_key} className="gn-mobile-card flex items-start justify-between gap-2 p-3.5">
                <button
                  type="button"
                  onClick={() => onOpenReader(b.url, b.title, b.topic_id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="text-xs text-[var(--muted)]">
                    {b.platform} · {formatShortClock(b.created_at)}
                  </p>
                  <h3 className="mt-1 text-sm font-semibold text-[var(--ink)]">{b.title}</h3>
                </button>
                <button
                  type="button"
                  onClick={() => void onRemoveBookmark(b)}
                  className="gn-mobile-touch inline-flex shrink-0 items-center justify-center rounded-full p-2 text-[var(--muted)]"
                  aria-label={t('mobile.library.remove')}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </article>
            ))}
          </div>
        )
      ) : null}

      {segment === 'trackings' ? (
        filteredTrackings.length === 0 ? (
          <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
            {t('mobile.library.emptyTrackings')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredTrackings.map((tr) => (
              <article key={tr.topic_id} className="gn-mobile-card flex items-start justify-between gap-2 p-3.5">
                <button
                  type="button"
                  onClick={() => onOpenTopic(tr.topic_id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="text-xs text-[var(--muted)]">
                    {tr.pinned === 1 ? `${t('mobile.topic.pin')} · ` : ''}
                    {formatShortClock(tr.updated_at)}
                  </p>
                  <h3 className="mt-1 text-sm font-semibold text-[var(--ink)]">{tr.headline}</h3>
                </button>
                <button
                  type="button"
                  onClick={() => void onRemoveTracking(tr)}
                  className="gn-mobile-touch inline-flex shrink-0 items-center justify-center rounded-full p-2 text-[var(--muted)]"
                  aria-label={t('mobile.library.remove')}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </article>
            ))}
          </div>
        )
      ) : null}

      {segment === 'offline' ? (
        filteredOffline.length === 0 ? (
          <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
            {t('mobile.library.emptyOffline')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredOffline.map((art) => (
              <article key={art.url_hash} className="gn-mobile-card flex items-start justify-between gap-2 p-3.5">
                <button
                  type="button"
                  onClick={() => onOpenReader(art.url, art.title, null)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="text-xs text-[var(--muted)]">
                    {art.site_name || art.content_source} · {formatShortClock(art.fetched_at)}
                  </p>
                  <h3 className="mt-1 text-sm font-semibold text-[var(--ink)]">{art.title}</h3>
                </button>
                <button
                  type="button"
                  onClick={() => void onUnpinOffline(art.url)}
                  className="gn-mobile-touch inline-flex shrink-0 items-center justify-center rounded-full p-2 text-[var(--muted)]"
                  aria-label={t('mobile.library.remove')}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </article>
            ))}
          </div>
        )
      ) : null}

      {segment === 'read' ? (
        filteredReads.length === 0 ? (
          <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
            {t('mobile.library.emptyReadHistory')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredReads.slice(0, 60).map((item) => {
              const src = sourceByNormUrl.get(item.item_key)
              return (
                <article key={item.item_key} className="gn-mobile-card flex items-start justify-between gap-2 p-3.5">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenReader(src?.url ?? item.item_key, src?.title ?? item.item_key, null)
                    }
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="text-xs text-[var(--muted)]">{formatShortClock(item.read_at)}</p>
                    <h3 className="mt-1 truncate text-sm font-medium text-[var(--ink)]">
                      {src?.title ?? item.item_key}
                    </h3>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onUnmarkRead(item.item_key)}
                    className="gn-mobile-touch inline-flex shrink-0 items-center justify-center rounded-full p-2 text-[var(--muted)]"
                    aria-label={t('mobile.library.remove')}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </article>
              )
            })}
          </div>
        )
      ) : null}
    </section>
  )
}
