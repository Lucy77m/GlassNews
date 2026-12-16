import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  BellOff,
  CalendarClock,
  Clock,
  ExternalLink,
  FileText,
  PauseCircle,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { RailColumn } from '@/components/common/RailColumn'
import { GlassButton, GlassCounter, GlassTabs } from '@/components/liquid-glass'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { CapsuleStatus, PredictionCapsule } from '@/contracts/glassnews'
import { buildCapsuleMarkdown } from '@/lib/export-markdown'
import { formatDateZh, formatRelativeTimeZh, openExternalUrl, statusLabel } from '@/lib/format'
import {
  computeAccuracyStats,
  computeModelAccuracyStats,
  resolveReviewBucket,
  sortCapsulesByUrgency,
} from '@/lib/review-queue'
import type { VerificationPayload } from '@/lib/workspace-filters'
import { cn } from '@/lib/utils'
import { CalibrationDiagram } from './CalibrationDiagram'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

export type LedgerQueueFilter = 'all' | 'due_today' | 'upcoming' | 'snoozed' | 'verified' | 'invalid_date'
type VerifiedSubFilter =
  | 'all'
  | 'verified_true'
  | 'verified_partial'
  | 'verified_reversed'
  | 'verified_unclear'
type VerifiedOutcome = Exclude<CapsuleStatus, 'pending'>

type LedgerViewProps = {
  capsules: PredictionCapsule[]
  domainLabel?: string
  rightRailCollapsed?: boolean
  initialQueueFilter?: LedgerQueueFilter
  queueFilterToken?: number
  showDueBanner: boolean
  onMuteReminders7d: () => void
  onResetDomain: () => void
  onVerify: (id: string, payload: VerificationPayload) => void
  onSnooze: (id: string, days: number) => void
  onResumeSnooze: (id: string) => void
  onDelete: (id: string) => void
  onCorrectDueDate: (id: string, dueAt: string) => void
  onToast: (message: string) => void
}

const QUEUE_FILTERS: Array<{ id: LedgerQueueFilter; label: string }> = [
  { id: 'all', get label() { return tr('common.all') } },
  { id: 'due_today', get label() { return tr('aiDesk.expiresToday') } },
  { id: 'upcoming', get label() { return tr('aiDesk.toBeVerified') } },
  { id: 'snoozed', get label() { return tr('aiDesk.postponed') } },
  { id: 'verified', get label() { return tr('aiDesk.verified') } },
  { id: 'invalid_date', get label() { return tr('aiDesk.dateAnomaly') } },
]

const VERIFIED_SUB_FILTERS: Array<{ id: VerifiedSubFilter; label: string }> = [
  { id: 'all', get label() { return tr('aiDesk.allVerified') } },
  { id: 'verified_true', get label() { return tr('aiDesk.asExpected') } },
  { id: 'verified_partial', get label() { return tr('aiDesk.partialDeviation') } },
  { id: 'verified_reversed', get label() { return tr('aiDesk.notEstablished') } },
  { id: 'verified_unclear', get label() { return tr('aiDesk.unableToJudge') } },
]

const VERIFY_OUTCOMES: Array<{ value: VerifiedOutcome; glyph: string; label: string }> = [
  { value: 'verified_true', glyph: '✓', get label() { return tr('aiDesk.asExpected') } },
  { value: 'verified_partial', glyph: '~', get label() { return tr('aiDesk.partialDeviation') } },
  { value: 'verified_reversed', glyph: '✕', get label() { return tr('aiDesk.notEstablished') } },
  { value: 'verified_unclear', glyph: '?', get label() { return tr('aiDesk.unableToJudge') } },
]

const STATUS_BADGE_STYLE: Record<
  CapsuleStatus,
  { glyph: string; pillClass: string }
> = {
  verified_true: {
    glyph: '✓',
    pillClass:
      'border-[var(--pine-border)] bg-[var(--pine-soft)] text-[var(--pine)]',
  },
  verified_partial: {
    glyph: '~',
    pillClass:
      'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]',
  },
  verified_reversed: {
    glyph: '✕',
    pillClass:
      'border-[var(--vermilion-border)] bg-[var(--vermilion-soft)] text-[var(--vermilion)]',
  },
  verified_unclear: {
    glyph: '?',
    pillClass:
      'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]',
  },
  pending: {
    glyph: '•',
    pillClass:
      'border-[var(--rule)] bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
  },
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function formatMonthDayZh(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getMonth() + 1}/${d.getDate()}`
}

export function LedgerView({
  capsules,
  domainLabel,
  rightRailCollapsed = false,
  initialQueueFilter = 'all',
  queueFilterToken = 0,
  showDueBanner,
  onMuteReminders7d,
  onResetDomain,
  onVerify,
  onSnooze,
  onResumeSnooze,
  onDelete,
  onCorrectDueDate,
  onToast,
}: LedgerViewProps) {
  const { t } = useI18n()
  const [queueFilter, setQueueFilter] = useState<LedgerQueueFilter>(initialQueueFilter)
  const [verifiedSubFilter, setVerifiedSubFilter] = useState<VerifiedSubFilter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(capsules[0]?.id ?? null)
  const [verifyOpen, setVerifyOpen] = useState(false)
  const [verifyStatus, setVerifyStatus] = useState<VerifiedOutcome>('verified_true')
  const [verifyNote, setVerifyNote] = useState('')
  const [verifyUrlsRaw, setVerifyUrlsRaw] = useState('')
  const [verifyMissedRaw, setVerifyMissedRaw] = useState('')
  const [verifyError, setVerifyError] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  useEffect(() => {
    if (queueFilterToken > 0) {
      setQueueFilter(initialQueueFilter)
      setVerifiedSubFilter('all')
    }
  }, [initialQueueFilter, queueFilterToken])

  useEffect(() => {
    setCorrectedDueAt('')
    setVerifyOpen(false)
    setVerifyError(null)
    setConfirmDeleteId(null)
  }, [selectedId])

  const [now, setNow] = useState(() => new Date())
  const [correctedDueAt, setCorrectedDueAt] = useState('')
  useEffect(() => {
    const refresh = () => setNow(new Date())
    const timer = window.setInterval(refresh, 60_000)
    window.addEventListener('focus', refresh)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [])

  const sortedCapsules = useMemo(
    () => sortCapsulesByUrgency(capsules, now),
    [capsules, now],
  )

  const bucketCounts = useMemo(() => {
    let overdue = 0
    let dueToday = 0
    let upcoming = 0
    let snoozed = 0
    let verified = 0
    let invalidDate = 0
    for (const item of sortedCapsules) {
      const b = resolveReviewBucket(item, now)
      if (b === 'overdue') overdue += 1
      else if (b === 'due_today') dueToday += 1
      else if (b === 'upcoming') upcoming += 1
      else if (b === 'snoozed') snoozed += 1
      else if (b === 'invalid_date') invalidDate += 1
      else verified += 1
    }
    return {
      all: sortedCapsules.length,
      overdue,
      dueToday,
      dueCombined: overdue + dueToday,
      upcoming,
      snoozed,
      verified,
      invalidDate,
    }
  }, [sortedCapsules, now])

  const filtered = useMemo(() => {
    return sortedCapsules.filter((item) => {
      const bucket = resolveReviewBucket(item, now)
      if (queueFilter === 'all') return true
      if (queueFilter === 'due_today') {
        return bucket === 'overdue' || bucket === 'due_today'
      }
      if (queueFilter === 'upcoming') return bucket === 'upcoming'
      if (queueFilter === 'snoozed') return bucket === 'snoozed'
      if (queueFilter === 'invalid_date') return bucket === 'invalid_date'
      const isVerified = bucket === 'verified' || bucket === 'unclear'
      if (!isVerified) return false
      return verifiedSubFilter === 'all' || item.status === verifiedSubFilter
    })
  }, [sortedCapsules, queueFilter, verifiedSubFilter, now])

  useEffect(() => {
    if (filtered.length === 0) {
      if (selectedId !== null) setSelectedId(null)
    } else if (!selectedId || !filtered.some((c) => c.id === selectedId)) {
      setSelectedId(filtered[0].id)
    }
  }, [filtered, selectedId])

  const accuracyStats = useMemo(() => computeAccuracyStats(capsules), [capsules])
  const modelStats = useMemo(() => computeModelAccuracyStats(capsules), [capsules])

  const pendingTotal = bucketCounts.dueCombined + bucketCounts.upcoming + bucketCounts.snoozed
  const verifiedTotal = bucketCounts.verified

  const selected = selectedId ? filtered.find((c) => c.id === selectedId) ?? null : null
  const selectedOrdinal = selected ? capsules.findIndex((c) => c.id === selected.id) + 1 : 0
  const selectedBucket = selected ? resolveReviewBucket(selected, now) : null

  const openVerifyForm = (capsule: PredictionCapsule) => {
    setConfirmDeleteId(null)
    setVerifyError(null)
    setVerifyStatus(
      capsule.status === 'pending' ? 'verified_true' : capsule.status,
    )
    setVerifyNote(capsule.verificationNote ?? '')
    setVerifyUrlsRaw((capsule.evidenceUrls ?? []).join('\n'))
    setVerifyMissedRaw((capsule.missedVariables ?? []).join('、'))
    setVerifyOpen(true)
  }

  const submitVerifyForm = () => {
    if (!selected) return
    const note = verifyNote.trim()
    if (!note) {
      setVerifyError(t('aiDesk.pleaseFillInTheReview'))
      return
    }
    // URLs may legitimately contain commas (query params) — split on newlines
    // only, then dedupe. Splitting on commas corrupted valid evidence links.
    const rawLines = Array.from(
      new Set(
        verifyUrlsRaw
          .split(/[\r\n]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    )
    const invalidUrl = rawLines.find((u) => !isValidHttpUrl(u))
    if (invalidUrl) {
      setVerifyError(t('aiDesk.invalidReferenceEvidenceLinkFormat', { invalidUrl }))
      return
    }
    const missedVariables = verifyMissedRaw
      .split(/[\r\n,，、]+/)
      .map((s) => s.trim())
      .filter(Boolean)

    onVerify(selected.id, {
      status: verifyStatus,
      verificationNote: note,
      evidenceUrls: rawLines,
      missedVariables,
    })
    setVerifyOpen(false)
    setVerifyError(null)
  }

  const exportSingleCapsule = async (capsule: PredictionCapsule) => {
    const md = buildCapsuleMarkdown(capsule)
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(md)
      onToast(t('aiDesk.theMarkdownDocumentOfThe'))
    } catch {
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `glassnews-forecast-${capsule.id.replace(/[^\p{L}\p{N}_-]/gu, '-')}.md`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      onToast(t('aiDesk.thePredictionRecordMdFile'))
    }
  }

  const filterOptions = useMemo(
    () =>
      QUEUE_FILTERS.map((item) => {
        const count = item.id === 'invalid_date' ? bucketCounts.invalidDate :
          item.id === 'all'
            ? bucketCounts.all
            : item.id === 'due_today'
              ? bucketCounts.dueCombined
              : item.id === 'upcoming'
                ? bucketCounts.upcoming
                : item.id === 'snoozed'
                  ? bucketCounts.snoozed
                  : bucketCounts.verified
        return { value: item.id, label: `${item.label} (${count})` }
      }),
    [bucketCounts],
  )

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      {selected?.id && selectedBucket === 'invalid_date' && <div role="alert" className="gn-caption flex flex-wrap items-center gap-2 bg-[var(--amber-soft)] px-5 py-2">
        <label htmlFor="ledger-correct-date">{t('aiDesk.theOriginalExpirationTimeCannot')}</label>
        <input id="ledger-correct-date" type="datetime-local" className="gn-input px-2 py-1" value={correctedDueAt} onChange={(event) => setCorrectedDueAt(event.target.value)} />
        <EditorialButton
          variant="primary"
          size="sm"
          disabled={!Number.isFinite(Date.parse(correctedDueAt))}
          onClick={() => {
            onCorrectDueDate(selected.id, new Date(correctedDueAt).toISOString())
            setCorrectedDueAt('')
          }}
        >{t('aiDesk.saveTheDate')}</EditorialButton>
      </div>}
      <h1 className="sr-only">{t('common.forecastReview')}</h1>

      <SplitWorkspace railPosition="right"
        className="min-h-0 flex-1"
        collapsed={rightRailCollapsed}
        topLeft={
          <section
            aria-label={t('aiDesk.forecastReviewStatisticsAndModel')}
            className="gn-sheet grid grid-cols-1 divide-y divide-[var(--rule)] md:grid-cols-2 md:divide-x md:divide-y-0"
          >
            <div className="flex flex-col justify-between px-6 py-3.5">
              <h2 className="gn-meta font-semibold text-[var(--ink)]">{t('aiDesk.historicalForecastStatistics')}</h2>
              <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 tabular-nums">
                <div>
                  <div className="gn-meta text-[var(--ink-subtle)]">{t('aiDesk.totalNumberOfRecords')}</div>
                  <div className="mt-0.5 text-[22px] font-bold leading-tight tracking-[-0.02em] text-[var(--ink)]">
                    <GlassCounter value={capsules.length} follow />
                  </div>
                </div>
                <div>
                  <div className="gn-meta flex items-center gap-1.5 text-[var(--ink-subtle)]">
                    <span>{t('aiDesk.toBeVerified')}</span>
                    {bucketCounts.dueCombined > 0 && (
                      <span className="rounded-[var(--r-xs)] bg-[var(--amber-soft)] px-1.5 py-0.5 font-semibold text-[var(--amber)]">
                        {bucketCounts.dueCombined}{' '}{t('aiDesk.maturity')}</span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[22px] font-bold leading-tight tracking-[-0.02em] text-[var(--ink)]">
                    <GlassCounter value={pendingTotal} follow />
                  </div>
                </div>
                <div>
                  <div className="gn-meta text-[var(--ink-subtle)]">{t('aiDesk.verified')}</div>
                  <div className="mt-0.5 text-[22px] font-bold leading-tight tracking-[-0.02em] text-[var(--ink)]">
                    <GlassCounter value={verifiedTotal} follow />
                  </div>
                </div>
                <div>
                  <div className="gn-meta text-[var(--ink-subtle)]">{t('aiDesk.overallAccuracy')}</div>
                  <div className="mt-0.5 text-[22px] font-bold leading-tight tracking-[-0.02em] text-[var(--accent)]">
                    {accuracyStats.hitRatePct !== null ? (
                      <>
                        <GlassCounter value={accuracyStats.hitRatePct} follow />%
                      </>
                    ) : (
                      '—'
                    )}
                  </div>
                </div>
              </div>
              <div className="gn-meta mt-2 text-[var(--ink-subtle)] tabular-nums">{t('aiDesk.complianceWithExpectationsWillBe')}{' '}{accuracyStats.scorableCount}{' '}{t('aiDesk.articleUnableToDetermine')}{' '}
                {accuracyStats.unclearCount}{' '}{t('aiDesk.barNotIncludedInThe')}</div>
            </div>

            <CalibrationDiagram capsules={capsules} />
          </section>
        }
        topRight={
          <div className="gn-panel h-full px-5 py-3.5">
            <div className="gn-meta flex items-center justify-between gap-2">
              <h2 className="font-semibold text-[var(--ink)]">{t('aiDesk.accuracyOfEachModel')}</h2>
              <span className="text-[var(--ink-subtle)] tabular-nums">{t('aiDesk.doesNotContainCannotBe')}</span>
            </div>
            {modelStats.length === 0 ? (
              <p className="gn-caption mt-3 text-[var(--ink-subtle)]">{t('aiDesk.thereIsCurrentlyNoModel')}</p>
            ) : (
              <div className="mt-2.5 space-y-2">
                {modelStats.map((row) => (
                  <div key={row.modelUsed} className="gn-caption tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-[var(--ink)]">
                        {row.modelUsed}
                      </span>
                      <span className="shrink-0 text-[var(--ink-muted)]">
                        {row.hitRatePct !== null
                          ? t('aiDesk.itemsCanBeScored', { hitRatePct: row.hitRatePct, scorableCount: row.scorableCount })
                          : t('aiDesk.toBeVerified2')}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--track-well)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
                        style={{ width: `${row.hitRatePct ?? 0}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        }
        middleBand={
          showDueBanner && bucketCounts.dueCombined > 0 ? (
            <div className="shrink-0 px-2.5 pb-1.5">
              <div
                role="region"
                aria-label={t('aiDesk.expirationForecastLocalReminder')}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--r-sm)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-4 py-2"
              >
                <div className="gn-caption flex items-center gap-2 font-medium text-[var(--ink)] tabular-nums">
                  <Clock size={14} className="shrink-0 text-[var(--amber)]" aria-hidden />
                  <span>{t('aiDesk.todayThereIs')}{' '}<strong>{bucketCounts.dueCombined}</strong>{' '}{t('aiDesk.predictionExpiry')}{bucketCounts.overdue > 0 ? t('aiDesk.articlesIncludingHaveExpired', { overdue: bucketCounts.overdue }) : ''}{t('aiDesk.youCanClickTheButton')}</span>
                </div>
                <div className="flex items-center gap-2">
                  <EditorialButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setQueueFilter('due_today')
                      setVerifiedSubFilter('all')
                    }}
                  >{t('aiDesk.onlyLookAtTodayS')}</EditorialButton>
                  <EditorialButton
                    variant="ghost"
                    size="sm"
                    icon={<BellOff size={12} />}
                    onClick={onMuteReminders7d}
                  >{t('settings.snoozeRemindersFor7Days')}</EditorialButton>
                </div>
              </div>
            </div>
          ) : null
        }
        main={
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

            <div className="gn-scroll-fade min-h-0 flex-1 space-y-1 overflow-y-auto p-3 pb-6">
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
          </section>
        }
        rail={
          <RailColumn
            ariaLabel={t('aiDesk.forecastReviewDetails')}
            header={
              selected ? (
                <div className="flex w-full items-center justify-between gap-2">
                  <h2 className="gn-ui font-semibold text-[var(--ink)] tabular-nums">{t('aiDesk.forecastRecord')}{String(selectedOrdinal).padStart(2, '0')}
                  </h2>
                  <div className="flex items-center gap-1.5">
                    {selectedBucket && (
                      <QueueUrgencyPill
                        bucket={selectedBucket}
                        snoozedUntil={selected.snoozedUntil}
                      />
                    )}
                    <StatusBadge status={selected.status} />
                  </div>
                </div>
              ) : undefined
            }
            footer={
              selected && !verifyOpen ? (
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  {confirmDeleteId === selected.id ? (
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="gn-meta text-[var(--vermilion)]">{t('aiDesk.confirmDeletionRecord')}{String(selectedOrdinal).padStart(2, '0')}？
                      </span>
                      <div className="flex items-center gap-2">
                        <EditorialButton
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmDeleteId(null)}
                        >{t('common.cancel')}</EditorialButton>
                        <EditorialButton
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            setConfirmDeleteId(null)
                            onDelete(selected.id)
                          }}
                        >{t('aiDesk.confirmDeletion')}</EditorialButton>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <EditorialButton
                          variant="secondary"
                          size="md"
                          icon={<FileText size={14} />}
                          onClick={() => void exportSingleCapsule(selected)}
                        >{t('aiDesk.exportMd')}</EditorialButton>
                        <EditorialButton
                          variant="danger"
                          size="md"
                          aria-label={t('aiDesk.deletePredictionRecords')}
                          icon={<Trash2 size={13} />}
                          onClick={() => setConfirmDeleteId(selected.id)}
                        >{t('settings.delete')}</EditorialButton>
                      </div>

                      {selected.status === 'pending' ? (
                        <GlassButton
                          size="sm"
                          material="tinted"
                          pull={false}
                          onClick={() => openVerifyForm(selected)}
                          className="bg-[var(--accent)] text-[var(--surface)]"
                        >{t('aiDesk.verificationResults')}</GlassButton>
                      ) : (
                        <EditorialButton
                          variant="secondary"
                          size="md"
                          onClick={() => openVerifyForm(selected)}
                        >{t('aiDesk.modificationVerification')}</EditorialButton>
                      )}
                    </>
                  )}
                </div>
              ) : undefined
            }
          >
            {!selected ? (
              <div className="flex h-full min-h-[200px] items-center justify-center px-8 text-center gn-ui leading-[1.65] text-[var(--ink-subtle)]">{t('aiDesk.selectAnyPredictionRecordOn')}</div>
            ) : (
              <div className="space-y-3">
                {verifyOpen && (
                  <div className="gn-panel border-[var(--accent-border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]">
                    <div className="flex items-center justify-between">
                      <h3 className="gn-ui font-semibold text-[var(--ink)]">{t('aiDesk.enterVerificationConclusion')}</h3>
                      <EditorialButton
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setVerifyOpen(false)
                          setVerifyError(null)
                        }}
                      >{t('common.cancel')}</EditorialButton>
                    </div>

                    <div className="mt-3 space-y-3">
                      <div>
                        <div className="gn-meta mb-1.5 font-medium text-[var(--ink-muted)]">{t('aiDesk.actualDirectionDeterminationRequired')}</div>
                        <div
                          role="radiogroup"
                          aria-label={t('aiDesk.actualTrendDetermination')}
                          className="grid grid-cols-2 gap-1.5"
                        >
                          {VERIFY_OUTCOMES.map((opt, index) => {
                            const active = verifyStatus === opt.value
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                tabIndex={active ? 0 : -1}
                                onKeyDown={(event) => {
                                  if (event.nativeEvent.isComposing || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
                                  event.preventDefault()
                                  const delta = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1
                                  const next = event.key === 'Home' ? 0 : event.key === 'End' ? VERIFY_OUTCOMES.length - 1 : (index + delta + VERIFY_OUTCOMES.length) % VERIFY_OUTCOMES.length
                                  setVerifyStatus(VERIFY_OUTCOMES[next].value)
                                  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
                                }}
                                onClick={() => setVerifyStatus(opt.value)}
                                className={cn(
                                  'gn-caption flex cursor-pointer items-center justify-center gap-1.5 rounded-[var(--r-sm)] border px-2.5 py-1.5 font-medium transition-colors',
                                  active
                                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                                    : 'border-[var(--rule)] bg-[var(--paper)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                                )}
                              >
                                <span aria-hidden>{opt.glyph}</span>
                                <span>{opt.label}</span>
                              </button>
                            )
                          })}
                        </div>
                        {verifyStatus === 'verified_unclear' && (
                          <p className="gn-meta mt-1 text-[var(--ink-subtle)]">{t('aiDesk.unableToDetermineWillBe')}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="verify-note-input"
                          className="gn-meta mb-1 block font-medium text-[var(--ink-muted)]"
                        >{t('aiDesk.reviewInstructionsRequired')}</label>
                        <textarea
                          id="verify-note-input"
                          rows={3}
                          value={verifyNote}
                          onChange={(e) => {
                            setVerifyNote(e.target.value)
                            if (verifyError) setVerifyError(null)
                          }}
                          placeholder={t('aiDesk.writeDownTheReasonsWhy')}
                          className="gn-input gn-caption w-full resize-y py-2 leading-[1.55]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="verify-urls-input"
                          className="gn-meta mb-1 block font-medium text-[var(--ink-muted)]"
                        >{t('aiDesk.referenceEvidenceLinksOptionalOne')}</label>
                        <textarea
                          id="verify-urls-input"
                          rows={2}
                          value={verifyUrlsRaw}
                          onChange={(e) => {
                            setVerifyUrlsRaw(e.target.value)
                            if (verifyError) setVerifyError(null)
                          }}
                          placeholder="https://..."
                          className="gn-input gn-meta w-full resize-y py-1.5 font-mono"
                        />
                        {!verifyUrlsRaw.trim() && (
                          <p className="gn-meta mt-1 text-[var(--ink-subtle)]">{t('aiDesk.itIsRecommendedToAdd')}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="verify-missed-input"
                          className="gn-meta mb-1 block font-medium text-[var(--ink-muted)]"
                        >{t('aiDesk.factorsNotConsideredOptionalSeparated')}</label>
                        <input
                          id="verify-missed-input"
                          type="text"
                          value={verifyMissedRaw}
                          onChange={(e) => setVerifyMissedRaw(e.target.value)}
                          placeholder={t('aiDesk.forExampleEarlyDisclosureOf')}
                          className="gn-input gn-meta h-8 w-full"
                        />
                      </div>

                      {verifyError && (
                        <div role="alert" className="gn-meta rounded-[var(--r-xs)] bg-[var(--vermilion-soft)] px-2.5 py-1.5 text-[var(--vermilion)]">
                          {verifyError}
                        </div>
                      )}

                      <div className="flex justify-end gap-2 pt-1">
                        <EditorialButton
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setVerifyOpen(false)
                            setVerifyError(null)
                          }}
                        >{t('common.cancel')}</EditorialButton>
                        <EditorialButton
                          variant="primary"
                          size="sm"
                          onClick={submitVerifyForm}
                        >{t('aiDesk.submitForVerification')}</EditorialButton>
                      </div>
                    </div>
                  </div>
                )}

                <div className="divide-y divide-[var(--rule)]">
                  <section className="py-3.5 first:pt-1">
                    <div className="gn-meta font-medium text-[var(--ink-subtle)]">{t('aiDesk.predictContent')}</div>
                    <p className="gn-lead mt-1.5 font-semibold text-[var(--ink)]">
                      {selected.claim}
                    </p>
                  </section>

                  <section className="py-3.5">
                    <div className="gn-meta font-medium text-[var(--ink-subtle)]">{t('aiDesk.verificationStandards2')}</div>
                    <p className="gn-ui mt-1.5 leading-[1.6] text-[var(--ink-muted)]">
                      {selected.checkCriteria}
                    </p>
                  </section>

                  <section className="gn-caption grid grid-cols-2 gap-3 py-3.5 tabular-nums">
                    <div>
                      <div className="text-[var(--ink-subtle)]">{t('aiDesk.useModel')}</div>
                      <div className="mt-1 font-medium text-[var(--ink)]">
                        {selected.modelUsed ?? t('common.localWorkbench')}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--ink-subtle)]">{t('aiDesk.confidenceAssessment')}</div>
                      <div className="mt-1 font-medium text-[var(--ink)]">
                        {selected.confidenceLabel}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--ink-subtle)]">{t('aiDesk.expirationTime')}</div>
                      <div className="mt-1 font-medium text-[var(--ink)]">
                        {formatDateZh(selected.dueAt)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--ink-subtle)]">
                        {selected.snoozedUntil
                          ? t('aiDesk.postponedTo')
                          : selected.verifiedAt
                            ? t('aiDesk.verificationTime')
                            : t('aiDesk.createdIn')}
                      </div>
                      <div className="mt-1 font-medium text-[var(--ink)]">
                        {selected.snoozedUntil
                          ? formatDateZh(selected.snoozedUntil)
                          : selected.verifiedAt
                            ? formatDateZh(selected.verifiedAt)
                            : formatRelativeTimeZh(selected.createdAt)}
                      </div>
                    </div>
                  </section>

                  {selected.status === 'pending' && !verifyOpen && (
                    <section className="py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="gn-meta flex items-center gap-1.5 font-medium text-[var(--ink-muted)]">
                          <CalendarClock size={13} aria-hidden />
                          <span>{t('aiDesk.postponeReview')}</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[1, 3, 7].map((days) => (
                            <EditorialButton
                              key={days}
                              variant="secondary"
                              size="sm"
                              onClick={() => onSnooze(selected.id, days)}
                            >{t('aiDesk.postpone')}{' '}{days}{' '}{t('aiDesk.sky')}</EditorialButton>
                          ))}
                          {selectedBucket === 'snoozed' && (
                            <EditorialButton
                              variant="primary"
                              size="sm"
                              icon={<RotateCcw size={12} />}
                              onClick={() => onResumeSnooze(selected.id)}
                            >{t('aiDesk.recoveryQueue')}</EditorialButton>
                          )}
                        </div>
                      </div>
                    </section>
                  )}

                  {selected.verificationNote && (
                    <section className="py-3.5">
                      <div className="gn-meta font-medium text-[var(--ink-subtle)]">{t('aiDesk.reviewResults')}</div>
                      <p className="gn-prose mt-1.5 text-[var(--ink)]">
                        {selected.verificationNote}
                      </p>
                    </section>
                  )}

                  {selected.missedVariables && selected.missedVariables.length > 0 && (
                    <section className="py-3.5">
                      <div className="gn-meta font-medium text-[var(--vermilion)]">{t('aiDesk.factorsNotConsidered')}</div>
                      <ul className="gn-caption mt-1.5 space-y-1 text-[var(--ink-muted)]">
                        {selected.missedVariables.map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {selected.evidenceUrls && selected.evidenceUrls.length > 0 && (
                    <section className="py-3.5">
                      <div className="gn-meta font-medium text-[var(--ink-subtle)]">{t('aiDesk.referenceEvidence')}</div>
                      <div className="mt-1.5 space-y-1">
                        {selected.evidenceUrls.map((url) => (
                          <button
                            key={url}
                            type="button"
                            onClick={() => void openExternalUrl(url)}
                            className="gn-caption flex min-h-6 cursor-pointer items-center gap-1.5 text-[var(--accent)] hover:underline"
                          >
                            <span className="truncate">{url}</span>
                            <ExternalLink size={12} />
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              </div>
            )}
          </RailColumn>
        }
      />
    </div>
  )
}

function StatusBadge({ status }: { status: CapsuleStatus }) {
  const style = STATUS_BADGE_STYLE[status]
  return (
    <span
      className={cn(
        'gn-meta inline-flex shrink-0 items-center gap-1 rounded-[var(--r-xs)] border px-1.5 py-0.5 font-medium leading-none',
        style.pillClass,
      )}
    >
      <span aria-hidden>{style.glyph}</span>
      <span>{statusLabel(status)}</span>
    </span>
  )
}

function QueueUrgencyPill({
  bucket,
  snoozedUntil,
}: {
  bucket: ReturnType<typeof resolveReviewBucket>
  snoozedUntil?: string
}) {
  const { t } = useI18n()
  if (bucket === 'invalid_date') return <span className="gn-meta text-[var(--vermilion)]">{t('aiDesk.dateAnomaly')}</span>
  if (bucket === 'overdue') {
    return (
      <span className="gn-meta inline-flex shrink-0 items-center gap-1 rounded-[var(--r-xs)] border border-[var(--vermilion-border)] bg-[var(--vermilion-soft)] px-1.5 py-0.5 font-semibold leading-none text-[var(--vermilion)]">
        <AlertCircle size={10} aria-hidden />
        <span>{t('aiDesk.overdue')}</span>
      </span>
    )
  }
  if (bucket === 'due_today') {
    return (
      <span className="gn-meta inline-flex shrink-0 items-center gap-1 rounded-[var(--r-xs)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-1.5 py-0.5 font-semibold leading-none text-[var(--amber)]">
        <Clock size={10} aria-hidden />
        <span>{t('aiDesk.expiresToday')}</span>
      </span>
    )
  }
  if (bucket === 'snoozed') {
    return (
      <span className="gn-meta inline-flex shrink-0 items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-medium leading-none text-[var(--ink-muted)] tabular-nums">
        <PauseCircle size={10} aria-hidden />
        <span>{t('aiDesk.postponed')}{snoozedUntil ? t('aiDesk.to', { v0: formatMonthDayZh(snoozedUntil) }) : ''}</span>
      </span>
    )
  }
  return null
}
