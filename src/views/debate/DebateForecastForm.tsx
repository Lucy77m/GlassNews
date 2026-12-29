import { EditorialButton } from '@/components/common/EditorialButton'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { DuePresetPicker } from '@/components/common/DuePresetPicker'
import { resolveDueAt, isDuePresetValid } from '@/lib/due-preset'
import { GlassSlideToConfirm } from '@/components/liquid-glass'
import type { DebateSession, PredictionCapsule } from '@/contracts/glassnews'
import type { ReviewDuePresetId } from '@/lib/review-queue'
import { useI18n } from '@/i18n/useI18n'
import type { DebateViewProps } from './debate-types'

export function DebateForecastForm({
  safeCapsuleIdx,
  suggestedTotal,
  selectCapsuleIndex,
  debate,
  activeSuggested,
  duePreset,
  customDueAt,
  setDuePreset,
  setCustomDueAt,
  onSaveCapsule,
  cluster,
  isDemoDebate,
}: {
  safeCapsuleIdx: number
  suggestedTotal: number
  selectCapsuleIndex: (nextIdx: number) => void
  debate: DebateSession
  activeSuggested: { claim: string; dueAt: string; checkCriteria: string; }
  duePreset: ReviewDuePresetId
  customDueAt: string
  setDuePreset: React.Dispatch<React.SetStateAction<ReviewDuePresetId>>
  setCustomDueAt: React.Dispatch<React.SetStateAction<string>>
  onSaveCapsule: (capsule: Omit<PredictionCapsule, "id" | "status" | "createdAt">) => void
  cluster: DebateViewProps['cluster']
  isDemoDebate: boolean
}) {
  const { t } = useI18n()
  return (
    <div>
      <div className="gn-meta flex items-center justify-between gap-2 text-[var(--ink-muted)]">
        <span className="font-semibold text-[var(--ink)]">{t('aiDesk.forecastToBeRecorded')}{safeCapsuleIdx + 1}/{suggestedTotal})
        </span>
        <div className="flex items-center gap-1">
          {suggestedTotal > 1 && (
            <>
              <EditorialButton
                type="button"
                aria-label={t('aiDesk.previousPrediction')}
                onClick={() => selectCapsuleIndex(safeCapsuleIdx - 1)}
                variant="plain" className="grid size-6 place-items-center rounded-[6px] border border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] hover:border-[var(--rule-strong)] hover:text-[var(--ink)] active:scale-95"
              >
                <ChevronLeft size={14} />
              </EditorialButton>
              <EditorialButton
                type="button"
                aria-label={t('aiDesk.nextPrediction')}
                onClick={() => selectCapsuleIndex(safeCapsuleIdx + 1)}
                variant="plain" className="grid size-6 place-items-center rounded-[6px] border border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] hover:border-[var(--rule-strong)] hover:text-[var(--ink)] active:scale-95"
              >
                <ChevronRight size={14} />
              </EditorialButton>
            </>
          )}
          <span className="ml-1 tabular-nums text-[var(--ink-subtle)]">
            {debate.modelUsed}
          </span>
        </div>
      </div>

      <div className="mt-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2">
        <p className="gn-caption line-clamp-2 font-medium leading-[1.45] text-[var(--ink)]">
          {activeSuggested.claim}
        </p>
        <p className="gn-meta mt-0.5 line-clamp-1 text-[var(--ink-subtle)]">{t('aiDesk.verificationStandards')}{activeSuggested.checkCriteria}
        </p>
      </div>

      <DuePresetPicker
        compact
        preset={duePreset}
        customValue={customDueAt}
        onPresetChange={setDuePreset}
        onCustomValueChange={setCustomDueAt}
      />

      <div className="mt-2.5">
        <GlassSlideToConfirm
          cursorLight={false}
          hint={false}
          disabled={!isDuePresetValid(duePreset, customDueAt)}
          size="md"
          fillClassName="bg-[var(--accent)] text-[var(--surface)]"
          pendingLabel={t('aiDesk.recording')}
          successLabel={t('common.alreadyIncludedInTheForecast')}
          resetAfter={1600}
          onConfirm={() => {
            if (!isDuePresetValid(duePreset, customDueAt)) throw new Error(t('common.pleaseSelectAValidExpiry'))
            onSaveCapsule({
              clusterId: cluster.id,
              clusterHeadline: cluster.headline,
              originMode: 'debate',
              claim: activeSuggested.claim,
              checkCriteria: activeSuggested.checkCriteria,
              confidenceLabel: isDemoDebate
                ? t('aiDesk.demoSuggestionsConfidenceNotEvaluated')
                : t('aiDesk.modelResearchAndJudgmentSuggestions'),
              modelUsed: debate.modelUsed,
              dueAt: resolveDueAt(duePreset, customDueAt),
            })
          }}
        >{t('aiDesk.swipeToConfirmRecordIn')}</GlassSlideToConfirm>
      </div>
    </div>
  )
}
