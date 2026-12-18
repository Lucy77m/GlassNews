import { Download, TrendingUp } from 'lucide-react'
import type { FrontPageOverview } from '@/contracts/front-page'
import type { OfflinePackProgress } from '@/mobile/engine'
import { SpotlightText } from './SpotlightText'
import { formatShortClock, type MobileTranslateFn } from './time-format'

interface MobileHotFrontPageProps {
  overview: FrontPageOverview | null
  spotlightKeywords?: readonly string[]
  offlinePackProgress?: OfflinePackProgress | null
  t: MobileTranslateFn
  onOpenTopic: (topicId: string) => void
  onRunOfflinePack?: () => void
}

const EMPTY_SPOTLIGHT_KEYWORDS: readonly string[] = []

/**
 * Stage A3 D4 — R17 deterministic front page: ≤3 headlines + ≤2 verifiable changes
 * with lifecycle badges, honest coverage status (stale / partial) and zero AI.
 */
export function MobileHotFrontPage({
  overview,
  spotlightKeywords = EMPTY_SPOTLIGHT_KEYWORDS,
  offlinePackProgress = null,
  t,
  onOpenTopic,
  onRunOfflinePack,
}: MobileHotFrontPageProps) {
  if (!overview || (overview.headlines.length === 0 && overview.changes.length === 0)) {
    return null
  }

  return (
    <section
      className="gn-mobile-card divide-y divide-[var(--rule)] overflow-hidden"
      aria-label={t('mobile.a3.frontPage.title')}
      data-testid="mobile-front-page"
    >
      <div className="flex items-center justify-between gap-2 px-4 py-2">
        <div className="min-w-0">
          <h2 className="gn-mobile-masthead-title text-sm font-semibold uppercase tracking-wider">
            {t('mobile.a3.frontPage.title')}
          </h2>
          <span className="text-xs text-[var(--muted)]">
            {t('mobile.a3.frontPage.coverage', {
              boards: overview.coverage.successfulBoards,
            })}
            {overview.coverage.lastSuccessfulAt
              ? ` · ${formatShortClock(overview.coverage.lastSuccessfulAt)}`
              : ''}
          </span>
        </div>
        {onRunOfflinePack ? (
          <button
            type="button"
            disabled={Boolean(offlinePackProgress)}
            onClick={onRunOfflinePack}
            className="gn-mobile-touch inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-60"
            data-testid="mobile-offline-pack-btn"
          >
            <Download className="h-3.5 w-3.5" />
            <span>
              {offlinePackProgress
                ? t('mobile.a2.hot.offlinePackRunning', {
                    completed: offlinePackProgress.completed,
                    total: offlinePackProgress.total,
                  })
                : t('mobile.a2.hot.offlinePackBtn')}
            </span>
          </button>
        ) : null}
      </div>

      {overview.coverage.stale ? (
        <p className="px-4 py-1.5 text-xs font-medium text-[var(--muted)]">
          {t('mobile.a3.frontPage.stale')}
        </p>
      ) : overview.coverage.partial ? (
        <p className="px-4 py-1.5 text-xs font-medium text-[var(--muted)]">
          {t('mobile.a3.frontPage.partial')}
        </p>
      ) : null}

      {overview.headlines.map((entry, idx) => (
        <button
          key={entry.topicId}
          type="button"
          onClick={() => onOpenTopic(entry.topicId)}
          className="gn-mobile-touch flex w-full items-start gap-3 px-4 py-3 text-left"
          data-testid="mobile-front-page-headline"
        >
          <span className="gn-mobile-masthead-title shrink-0 text-lg font-bold text-[var(--muted)]">
            {`0${idx + 1}`}
          </span>
          <div className="min-w-0 flex-1">
            <p className="gn-mobile-masthead-title text-base font-semibold leading-snug">
              <SpotlightText text={entry.headline} keywords={spotlightKeywords} />
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
              {entry.reasons.some((r) => r.kind === 'newEvent') ? (
                <span className="gn-mobile-capsule border-[var(--ink)] px-2 py-0 text-xs font-semibold">
                  {t('mobile.a3.badge.new')}
                </span>
              ) : null}
              {entry.reasons.some((r) => r.kind === 'rankRise') ? (
                <span className="gn-mobile-capsule px-2 py-0 text-xs">
                  <TrendingUp className="h-3 w-3" />
                  {t('mobile.a3.badge.surge')}
                </span>
              ) : null}
              {entry.reasons.map((reason) => (
                <ReasonLabel key={reason.kind} reason={reason} t={t} />
              ))}
            </div>
          </div>
        </button>
      ))}

      {overview.changes.map((entry) => (
        <button
          key={`change-${entry.topicId}`}
          type="button"
          onClick={() => onOpenTopic(entry.topicId)}
          className="gn-mobile-touch flex w-full items-start gap-3 px-4 py-3 text-left"
          data-testid="mobile-front-page-change"
        >
          <span className="shrink-0 text-xs font-semibold text-[var(--muted)]">±</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium leading-snug">
              <SpotlightText text={entry.headline} keywords={spotlightKeywords} />
            </p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              {entry.reasons[0]?.kind === 'numberChange' ||
              entry.reasons[0]?.kind === 'dateChange' ||
              entry.reasons[0]?.kind === 'statusChange'
                ? t(`mobile.a3.reason.${entry.reasons[0].kind}` as never)
                : t('mobile.a3.diff.title')}
              {entry.difference ? ` · ${entry.difference.key}` : ''}
            </p>
          </div>
        </button>
      ))}
    </section>
  )
}

function ReasonLabel({
  reason,
  t,
}: {
  reason: FrontPageOverview['headlines'][number]['reasons'][number]
  t: MobileTranslateFn
}) {
  if (reason.kind === 'platforms') {
    return <span>{t('mobile.a3.reason.platforms', { count: reason.count })}</span>
  }
  if (reason.kind === 'topRank') {
    return <span>{t('mobile.a3.reason.topRank', { rank: reason.rank })}</span>
  }
  if (reason.kind === 'rankRise') {
    return <span>{t('mobile.a3.reason.rankRise', { delta: reason.delta })}</span>
  }
  if (reason.kind === 'updated') {
    return <span>{t('mobile.a3.reason.updated')}</span>
  }
  return null
}
