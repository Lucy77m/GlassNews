import type { GitHubNotice, GitHubProblem, GitHubResult } from '@/contracts/github'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'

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
        <button type="button" onClick={() => onOpenPatSettings()} className="mt-1 cursor-pointer break-words text-left text-[var(--accent)] underline">
          {t('github.openPatSettings')}
        </button>
      )}
    </div>
  )
}
