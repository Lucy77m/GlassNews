import { Loader2, MessageSquare, RefreshCw, Search } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import type { CommentsResult } from './comments-model'

const PRIMARY_BUTTON_CLASS =
  'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--r-sm)] border border-[var(--rule-strong)] bg-[var(--surface)] px-2.5 py-1.5 gn-meta font-medium text-[var(--ink)] transition-colors hover:border-[var(--input-border)] hover:bg-[var(--surface-tint)] disabled:cursor-not-allowed disabled:opacity-55'

export const SECONDARY_BUTTON_CLASS =
  'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 gn-meta text-[var(--ink-muted)] transition-colors hover:border-[var(--ink-muted)] hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-55'

export function CommentsPanelHeader({
  expanded,
  loading,
  onLoad,
}: {
  expanded: boolean
  loading: boolean
  onLoad: () => void
}) {
  const { t } = useI18n()
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="gn-caption inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]">
            <MessageSquare size={14} className="text-[var(--ink-muted)]" aria-hidden />
            <span>{t('r22.comments.title')}</span>
          </h2>
          <p className="gn-meta mt-1 text-[var(--ink-subtle)]">{t('r22.comments.disclaimer')}</p>
        </div>
        {!expanded && (
          <button type="button" onClick={onLoad} disabled={loading} className={PRIMARY_BUTTON_CLASS}>
            {loading ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <MessageSquare size={13} aria-hidden />}
            <span>{loading ? t('r22.comments.loading') : t('r22.comments.load')}</span>
          </button>
        )}
      </div>
      {!expanded && <p className="gn-meta mt-2 text-[var(--ink-subtle)]">{t('r22.comments.loadHint')}</p>}
    </>
  )
}

export function CommentsToolbar({
  loading,
  searchingHn,
  result,
  onRefresh,
  onSearchHn,
}: {
  loading: boolean
  searchingHn: boolean
  result: CommentsResult | null
  onRefresh: () => void
  onSearchHn: () => void
}) {
  const { t, formatRelativeTime } = useI18n()
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="gn-meta flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
        {loading && !result && (
          <span className="inline-flex items-center gap-1">
            <Loader2 size={12} className="animate-spin" aria-hidden />
            <span>{t('r22.comments.loading')}</span>
          </span>
        )}
        {result && <span>{t('r22.comments.count', { count: result.totalCount })}</span>}
        {result && (
          <span>
            {result.fromCache
              ? t('r22.comments.fromCache', { time: formatRelativeTime(result.fetchedAt) })
              : t('r22.comments.fetchedAt', { time: formatRelativeTime(result.fetchedAt) })}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className={SECONDARY_BUTTON_CLASS}
        >
          {loading && !searchingHn ? (
            <Loader2 size={12} className="animate-spin" aria-hidden />
          ) : (
            <RefreshCw size={12} aria-hidden />
          )}
          <span>{t('r22.comments.refresh')}</span>
        </button>
        <button
          type="button"
          onClick={onSearchHn}
          disabled={loading}
          title={t('r22.comments.searchHn')}
          className={SECONDARY_BUTTON_CLASS}
        >
          {searchingHn ? (
            <Loader2 size={12} className="animate-spin" aria-hidden />
          ) : (
            <Search size={12} aria-hidden />
          )}
          <span>{searchingHn ? t('r22.comments.searchingHn') : t('r22.comments.searchHn')}</span>
        </button>
      </div>
    </div>
  )
}

export function CommentsNoticeBanner({ text }: { text: string }) {
  return (
    <div
      className="gn-meta rounded-[var(--r-md)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3 py-2 text-[var(--ink)]"
      role="status"
    >
      {text}
    </div>
  )
}
