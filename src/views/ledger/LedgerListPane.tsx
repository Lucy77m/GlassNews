import { useRef } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { GlassTabs } from '@/components/liquid-glass'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { PredictionCapsule } from '@/contracts/glassnews'
import { formatDateZh, formatRelativeTimeZh } from '@/lib/format'
import { resolveReviewBucket } from '@/lib/review-queue'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'
import { StatusBadge, QueueUrgencyPill } from './LedgerParts'
import {
  VERIFIED_SUB_FILTERS,
  type LedgerQueueFilter,
  type VerifiedSubFilter,
} from './LedgerModel'

export function LedgerListPane({
  queueFilter,
  setQueueFilter,
  verifiedSubFilter,
  setVerifiedSubFilter,
  domainLabel,
  onResetDomain,
  filterOptions,
  filtered,
  selected,
  capsules,
  now,
  setSelectedId,
}: {
  queueFilter: LedgerQueueFilter
  setQueueFilter: (filter: LedgerQueueFilter) => void
  verifiedSubFilter: VerifiedSubFilter
  setVerifiedSubFilter: (filter: VerifiedSubFilter) => void
  domainLabel?: string
  onResetDomain: () => void
  filterOptions: Array<{ value: LedgerQueueFilter; label: string }>
  filtered: PredictionCapsule[]
  selected: PredictionCapsule | null
  capsules: PredictionCapsule[]
  now: Date
  setSelectedId: (id: string) => void
}) {
  const { t } = useI18n()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  return (
          <section
            aria-label={t('aiDesk.predictionRecordList')}
            className="gn-sheet flex h-full flex-col overflow-hidden"
          >
            <div className="shrink-0 border-b border-[var(--rule)] px-5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 overflow-x-auto">
                  <GlassTabs
                    aria-label={t('aiDesk.predictionQueueFiltering')}
                    size="sm"
                    value={queueFilter}
                    onValueChange={(next) => {
                      setQueueFilter(next)
                      if (next !== 'verified') setVerifiedSubFilter('all')
                    }}
                    options={filterOptions}
                    className="bg-[var(--segment-track)]"
                    highlightClassName="bg-[var(--surface)] shadow-[var(--segment-shadow)]"
                  />
                </div>
                {domainLabel && (
                  <EditorialButton variant="secondary" size="sm" onClick={onResetDomain}>{t('aiDesk.showAllFields')}</EditorialButton>
                )}
              </div>

              {queueFilter === 'verified' && (
                <div
                  role="group"
                  aria-label={t('aiDesk.verifiedStatusBreakdown')}
                  className="mt-2 flex flex-wrap items-center gap-1 border-t border-[var(--rule-subtle)] pt-2"
                >
                  {VERIFIED_SUB_FILTERS.map((sub) => {
                    const activeSub = verifiedSubFilter === sub.id
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        aria-pressed={activeSub}
                        onClick={() => setVerifiedSubFilter(sub.id)}
                        className={cn(
                          'gn-meta cursor-pointer rounded-[6px] border px-2 py-0.5 font-medium transition-colors',
                          activeSub
                            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                            : 'border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                        )}
                      >
                        {sub.label}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="relative flex min-h-0 flex-1 flex-col">
            <div ref={scrollRef} className="gn-scroll-fade min-h-0 flex-1 space-y-1 overflow-y-auto p-3 pb-6">
              {filtered.length === 0 ? (
                <div className="flex h-full min-h-[180px] flex-col items-center justify-center px-6 text-center">
                  <p className="gn-body text-[var(--ink-muted)]">
                    {domainLabel
                      ? t('aiDesk.thereAreCurrentlyNoMatching', { domainLabel })
                      : t('aiDesk.thereAreNoPredictionRecords')}
                  </p>
                  {queueFilter !== 'all' ? (
                    <EditorialButton
                      variant="secondary"
                      size="sm"
                      className="mt-3"
                      onClick={() => {
                        setQueueFilter('all')
                        setVerifiedSubFilter('all')
                      }}
                    >{t('aiDesk.viewAllForecastRecords')}</EditorialButton>
                  ) : domainLabel ? (
                    <EditorialButton
                      variant="secondary"
                      size="sm"
                      className="mt-3"
                      onClick={onResetDomain}
                    >{t('aiDesk.returnToAllAreas')}</EditorialButton>
                  ) : null}
                </div>
              ) : (
                filtered.map((cap) => {
                  const active = selected?.id === cap.id
                  const ordinal = capsules.findIndex((c) => c.id === cap.id) + 1
                  const bucket = resolveReviewBucket(cap, now)

                  return (
                    <button
                      key={cap.id}
                      type="button"
                      onClick={() => setSelectedId(cap.id)}
                      className={cn(
                        'gn-row-py relative block w-full cursor-pointer rounded-[var(--r-md)] border px-5 text-left transition-[background-color,border-color,box-shadow,transform] duration-150 active:scale-[0.995]',
                        active
                          ? 'border-[var(--rule-strong)] bg-[var(--paper)] shadow-[var(--shadow-card)]'
                          : 'border-transparent bg-transparent hover:border-[var(--rule)] hover:bg-[var(--paper)]/70',
                      )}
                    >
                      <div className="gn-meta flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              'font-semibold tabular-nums',
                              active ? 'text-[var(--accent)]' : 'text-[var(--ink-subtle)]',
                            )}
                          >
                            #{String(ordinal).padStart(2, '0')}
                          </span>
                          <StatusBadge status={cap.status} />
                          <QueueUrgencyPill bucket={bucket} snoozedUntil={cap.snoozedUntil} />
                          <span className="text-[var(--ink-muted)]">
                            {cap.originMode === 'swarm' ? t('common.trendDeduction') : t('common.multiPartyResearchAndJudgment')}
                          </span>
                          {cap.modelUsed && (
                            <>
                              <span className="text-[var(--ink-subtle)]">·</span>
                              <span className="text-[var(--ink-subtle)]">{cap.modelUsed}</span>
                            </>
                          )}
                        </div>
                        <span className="text-[var(--ink-subtle)] tabular-nums">
                          {cap.confidenceLabel} · {formatRelativeTimeZh(cap.createdAt)}
                        </span>
                      </div>

                      <p className="gn-prose mt-1.5 font-medium text-[var(--ink)]">
                        {cap.claim}
                      </p>

                      <div className="gn-caption mt-1 flex flex-wrap items-center justify-between gap-2 text-[var(--ink-subtle)] tabular-nums">
                        <span className="truncate">{t('aiDesk.relatedTopics')}{cap.clusterHeadline}</span>
                        <span className="shrink-0">{t('aiDesk.maturity2')}{formatDateZh(cap.dueAt)}</span>
                      </div>
                    </button>
                  )
                })
              )}
            </div>
            <ScrollToTopButton scrollRef={scrollRef} resetKey={queueFilter + ':' + verifiedSubFilter} />
            </div>
          </section>
  )
}
