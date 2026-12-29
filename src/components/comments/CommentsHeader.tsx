import { EditorialButton } from '@/components/common/EditorialButton'
import { Loader2, MessageSquare, RefreshCw, Search } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import type { CommentsResult } from './comments-model'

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
          <EditorialButton type="button" onClick={onLoad} disabled={loading} variant="secondary">
            {loading ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <MessageSquare size={14} aria-hidden />}
            <span>{loading ? t('r22.comments.loading') : t('r22.comments.load')}</span>
          </EditorialButton>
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
            <Loader2 size={14} className="animate-spin" aria-hidden />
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
        <EditorialButton
          type="button"
          onClick={onRefresh}
          disabled={loading}
          variant="ghost"
        >
          {loading && !searchingHn ? (
            <Loader2 size={14} className="animate-spin" aria-hidden />
          ) : (
            <RefreshCw size={14} aria-hidden />
          )}
          <span>{t('r22.comments.refresh')}</span>
        </EditorialButton>
        <EditorialButton
          type="button"
          onClick={onSearchHn}
          disabled={loading}
          title={t('r22.comments.searchHn')}
          variant="ghost"
        >
          {searchingHn ? (
            <Loader2 size={14} className="animate-spin" aria-hidden />
          ) : (
            <Search size={14} aria-hidden />
          )}
          <span>{searchingHn ? t('r22.comments.searchingHn') : t('r22.comments.searchHn')}</span>
        </EditorialButton>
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
