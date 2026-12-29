import type { ToastFn } from '@/lib/toast-store'
import { saveGeneratedFile } from '@/platform/save-generated-file'
import { useMemo, useState } from 'react'
import { BellOff, Clock } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField } from '@/components/common/Field'
import { PaneState } from '@/components/common/PaneState'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { PredictionCapsule, TopicCluster } from '@/contracts/glassnews'
import { requestConfirm } from '@/lib/confirm-store'
import { buildCapsuleMarkdown } from '@/lib/export-markdown'
import {
  computeAccuracyStats,
  computeModelAccuracyStats,
} from '@/lib/review-queue'
import { useOpenForms } from '@/lib/unsaved-drafts'
import { confirmDiscard } from '@/lib/unsaved-guard'
import { DOMAIN_LABELS, filterCapsulesByDomain, type DomainFilter, type VerificationPayload } from '@/lib/workspace-filters'
import { useI18n } from '@/i18n/useI18n'
import { LedgerDetailRail } from './LedgerDetailRail'
import { LedgerListPane } from './LedgerListPane'
import { LedgerStatsLeft, LedgerStatsRight } from './LedgerStatsHeader'
import { useLedgerQueue } from './useLedgerQueue'
import {
  isValidHttpUrl,
  buildLedgerFilterOptions,
  savedVerification,
  verificationChanged,
  type LedgerQueueFilter,
  type VerifyDraft,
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
  onGoRealtime: () => void
  onToast: ToastFn
}

export function LedgerView(props: LedgerViewProps) {
  const { t } = useI18n()
  if (props.capsules.length > 0) return <LedgerNotebook {...props} />
  return (
    <SplitWorkspace railPosition="right" collapsed={props.rightRailCollapsed ?? false} rail={null}
      main={
        <section aria-label={t('common.forecastReview')} className="gn-sheet gn-desk-column h-full">
          <PaneState kind="empty" title={t('r31.ledger.emptyTitle')}
            action={<EditorialButton variant="primary" onClick={props.onGoRealtime}>{t('aiDesk.goToLiveHotspots')}</EditorialButton>}>
            {t('r31.ledger.emptyHint')}
          </PaneState>
        </section>
      }
    />
  )
}

function LedgerNotebook({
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
  const [forms, setForm] = useOpenForms<VerifyDraft>('ledger-verification')
  const [correctedDueAt, setCorrectedDueAt] = useState('')
  const resetSelectionEditor = () => setCorrectedDueAt('')
  const {
    queueFilter, setQueueFilter, verifiedSubFilter, setVerifiedSubFilter, bucketCounts, filtered,
    selected, selectedOrdinal, selectedBucket, selectCapsule, now,
  } = useLedgerQueue({ capsules, initialQueueFilter, queueFilterToken, resetSelectionEditor })

  const accuracyStats = useMemo(() => computeAccuracyStats(capsules), [capsules])
  const modelStats = useMemo(() => computeModelAccuracyStats(capsules), [capsules])

  const pendingTotal = bucketCounts.dueCombined + bucketCounts.upcoming + bucketCounts.snoozed
  const verifiedTotal = bucketCounts.verified

  const form = selected ? forms[selected.id] : undefined
  const openVerifyForm = (capsule: PredictionCapsule) => setForm(capsule.id, { ...savedVerification(capsule), errors: {} })
  const cancelVerifyForm = async () => {
    if (!selected || !form) return
    if (verificationChanged(form, selected) && !await confirmDiscard(t('aiDesk.enterVerificationConclusion'))) return
    setForm(selected.id, undefined)
  }
  const deleteCapsule = async (capsule: PredictionCapsule) => {
    if (!await requestConfirm({
      title: t('r31.confirm.deleteForecastTitle', { title: capsule.claim }),
      body: t('r31.confirm.deleteForecastBody'),
      confirmLabel: t('settings.delete'),
      danger: true,
    })) return
    setForm(capsule.id, undefined)
    onDelete(capsule.id)
  }

  const submitVerifyForm = () => {
    if (!selected || !form) return
    const note = form.note.trim()
    // URLs may legitimately contain commas (query params) — split on newlines
    // only, then dedupe. Splitting on commas corrupted valid evidence links.
    const rawLines = Array.from(
      new Set(
        form.urls
          .split(/[\r\n]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    )
    const invalidUrl = rawLines.find((u) => !isValidHttpUrl(u))
    const errors: VerifyDraft['errors'] = {
      ...(note ? {} : { note: t('aiDesk.pleaseFillInTheReview') }),
      ...(invalidUrl ? { urls: t('aiDesk.invalidReferenceEvidenceLinkFormat', { invalidUrl }) } : {}),
    }
    if (errors.note || errors.urls) return setForm(selected.id, { ...form, errors })
    const missedVariables = form.missed
      .split(/[\r\n,，、]+/)
      .map((s) => s.trim())
      .filter(Boolean)

    onVerify(selected.id, {
      status: form.status,
      verificationNote: note,
      evidenceUrls: rawLines,
      missedVariables,
    })
    setForm(selected.id, undefined)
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
      <div className="gn-caption flex items-center gap-2 px-4 py-1 text-[var(--ink-muted)]">
        <span aria-hidden>{t('r29.ledger.domain')}</span>
        <SelectField size="sm" labelHidden label={t('r29.ledger.domain')} value={ledgerDomain} onChange={setLedgerDomain}
          options={(Object.keys(DOMAIN_LABELS) as DomainFilter[]).map((key) => ({ value: key, label: DOMAIN_LABELS[key] }))} />
      </div>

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
            form={form}
            onFormChange={(next) => selected && setForm(selected.id, next)}
            onCancelVerify={() => void cancelVerifyForm()}
            onSubmitVerify={submitVerifyForm}
            onDelete={(capsule) => void deleteCapsule(capsule)}
            exportSingleCapsule={exportSingleCapsule}
            openVerifyForm={openVerifyForm}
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
            icon={<BellOff size={14} />}
            onClick={onMuteReminders7d}
          >{t('settings.snoozeRemindersFor7Days')}</EditorialButton>
        </div>
      </div>
    </div>
  )
}
