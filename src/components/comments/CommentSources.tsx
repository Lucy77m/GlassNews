import { EditorialButton } from '@/components/common/EditorialButton'
import { ExternalLink, Globe, ShieldAlert } from 'lucide-react'
import type { I18nKey } from '@/i18n'
import type { CommentNoticeCode, CommentSourceResult, CommentSourceStatus } from '@/contracts/r22'
import { useI18n } from '@/i18n/useI18n'
import { openExternalUrl } from '@/lib/format'
import { type CommentsResult, NOTICE_KEYS, loginPlatformKey } from './comments-model'
import { CommentsNoticeBanner } from './CommentsHeader'

const STATUS_KEYS: Record<CommentSourceStatus, I18nKey> = {
  ok: 'r22.comments.status.ok',
  empty: 'r22.comments.status.empty',
  login_wall: 'r22.comments.status.login_wall',
  risk_control: 'r22.comments.status.risk_control',
  rate_limited: 'r22.comments.status.rate_limited',
  error: 'r22.comments.status.error',
  skipped: 'r22.comments.status.skipped',
}

const ROLE_KEYS: Record<'primary' | 'sibling' | 'search', I18nKey> = {
  primary: 'r22.comments.role.primary',
  sibling: 'r22.comments.role.sibling',
  search: 'r22.comments.role.search',
}

export function LoginWallCard({
  source,
  fallbackUrl,
  onOpenWebMode,
}: {
  source: CommentSourceResult
  fallbackUrl?: string
  onOpenWebMode?: () => void
}) {
  const { t } = useI18n()
  const key = loginPlatformKey(source.platform)
  const label = key ? t(key) : source.platformLabel
  const browserUrl = source.sourceUrl ?? fallbackUrl ?? ''
  const canOpenBrowser = /^https?:\/\//i.test(browserUrl)
  return (
    <div className="flex items-start gap-2.5 rounded-[var(--r-md)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3.5 py-3">
      <ShieldAlert size={16} className="mt-0.5 shrink-0 text-[var(--amber)]" aria-hidden />
      <div className="min-w-0 space-y-1">
        <div className="gn-caption font-semibold text-[var(--amber)]">
          {label} · {t('r22.comments.notice.login_wall')}
        </div>
        <p className="gn-meta text-[var(--ink-muted)]">{t('r22.comments.loginWallHint')}</p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {onOpenWebMode && (
            <EditorialButton type="button" onClick={onOpenWebMode} variant="ghost">
              <ExternalLink size={14} aria-hidden />
              <span>{t('r22.comments.openOriginalPage')}</span>
            </EditorialButton>
          )}
          {canOpenBrowser && (
            <EditorialButton type="button" onClick={() => void openExternalUrl(browserUrl)} variant="ghost">
              <Globe size={14} aria-hidden />
              <span>{t('r22.comments.openInBrowser')}</span>
            </EditorialButton>
          )}
        </div>
      </div>
    </div>
  )
}

function CommentsEmptyState({ noticeCode }: { noticeCode?: CommentNoticeCode }) {
  const { t } = useI18n()
  const text = noticeCode && noticeCode !== 'login_wall'
    ? t(NOTICE_KEYS[noticeCode])
    : t('r22.comments.empty')
  return (
    <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] px-3.5 py-3">
      <p className="gn-meta text-[var(--ink-muted)]">{text}</p>
    </div>
  )
}

export function CommentsStatusBanners({ result }: { result: CommentsResult | null }) {
  const { t } = useI18n()
  if (!result) return null
  if (!result.ok) {
    return (
      <CommentsNoticeBanner
        text={result.noticeCode ? t(NOTICE_KEYS[result.noticeCode]) : t('r22.comments.fetchFailed')}
      />
    )
  }
  return (
    <>
      {result.hackerNewsSearch && result.hackerNewsSearch.comments.length === 0 && (
        <p className="gn-meta text-[var(--ink-subtle)]">{t('r22.comments.noHnResult')}</p>
      )}
      {result.comments.length === 0 && <CommentsEmptyState noticeCode={result.noticeCode} />}
    </>
  )
}

function CommentSourceRow({ source }: { source: CommentSourceResult }) {
  const { t } = useI18n()
  const key = loginPlatformKey(source.platform)
  const label = key ? t(key) : source.platformLabel
  return (
    <li className="gn-meta flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[var(--ink-muted)]">
      <span className="font-medium text-[var(--ink)]">{label}</span>
      {source.role && <span>{t(ROLE_KEYS[source.role])}</span>}
      <span>
        {source.status === 'ok'
          ? t(STATUS_KEYS.ok, { count: source.totalCount })
          : t(STATUS_KEYS[source.status])}
      </span>
      {source.sourceLabel && <span className="text-[var(--ink-subtle)]">{source.sourceLabel}</span>}
    </li>
  )
}

export function CommentSourcesDetails({ sources }: { sources: CommentSourceResult[] }) {
  const { t } = useI18n()
  return (
    <details className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2">
      <summary className="gn-meta cursor-pointer text-[var(--ink-muted)]">
        {t('r22.comments.sourcesSummary', { count: sources.length })}
      </summary>
      <ul className="mt-2 space-y-1">
        {sources.map((source) => (
          <CommentSourceRow
            key={`${source.platform}:${source.role ?? 'primary'}:${source.sourceUrl ?? ''}:${source.sourceLabel ?? ''}`}
            source={source}
          />
        ))}
      </ul>
    </details>
  )
}
