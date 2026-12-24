import type { ToastFn } from '@/lib/toast-store'
import { saveGeneratedFile } from '@/platform/save-generated-file'
import { useMemo, useState } from 'react'
import { BellOff, Clock } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { PredictionCapsule, TopicCluster } from '@/contracts/glassnews'
import { buildCapsuleMarkdown } from '@/lib/export-markdown'
import {
  computeAccuracyStats,
  computeModelAccuracyStats,
} from '@/lib/review-queue'
import { DOMAIN_LABELS, filterCapsulesByDomain, type DomainFilter, type VerificationPayload } from '@/lib/workspace-filters'
import { useI18n } from '@/i18n/useI18n'
import { LedgerDetailRail } from './LedgerDetailRail'
import { LedgerListPane } from './LedgerListPane'
import { LedgerStatsLeft, LedgerStatsRight } from './LedgerStatsHeader'
import { useLedgerQueue } from './useLedgerQueue'
import {
  isValidHttpUrl,
  buildLedgerFilterOptions,
  type LedgerQueueFilter,
  type VerifiedOutcome,
  type VerifiedSubFilter,
} from './LedgerModel'

type LedgerViewProps = {
  capsules: PredictionCapsule[]
  clusters: TopicCluster[]
  rightRailCollapsed?: boolean
  initialQueueFilter?: LedgerQueueFilter
  queueFilterToken?: number
  showDueBanner: boolean
  onMuteReminders7d: () => void
  onVerify: (id: string, payload: VerificationPayload) => void
  onSnooze: (id: string, days: number) => void
  onResumeSnooze: (id: string) => void
  onDelete: (id: string) => void
  onCorrectDueDate: (id: string, dueAt: string) => void
  onToast: ToastFn
}

export function LedgerView({
  capsules: allCapsules,
  clusters,
  rightRailCollapsed = false,
  initialQueueFilter = 'all',
  queueFilterToken = 0,
  showDueBanner,
  onMuteReminders7d,
  onVerify,
  onSnooze,
  onResumeSnooze,
  onDelete,
  onCorrectDueDate,
  onToast,
}: LedgerViewProps) {
  const { t } = useI18n()
  const [ledgerDomain, setLedgerDomain] = useState<DomainFilter>('all')
  const capsules = useMemo(() => filterCapsulesByDomain(allCapsules, clusters, ledgerDomain), [allCapsules, clusters, ledgerDomain])
  const domainLabel = ledgerDomain === 'all' ? undefined : DOMAIN_LABELS[ledgerDomain]
  const onResetDomain = () => setLedgerDomain('all')
  const [verifyOpen, setVerifyOpen] = useState(false)
  const [verifyStatus, setVerifyStatus] = useState<VerifiedOutcome>('verified_true')
  const [verifyNote, setVerifyNote] = useState('')
  const [verifyUrlsRaw, setVerifyUrlsRaw] = useState('')
  const [verifyMissedRaw, setVerifyMissedRaw] = useState('')
  const [verifyError, setVerifyError] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [correctedDueAt, setCorrectedDueAt] = useState('')
  const resetSelectionEditor = () => {
    setCorrectedDueAt('')
    setVerifyOpen(false)
    setVerifyError(null)
    setConfirmDeleteId(null)
  }
  const {
    queueFilter, setQueueFilter, verifiedSubFilter, setVerifiedSubFilter, bucketCounts, filtered,
    selected, selectedOrdinal, selectedBucket, selectCapsule, now,
  } = useLedgerQueue({ capsules, initialQueueFilter, queueFilterToken, resetSelectionEditor })

  const accuracyStats = useMemo(() => computeAccuracyStats(capsules), [capsules])
  const modelStats = useMemo(() => computeModelAccuracyStats(capsules), [capsules])

  const pendingTotal = bucketCounts.dueCombined + bucketCounts.upcoming + bucketCounts.snoozed
  const verifiedTotal = bucketCounts.verified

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
      onToast(t('aiDesk.theMarkdownDocumentOfThe'), 'success')
    } catch {
      const filename = `glassnews-forecast-${capsule.id.replace(/[^\p{L}\p{N}_-]/gu, '-')}.md`
      const result = await saveGeneratedFile(filename, md)
      if (result === 'canceled') return
      if (result === 'failed') return onToast(t('r21.export.failed'), 'error')
      onToast(t('aiDesk.thePredictionRecordMdFile'), 'success')
    }
  }

  const filterOptions = useMemo(() => buildLedgerFilterOptions(bucketCounts), [bucketCounts])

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
      <label className="gn-caption flex items-center gap-2 px-4 py-1 text-[var(--ink-muted)]">
        {t('r29.ledger.domain')}
        <select className="gn-input px-2 py-1" value={ledgerDomain} onChange={(event) => setLedgerDomain(event.target.value as DomainFilter)}>
          {(Object.keys(DOMAIN_LABELS) as DomainFilter[]).map((key) => <option key={key} value={key}>{DOMAIN_LABELS[key]}</option>)}
        </select>
      </label>

      <SplitWorkspace railPosition="right"
        className="min-h-0 flex-1"
        collapsed={rightRailCollapsed}
        topLeft={
          <LedgerStatsLeft
            capsules={capsules}
            bucketCounts={bucketCounts}
            pendingTotal={pendingTotal}
            verifiedTotal={verifiedTotal}
            accuracyStats={accuracyStats}
          />
        }
        topRight={<LedgerStatsRight modelStats={modelStats} />}
        middleBand={
          showDueBanner && bucketCounts.dueCombined > 0 ? (
            renderBucketFilters({ t, bucketCounts, setQueueFilter, setVerifiedSubFilter, onMuteReminders7d })
          ) : null
        }
        main={
          renderVerificationFilter({ queueFilter, setQueueFilter, verifiedSubFilter, setVerifiedSubFilter, domainLabel, onResetDomain, filterOptions, filtered, selected, capsules, now, selectCapsule })
        }
        rail={
          <LedgerDetailRail
            selected={selected}
            selectedOrdinal={selectedOrdinal}
            selectedBucket={selectedBucket}
            verifyOpen={verifyOpen}
            setVerifyOpen={setVerifyOpen}
            confirmDeleteId={confirmDeleteId}
            setConfirmDeleteId={setConfirmDeleteId}
            onDelete={onDelete}
            exportSingleCapsule={exportSingleCapsule}
            openVerifyForm={openVerifyForm}
            verifyStatus={verifyStatus}
            setVerifyStatus={setVerifyStatus}
            verifyNote={verifyNote}
            setVerifyNote={setVerifyNote}
            verifyUrlsRaw={verifyUrlsRaw}
            setVerifyUrlsRaw={setVerifyUrlsRaw}
            verifyMissedRaw={verifyMissedRaw}
            setVerifyMissedRaw={setVerifyMissedRaw}
            verifyError={verifyError}
            setVerifyError={setVerifyError}
            submitVerifyForm={submitVerifyForm}
            onSnooze={onSnooze}
            onResumeSnooze={onResumeSnooze}
          />
        }
      />
    </div>
  )
}

function renderVerificationFilter({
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
  selectCapsule,
}: {
  queueFilter: LedgerQueueFilter
  setQueueFilter: React.Dispatch<React.SetStateAction<LedgerQueueFilter>>
  verifiedSubFilter: VerifiedSubFilter
  setVerifiedSubFilter: React.Dispatch<React.SetStateAction<VerifiedSubFilter>>
  domainLabel: string | undefined
  onResetDomain: () => void
  filterOptions: { value: LedgerQueueFilter; label: string; }[]
  filtered: PredictionCapsule[]
  selected: PredictionCapsule | null
  capsules: PredictionCapsule[]
  now: Date
  selectCapsule: (id: string | null) => void
}) {
  return (
    <LedgerListPane
      queueFilter={queueFilter}
      setQueueFilter={setQueueFilter}
      verifiedSubFilter={verifiedSubFilter}
      setVerifiedSubFilter={setVerifiedSubFilter}
      domainLabel={domainLabel}
      onResetDomain={onResetDomain}
      filterOptions={filterOptions}
      filtered={filtered}
      selected={selected}
      capsules={capsules}
      now={now}
      setSelectedId={selectCapsule}
    />
  )
}

function renderBucketFilters({
  t,
  bucketCounts,
  setQueueFilter,
  setVerifiedSubFilter,
  onMuteReminders7d,
}: {
  t: ReturnType<typeof useI18n>['t']
  bucketCounts: { all: number; overdue: number; dueToday: number; dueCombined: number; upcoming: number; snoozed: number; verified: number; invalidDate: number; }
  setQueueFilter: React.Dispatch<React.SetStateAction<LedgerQueueFilter>>
  setVerifiedSubFilter: React.Dispatch<React.SetStateAction<VerifiedSubFilter>>
  onMuteReminders7d: () => void
}) {
  return (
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
  )
}
