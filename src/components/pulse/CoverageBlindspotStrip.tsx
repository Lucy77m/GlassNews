import { usePopoverLayer } from '@/lib/use-popover-layer'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CoverageLensDimension, CoverageLensResult } from '@/contracts/r20'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { getR20Bridge } from '@/platform/r20-bridge'
import { cn } from '@/lib/utils'

type CoverageBlindspotStripProps = {
  topicId: string | null | undefined
  className?: string
  variant?: 'badge' | 'strip'
  compact?: boolean
}

const DIMENSIONS: readonly CoverageLensDimension[] = [
  'primary',
  'cn_mainstream',
  'cn_social',
  'tech_dev',
  'global_media',
]

function dimensionLabelKey(dimension: CoverageLensDimension): I18nKey {
  return `r20.coverage.dimension.${dimension}` as I18nKey
}

/**
 * 信源覆盖盲点条：按需读取本地确定性五维覆盖结果，零轮询、零玻璃宿主、零政治立场标签。
 */
export function CoverageBlindspotStrip({ topicId, className, variant, compact = false }: CoverageBlindspotStripProps) {
  const { t } = useI18n()
  const bridge = useMemo(() => getR20Bridge(), [])
  const [result, setResult] = useState<CoverageLensResult | null>(null)

  useEffect(() => {
    let active = true
    if (!bridge || !topicId) {
      setResult(null)
      return
    }
    void bridge.copilot
      .getTopicCoverage(topicId)
      .then((coverage) => {
        if (active) setResult(coverage)
      })
      .catch(() => {
        if (active) setResult(null)
      })
    return () => {
      active = false
    }
  }, [bridge, topicId])

  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  usePopoverLayer({ open, root, trigger, onClose: () => setOpen(false) })
  if (!result) return null
  const missing = new Set(result.missingDimensions)
  const details = (
    <section
      aria-label={t('r20.coverage.title')}
      data-coverage-blindspot-strip={variant === 'badge' ? undefined : ''}
      className={cn('gn-meta', className)}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="gn-meta font-semibold text-[var(--ink-muted)]">{t('r20.coverage.title')}</span>
        <span className="gn-meta text-[var(--ink-subtle)]">
          {t('r20.coverage.independentSources', { count: result.independentSourceCount })}
        </span>
        {result.collapsedReprintCount > 0 && (
          <span className="gn-meta text-[var(--ink-subtle)]">
            {t('r20.coverage.collapsedReprints', { count: result.collapsedReprintCount })}
          </span>
        )}
        <div className="contents tabular-nums">
          {DIMENSIONS.map((dimension) => {
            const bucket = result.buckets.find((item) => item.dimension === dimension)
            const count = bucket?.count ?? 0
            const isMissing = missing.has(dimension)
            return (
              <span
                key={dimension}
                title={isMissing ? t('r20.coverage.missing') : t('r20.coverage.covered')}
                className={cn(
                  'gn-meta',
                  isMissing ? 'text-[var(--ink-subtle)]' : 'font-semibold text-[var(--ink)]',
                )}
              >
                {t(dimensionLabelKey(dimension))} · {count}
              </span>
            )
          })}
        </div>
      </div>
      {!compact && result.missingDimensions.length > 0 && (
        <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 gn-meta text-[var(--ink-muted)]">
          {result.missingDimensions.map((dimension) => (
            <li key={dimension}>
              {t('r20.coverage.missing')} · {t(dimensionLabelKey(dimension))}
            </li>
          ))}
        </ul>
      )}
      {!compact && (
        <p className="gn-meta mt-1 text-[var(--ink-subtle)]">{t('r20.coverage.neutrality')}</p>
      )}
    </section>
  )
  if (variant !== 'badge') return details
  return (
    <div ref={root} data-coverage-blindspot-strip="" className="relative shrink-0">
      <button ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={open}
        className="gn-meta cursor-pointer whitespace-nowrap text-[var(--accent)]" onClick={() => setOpen(!open)}>
        {t('r20.coverage.badge', { covered: 5 - missing.size, sources: result.independentSourceCount })}
      </button>
      {open && <dialog open aria-label={t('r20.coverage.title')}
        className="absolute top-full right-auto left-0 z-30 m-0 mt-2 max-h-none w-80 max-w-none rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--sheet)] p-3 text-[var(--ink)] shadow-[var(--shadow-card)]">
        {details}
      </dialog>}
    </div>
  )
}
