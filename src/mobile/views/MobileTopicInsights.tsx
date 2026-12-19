import type { CoverageLensDimension } from '@/contracts/r20'
import type { ReportDifference } from '@/contracts/front-page'
import type { MobileTopicDebateCard } from '@/mobile/engine'
import { cn } from '@/lib/utils'
import type { MobileTranslateFn } from './time-format'

const DIMENSION_KEY_MAP: Record<CoverageLensDimension, Parameters<MobileTranslateFn>[0]> = {
  primary: 'mobile.a2.coverage.dimPrimary',
  cn_mainstream: 'mobile.a2.coverage.dimCnMainstream',
  cn_social: 'mobile.a2.coverage.dimCnSocial',
  tech_dev: 'mobile.a2.coverage.dimTechDev',
  global_media: 'mobile.a2.coverage.dimGlobalMedia',
}

interface MobileTopicInsightsProps {
  debateCard: MobileTopicDebateCard | null
  differences: ReportDifference[]
  coverageLens: {
    buckets: Array<{ dimension: CoverageLensDimension; count: number }>
    missingDimensions: CoverageLensDimension[]
  } | null
  topicId: string
  t: MobileTranslateFn
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
}

/** Stage A4 W6 — extracted on-demand debate card, report differences and coverage lens. */
export function MobileTopicInsights({
  debateCard,
  differences,
  coverageLens,
  topicId,
  t,
  onOpenReader,
}: MobileTopicInsightsProps) {
  return (
    <>
      {debateCard ? (
        <section className="gn-mobile-card space-y-2.5 p-3.5" data-testid="topic-debate-card-result">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            {t('mobile.a3.debate.title')}
          </h3>
          {debateCard.consensus.length > 0 ? (
            <div>
              <p className="text-xs font-semibold">{t('mobile.a3.debate.consensus')}</p>
              <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs">
                {debateCard.consensus.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </div>
          ) : null}
          {debateCard.coreDivergences.length > 0 ? (
            <div>
              <p className="text-xs font-semibold">{t('mobile.a3.debate.divergences')}</p>
              <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs">
                {debateCard.coreDivergences.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </div>
          ) : null}
          {debateCard.branches72h.length > 0 ? (
            <div>
              <p className="text-xs font-semibold">{t('mobile.a3.debate.branches')}</p>
              <ul className="mt-1 space-y-1 text-xs">
                {debateCard.branches72h.map((branch) => (
                  <li key={branch.title} className="rounded-md bg-[var(--canvas)] p-2">
                    <p className="font-medium">{branch.title}</p>
                    <p className="text-[var(--muted)]">
                      {t('mobile.a3.debate.probability', { range: branch.probabilityRange })} ·{' '}
                      {branch.triggerSignal}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {debateCard.citedSourceIds.length > 0 ? (
            <p className="text-xs text-[var(--muted)]">
              {t('mobile.a3.debate.cited')}: {debateCard.citedSourceIds.length}
            </p>
          ) : null}
        </section>
      ) : null}

      {differences.length > 0 ? (
        <section className="gn-mobile-card space-y-2 p-3.5" data-testid="topic-differences">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            {t('mobile.a3.diff.title')}
          </h3>
          <ul className="space-y-2">
            {differences.map((diff) => (
              <li key={diff.id} className="rounded-md bg-[var(--canvas)] p-2 text-xs">
                <p className="font-medium">{diff.key}</p>
                <p className="mt-1 text-[var(--muted)]">
                  {t('mobile.a3.diff.before')}: {diff.before.excerpt.slice(0, 120)}
                </p>
                <p className="text-[var(--muted)]">
                  {t('mobile.a3.diff.after')}: {diff.after.excerpt.slice(0, 120)}
                </p>
                <button
                  type="button"
                  onClick={() => onOpenReader(diff.after.url, diff.key, topicId)}
                  className="gn-mobile-touch mt-1 inline-block text-xs underline"
                >
                  {t('mobile.a3.diff.viewSource')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {coverageLens ? (
        <section
          className="gn-mobile-card space-y-2.5 p-3.5"
          aria-label={t('mobile.a2.coverage.title')}
          data-testid="mobile-coverage-lens"
        >
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            {t('mobile.a2.coverage.title')}
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {coverageLens.buckets.map((bucket) => (
              <span
                key={bucket.dimension}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs',
                  bucket.count > 0
                    ? 'border-[var(--ink)] bg-[var(--ink)] font-medium text-[var(--canvas)]'
                    : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--muted)]',
                )}
              >
                <span>{t(DIMENSION_KEY_MAP[bucket.dimension])}</span>
                <span>{bucket.count}</span>
              </span>
            ))}
          </div>
          {coverageLens.missingDimensions.length > 0 ? (
            <p className="text-xs text-[var(--muted)]">
              {t('mobile.a2.coverage.missing', {
                dims: coverageLens.missingDimensions
                  .map((dim) => t(DIMENSION_KEY_MAP[dim]))
                  .join(' · '),
              })}
            </p>
          ) : null}
          <p className="text-xs text-[var(--muted)]">{t('mobile.a2.coverage.note')}</p>
        </section>
      ) : null}
    </>
  )
}
