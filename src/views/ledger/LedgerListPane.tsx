import { useRef } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { EditorialButton } from '@/components/common/EditorialButton'
import { FilterChip } from '@/components/common/FilterChip'
import { ListState } from '@/components/common/PaneState'
import type { PredictionCapsule } from '@/contracts/glassnews'
import { formatDateZh, formatRelativeTimeZh } from '@/lib/format'
import { resolveReviewBucket } from '@/lib/review-queue'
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
              <div className="flex items-start justify-between gap-2">
                <div role="group" aria-label={t('aiDesk.predictionQueueFiltering')} className="flex min-w-0 flex-wrap gap-1.5">
                  {filterOptions.map((option) => (
                    <FilterChip key={option.value} pressed={queueFilter === option.value}
                      onClick={() => {
                        setQueueFilter(option.value)
                        if (option.value !== 'verified') setVerifiedSubFilter('all')
                      }}>{option.label}</FilterChip>
                  ))}
                </div>
                {domainLabel && (
                  <EditorialButton variant="secondary" size="sm" onClick={onResetDomain}>{t('aiDesk.showAllFields')}</EditorialButton>
                )}
              </div>

              {queueFilter === 'verified' && (
                <div
                  role="group"
                  aria-label={t('aiDesk.verifiedStatusBreakdown')}
                  className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[var(--rule-subtle)] pt-2"
                >
                  {VERIFIED_SUB_FILTERS.map((sub) => (
                    <FilterChip key={sub.id} pressed={verifiedSubFilter === sub.id} onClick={() => setVerifiedSubFilter(sub.id)}>{sub.label}</FilterChip>
                  ))}
                </div>
              )}
            </div>

            <div className="relative flex min-h-0 flex-1 flex-col">
            <div ref={scrollRef} className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3 pb-6">
              {filtered.length === 0 ? (
                <ListState kind="empty"
                  title={domainLabel ? t('aiDesk.thereAreCurrentlyNoMatching', { domainLabel }) : t('aiDesk.thereAreNoPredictionRecords')}
                  action={queueFilter !== 'all' ? (
                    <EditorialButton size="sm" onClick={() => {
                      setQueueFilter('all')
                      setVerifiedSubFilter('all')
                    }}>{t('aiDesk.viewAllForecastRecords')}</EditorialButton>
                  ) : domainLabel ? (
                    <EditorialButton size="sm" onClick={onResetDomain}>{t('aiDesk.returnToAllAreas')}</EditorialButton>
                  ) : null} />
              ) : (
                filtered.map((cap) => {
                  const active = selected?.id === cap.id
                  const ordinal = capsules.findIndex((c) => c.id === cap.id) + 1
                  const bucket = resolveReviewBucket(cap, now)

                  return (
                    <button
                      key={cap.id}
                      type="button"
                      data-ledger-record={cap.id}
                      aria-current={active || undefined}
                      onClick={() => setSelectedId(cap.id)}
                      className="gn-pick-row"
                    >
                      <div className="gn-meta flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-[var(--ink-subtle)] tabular-nums">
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
