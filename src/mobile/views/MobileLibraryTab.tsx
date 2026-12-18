import { useEffect, useMemo, useState } from 'react'
import { Bot, CalendarDays, Download, FolderKanban, Plus, Search, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { listMobileDossiers, type OfflinePackProgress, type ReadMobileArticleInput } from '@/mobile/engine'
import type { DossierSummary } from '@/contracts/dossier'
import type {
  MobileArticleCacheRow,
  MobileBookmarkRow,
  MobileHighlightColor,
  MobileHighlightRow,
  MobileReadItemRow,
  MobileRepository,
  MobileSourceRow,
  MobileTopicTrackingRow,
} from '@/mobile/storage'
import { formatShortClock, type MobileTranslateFn } from './time-format'

type LibrarySegment = 'bookmarks' | 'trackings' | 'offline' | 'read' | 'highlights' | 'dossiers'

function highlightChipClass(color: MobileHighlightColor): string {
  if (color === 'sage') return 'gn-mobile-hl-sage'
  if (color === 'rose') return 'gn-mobile-hl-rose'
  return 'gn-mobile-hl-amber'
}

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

  const filteredHighlights = useMemo(
    () =>
      q
        ? highlights.filter((h) =>
            `${h.quote_text} ${h.note} ${h.article_title}`.toLowerCase().includes(q),
          )
        : highlights,
    [highlights, q],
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
        dossiers.length === 0 ? (
          <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
            {t('mobile.a3.dossier.empty')}
          </div>
        ) : (
          <div className="space-y-2.5" data-testid="library-dossiers-list">
            {dossiers.map((dossier) => (
              <article key={dossier.id} className="gn-mobile-card flex items-start gap-2 p-3.5">
                <FolderKanban className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)]" />
                <button
                  type="button"
                  onClick={() => onOpenDossier(dossier.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <h3 className="text-sm font-semibold text-[var(--ink)]">{dossier.title}</h3>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {t('mobile.a3.dossier.items', { count: dossier.itemCount })} ·{' '}
                    {formatShortClock(dossier.updatedAt)}
                  </p>
                </button>
              </article>
            ))}
          </div>
        )
      ) : null}

      {segment === 'bookmarks' ? (
        filteredBookmarks.length === 0 ? (
          <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
            {t('mobile.library.emptyBookmarks')}
          </div>
        ) : (
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={Boolean(offlinePackProgress)}
              onClick={() =>
                void onRunOfflinePack(
                  filteredBookmarks.slice(0, 20).map((b) => ({
                    url: b.url,
                    title: b.title,
                    topicId: b.topic_id,
                  })),
                )
              }
              className="gn-mobile-touch flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--rule-strong)] bg-[var(--sheet)] text-xs font-medium text-[var(--ink)] disabled:opacity-60"
              data-testid="library-cache-bookmarks-btn"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                {offlinePackProgress
                  ? t('mobile.a2.hot.offlinePackRunning', {
                      completed: offlinePackProgress.completed,
                      total: offlinePackProgress.total,
                    })
                  : t('mobile.a2.library.cacheBookmarks')}
              </span>
            </button>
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

      {segment === 'highlights' ? (
        filteredHighlights.length === 0 ? (
          <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
            {t('mobile.a2.library.emptyHighlights')}
          </div>
        ) : (
          <div className="space-y-2.5" data-testid="library-highlights-list">
            {filteredHighlights.map((hl) => (
              <article
                key={hl.id}
                className="gn-mobile-card flex items-start justify-between gap-2 p-3.5"
              >
                <button
                  type="button"
                  onClick={() => onOpenReader(hl.article_url, hl.article_title, null)}
                  className="min-w-0 flex-1 space-y-1.5 text-left"
                >
                  <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                    <span
                      className={cn(
                        'inline-block h-3 w-3 shrink-0 rounded-full border border-[var(--rule-strong)]',
                        highlightChipClass(hl.color),
                      )}
                    />
                    <span className="truncate font-medium text-[var(--ink)]">
                      {hl.article_title}
                    </span>
                    <span>· {formatShortClock(hl.updated_at)}</span>
                  </div>
                  <p
                    className={cn(
                      'rounded px-2 py-1 text-sm leading-relaxed text-[var(--ink)]',
                      highlightChipClass(hl.color),
                    )}
                  >
                    {hl.quote_text}
                  </p>
                  {hl.note ? (
                    <p className="text-xs leading-relaxed text-[var(--muted)]">{hl.note}</p>
                  ) : null}
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteHighlight(hl.id)}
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
