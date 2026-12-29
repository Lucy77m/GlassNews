import { ShieldCheck, ListTree, Square } from 'lucide-react'
import type { DossierAiFactCheckPayload, DossierAiOutlinePayload } from '@/contracts/dossier'
import { useI18n } from '@/i18n/useI18n'
import { EditorialButton } from '@/components/common/EditorialButton'
import { DossierFailureNotice, DossierProgress } from './DossierFeedback'
import type { useDossierReviewAi } from './use-dossier-review-ai'

interface ReviewProps {
  review: ReturnType<typeof useDossierReviewAi>
  canCheck: boolean
  hasMaterial: boolean
}

function ReviewControls({ review, canCheck, hasMaterial }: ReviewProps) {
  const { t } = useI18n()
  if (review.busy) {
    return <EditorialButton disabled={review.stop.busy} icon={<Square size={14} />} onClick={review.abort}>{t('dossier.abortAi')}</EditorialButton>
  }
  return (
    <>
      <EditorialButton disabled={!hasMaterial || review.stop.busy} icon={<ListTree size={14} />} onClick={review.runOutline}>{t('dossier.runAiOutline')}</EditorialButton>
      <EditorialButton disabled={!canCheck || review.stop.busy} icon={<ShieldCheck size={14} />} onClick={review.runFactCheck}>{t('dossier.runAiFactCheck')}</EditorialButton>
    </>
  )
}

function ReviewOutline({ data, busy, onApply }: { data: DossierAiOutlinePayload; busy: boolean; onApply: (text: string) => void }) {
  const { t } = useI18n()
  return (
    <div className="mt-3 min-w-0 space-y-2 border-t border-[var(--rule)] pt-2.5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 gn-meta font-medium text-[var(--ink-muted)] [overflow-wrap:anywhere]">{data.aiNotice}</span>
        <EditorialButton disabled={busy} onClick={() => onApply(data.markdown)}>{t('dossier.applyAiOutline')}</EditorialButton>
      </div>
      <pre className="max-h-56 max-w-full overflow-auto whitespace-pre-wrap rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] p-2.5 font-mono gn-meta text-[var(--ink)] [overflow-wrap:anywhere]">
        {data.markdown}
      </pre>
    </div>
  )
}

function ReviewClaims({ data }: { data: DossierAiFactCheckPayload }) {
  return (
    <div className="mt-3 min-w-0 space-y-2 border-t border-[var(--rule)] pt-2.5 [overflow-wrap:anywhere]">
      <div className="gn-meta font-medium text-[var(--ink-muted)]">{data.aiNotice} · {data.summary}</div>
      <div className="space-y-1.5">
        {data.claims.map((claim) => (
          <div key={claim.claim + '-' + claim.verdict + '-' + claim.reason} className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] p-2 gn-meta">
            <div className="font-medium text-[var(--ink)]">
              <span className="mr-1.5 font-mono gn-meta uppercase text-[var(--accent)]">[{claim.verdict}]</span>{claim.claim}
            </div>
            <div className="mt-0.5 gn-meta text-[var(--ink-muted)]">{claim.reason}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function DossierAiReview({ review, canCheck, hasMaterial, onApply }: ReviewProps & { onApply: (text: string) => void }) {
  const { t } = useI18n()
  return (
    <div className="min-w-0 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3.5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-[1_1_14rem]">
          <div className="gn-meta font-medium text-[var(--ink)]">{t('dossier.aiAssistTitle')}</div>
          <p className="mt-0.5 gn-meta text-[var(--ink-muted)] [overflow-wrap:anywhere]">{t('dossier.aiAssistNotice')}</p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <ReviewControls review={review} canCheck={canCheck} hasMaterial={hasMaterial} />
        </div>
      </div>
      {review.busy && <DossierProgress>{t('dossier.aiRunning')}</DossierProgress>}
      {review.failure && <div className="mt-2"><DossierFailureNotice failure={review.failure} /></div>}
      {review.busy && review.stop.failure && <div className="mt-2"><DossierFailureNotice failure={review.stop.failure} /></div>}
      {review.outline && <ReviewOutline data={review.outline} busy={review.busy} onApply={onApply} />}
      {review.factCheck && <ReviewClaims data={review.factCheck} />}
    </div>
  )
}
