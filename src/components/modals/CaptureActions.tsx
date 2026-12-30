import { ArrowUpRight, BookOpen, ChevronDown, Layers3 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { cn } from '@/lib/utils'
import { getProvenanceBridge } from '@/platform/provenance-bridge'
import type { useCapturePanel } from './useCapturePanel'

type Model = ReturnType<typeof useCapturePanel>

/** Shortcuts for a pasted link, on one quiet line. */
function CaptureUrlRoutes({ model }: { model: Model }) {
  const { t, value, isHttpUrl, setSubmitNotice, setWebWatchOpen } = model
  if (!isHttpUrl) return null
  const discover = () => {
    const provenance = getProvenanceBridge()
    if (!provenance) {
      setSubmitNotice(t('r20.capture.feedNone'))
      return
    }
    void provenance
      .discoverFeeds(value.trim())
      .then((result) => {
        const count = Array.isArray(result?.candidates) ? result.candidates.length : 0
        setSubmitNotice(count > 0 ? t('r20.capture.feedFound', { count }) : t('r20.capture.feedNone'))
      })
      .catch(() => setSubmitNotice(t('r20.capture.feedNone')))
  }
  return (
    <div className="mt-3 flex shrink-0 flex-wrap items-center gap-1">
      <span className="gn-meta mr-1 text-[var(--ink-muted)]">{t('r20.capture.smartRoute')}</span>
      <EditorialButton variant="ghost" onClick={() => void model.submitWithAction('save')}>{t('r20.capture.openReader')}</EditorialButton>
      <EditorialButton variant="ghost" onClick={() => void model.handleAddToDossier()}>{t('r20.capture.addDossier')}</EditorialButton>
      <EditorialButton variant="ghost" onClick={discover}>{t('r20.capture.discoverFeed')}</EditorialButton>
      <EditorialButton variant="ghost" onClick={() => setWebWatchOpen(true)}>{t('r20.capture.newWebWatch')}</EditorialButton>
    </div>
  )
}

/** Footer of the capture card: leave and optional AI on the left, the three ways to keep it on the right. */
export function CaptureActions({ model }: { model: Model }) {
  const { t, compactCapture, value, aiOpen, setAiOpen, submitting, closePanel, submitWithAction, handleAddToDossier } = model
  const size = compactCapture ? 'sm' : 'md'
  const blocked = submitting || !value.trim()
  return (
    <>
      <CaptureUrlRoutes model={model} />
      <div className={cn('flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--rule)]', compactCapture ? 'mt-3 pt-3' : 'mt-5 pt-4')}>
        <div className="-ml-2.5 flex items-center">
          <EditorialButton variant="ghost" size={size} className="px-2.5" onClick={closePanel}>{t('common.cancel')}</EditorialButton>
          <EditorialButton variant="ghost" size={size} className="gn-meta px-1.5" aria-expanded={aiOpen}
            icon={<ChevronDown size={14} className={cn('transition-transform', aiOpen && 'rotate-180')} />} iconPosition="end"
            onClick={() => setAiOpen((prev) => !prev)}>{t('r23.capture.aiOptional')}</EditorialButton>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <EditorialButton variant="primary" size={size} disabled={blocked} icon={<BookOpen size={14} />}
            onClick={() => void submitWithAction('save')} data-capture-action="read-now">{t('r23.capture.readNow')}</EditorialButton>
          <EditorialButton size={size} disabled={blocked} className="px-3"
            onClick={() => void submitWithAction('save', { readLater: true })} data-capture-action="read-later">{t('r23.capture.saveToReadLater')}</EditorialButton>
          <EditorialButton size={size} disabled={blocked} className="px-3"
            onClick={() => void handleAddToDossier()} data-capture-action="add-dossier">{t('r20.capture.addDossier')}</EditorialButton>
        </div>
      </div>
      {aiOpen && (
        <div className="mt-2 flex shrink-0 flex-wrap items-center gap-2">
          <p className="gn-meta w-full text-[var(--ink-muted)]">{t('r23.capture.aiOptionalHint')}</p>
          <EditorialButton size={size} disabled={blocked} icon={<Layers3 size={14} />}
            onClick={() => void submitWithAction('swarm')}>{t('modals.directlyDeduceTrends')}</EditorialButton>
          <EditorialButton size={size} disabled={blocked} icon={<ArrowUpRight size={14} />}
            onClick={() => void submitWithAction('debate')}>{t('modals.beginToStudyAndJudge')}</EditorialButton>
        </div>
      )}
    </>
  )
}
