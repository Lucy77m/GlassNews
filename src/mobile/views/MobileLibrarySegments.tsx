import { memo } from 'react'
import { Download, FolderKanban, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { DossierSummary } from '@/contracts/dossier'
import type { OfflinePackProgress, ReadMobileArticleInput } from '@/mobile/engine'
import type {
  MobileArticleCacheRow,
  MobileBookmarkRow,
  MobileHighlightColor,
  MobileHighlightRow,
  MobileReadItemRow,
  MobileSourceRow,
  MobileTopicTrackingRow,
} from '@/mobile/storage'
import { formatShortClock, type MobileTranslateFn } from './time-format'

function highlightChipClass(color: MobileHighlightColor): string {
  if (color === 'sage') return 'gn-mobile-hl-sage'
  if (color === 'rose') return 'gn-mobile-hl-rose'
  return 'gn-mobile-hl-amber'
}

function EmptyCard({ text }: { text: string }) {
  return (
    <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">{text}</div>
  )
}

export const MobileLibraryDossiersList = memo(function MobileLibraryDossiersList({
  dossiers,
  t,
  onOpenDossier,
}: {
  dossiers: DossierSummary[]
  t: MobileTranslateFn
  onOpenDossier: (dossierId: string) => void
}) {
  if (dossiers.length === 0) return <EmptyCard text={t('mobile.a3.dossier.empty')} />
  return (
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
})

export const MobileLibraryBookmarksList = memo(function MobileLibraryBookmarksList({
  bookmarks,
  offlinePackProgress,
  t,
  onOpenReader,
  onRemoveBookmark,
  onRunOfflinePack,
}: {
  bookmarks: MobileBookmarkRow[]
  offlinePackProgress: OfflinePackProgress | null
  t: MobileTranslateFn
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
  onRemoveBookmark: (bookmark: MobileBookmarkRow) => Promise<void>
  onRunOfflinePack: (items: ReadMobileArticleInput[]) => Promise<void>
}) {
  if (bookmarks.length === 0) return <EmptyCard text={t('mobile.library.emptyBookmarks')} />
  return (
    <div className="space-y-2.5">
      <button
        type="button"
        disabled={Boolean(offlinePackProgress)}
        onClick={() =>
          void onRunOfflinePack(
            bookmarks.slice(0, 20).map((b) => ({ url: b.url, title: b.title, topicId: b.topic_id })),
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
      {bookmarks.map((b) => (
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
})

export const MobileLibraryHighlightsList = memo(function MobileLibraryHighlightsList({
  highlights,
  t,
  onOpenReader,
  onDeleteHighlight,
}: {
  highlights: MobileHighlightRow[]
  t: MobileTranslateFn
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
  onDeleteHighlight: (id: string) => Promise<boolean>
}) {
  if (highlights.length === 0) return <EmptyCard text={t('mobile.a2.library.emptyHighlights')} />
  return (
    <div className="space-y-2.5" data-testid="library-highlights-list">
      {highlights.map((hl) => (
        <article key={hl.id} className="gn-mobile-card flex items-start justify-between gap-2 p-3.5">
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
              <span className="truncate font-medium text-[var(--ink)]">{hl.article_title}</span>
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
})

export const MobileLibraryTrackingsList = memo(function MobileLibraryTrackingsList({
  trackings,
  t,
  onOpenTopic,
  onRemoveTracking,
}: {
  trackings: MobileTopicTrackingRow[]
  t: MobileTranslateFn
  onOpenTopic: (topicId: string) => void
  onRemoveTracking: (tracking: MobileTopicTrackingRow) => Promise<void>
}) {
  if (trackings.length === 0) return <EmptyCard text={t('mobile.library.emptyTrackings')} />
  return (
    <div className="space-y-2.5">
      {trackings.map((tr) => (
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
})

export const MobileLibraryOfflineList = memo(function MobileLibraryOfflineList({
  articles,
  t,
  onOpenReader,
  onUnpinOffline,
}: {
  articles: MobileArticleCacheRow[]
  t: MobileTranslateFn
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
  onUnpinOffline: (url: string) => Promise<void>
}) {
  if (articles.length === 0) return <EmptyCard text={t('mobile.library.emptyOffline')} />
  return (
    <div className="space-y-2.5">
      {articles.map((art) => (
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
})

export const MobileLibraryReadList = memo(function MobileLibraryReadList({
  items,
  sourceByNormUrl,
  t,
  onOpenReader,
  onUnmarkRead,
}: {
  items: MobileReadItemRow[]
  sourceByNormUrl: Map<string, MobileSourceRow>
  t: MobileTranslateFn
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
  onUnmarkRead: (itemKey: string) => Promise<void>
}) {
  if (items.length === 0) return <EmptyCard text={t('mobile.library.emptyReadHistory')} />
  return (
    <div className="space-y-2.5">
      {items.map((item) => {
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
})
