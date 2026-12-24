import type { GitHubNotice, GitHubProblem, GitHubResult } from '@/contracts/github'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { ReactNode } from 'react'
import { PaneState } from '@/components/common/PaneState'

const problemText = {
  'api-auth': 'github.apiAuth',
  'api-forbidden': 'github.apiForbidden',
  'api-rate-limit': 'github.apiRateLimit',
  'http-forbidden': 'github.publicForbidden',
  'http-rate-limit': 'github.publicRateLimit',
  offline: 'github.offline',
  unreachable: 'github.unreachable',
  'request-failed': 'github.failed',
  'readme-unavailable': 'github.noReadme',
} as const satisfies Record<GitHubProblem, I18nKey>

const noticeText = {
  'partial-search': 'github.partialSearch',
  'web-fallback': 'github.webFallback',
  'web-fallback-failed': 'github.webFallbackFailed',
  'track-stars-stale': 'github.trackStarsStale',
  'track-releases-stale': 'github.trackReleasesStale',
  'track-all-stale': 'github.trackAllStale',
} as const satisfies Record<GitHubNotice, I18nKey>

/** A failed read with nothing to show: names what failed, why, and offers the next step. */
export function GitHubFailure({ title, problem = 'request-failed', onRetry, onOpenRepo, pending, children }: {
  title: string
  problem?: GitHubProblem
  onRetry: () => void
  /** Opens the repository page in the browser; the only useful step when there is no README. */
  onOpenRepo?: () => void
  pending?: boolean
  children?: ReactNode
}) {
  const { t } = useI18n()
  const open = onOpenRepo && <EditorialButton size="md" onClick={onOpenRepo}>{t('github.browserOpens')}</EditorialButton>
  if (problem === 'readme-unavailable') return <PaneState kind="empty" title={t('github.noReadme')} action={open} />
  return (
    <PaneState kind={problem === 'offline' ? 'offline' : 'error'} title={title} action={<>
      <EditorialButton size="md" variant="primary" disabled={pending} onClick={onRetry}>{t('common.retry')}</EditorialButton>{open}{children}
    </>}>{t(problemText[problem])}</PaneState>
  )
}

export function GitHubStatusNotice({ result, loadingOrEmpty, onOpenPatSettings }: {
  result?: GitHubResult<unknown>
  loadingOrEmpty?: string
  onOpenPatSettings?: () => void
}) {
  const { t } = useI18n()
  const problem = result?.problem ?? (result?.state === 'error' ? 'request-failed' : undefined)
  const notice = result?.notice
  const messages = [
    loadingOrEmpty,
    result?.state === 'stale' && result.data !== null && !notice?.startsWith('track-') ? t('github.showingCache') : '',
    problem ? t(problemText[problem]) : '',
    notice ? t(noticeText[notice]) : '',
  ].filter(Boolean)
  if (!messages.length) return null
  const offerPat = problem?.startsWith('api-') || notice === 'web-fallback'
  return (
    <div className="gn-caption min-w-0 max-w-full break-words px-1 py-2 text-[var(--ink-muted)]" data-github-problem={problem}>
      <p role="status">{messages.join(' ')}</p>
      {offerPat && onOpenPatSettings && (
        <button type="button" onClick={() => onOpenPatSettings()} className="mt-1 min-h-6 cursor-pointer break-words text-left text-[var(--accent)] underline">
          {t('github.openPatSettings')}
        </button>
      )}
    </div>
  )
}
