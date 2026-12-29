import { ArrowUpRight, BookOpen, BookmarkPlus, ChevronDown, FolderPlus, Layers3, PenLine, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { GlassCard } from '@/components/liquid-glass'
import { GlassNewsMark } from '@/components/shell/GlassNewsMark'
import type { TopicCluster } from '@/contracts/glassnews'
import type { TranslationTargetLang } from '@/contracts/translation'
import { cn } from '@/lib/utils'
import { getProvenanceBridge } from '@/platform/provenance-bridge'
import { WebWatchPickerModal } from '@/components/settings/sections/sources/WebWatchPickerModal'
import { deskOptics } from '@/styles/desk-papers'
import type { PaperThemeId } from '@/styles/palette'
import { useI18n } from '@/i18n/useI18n'
import { type CaptureSubmitHandler, type CapturePanelProps } from './capture-types'

import { useCapturePanel } from './useCapturePanel'
import { CaptureTarget } from './CaptureTarget'
import { CaptureFields } from './CaptureFields'


function CapturePanel(props: CapturePanelProps) {
  const model = useCapturePanel(props)
  const {
    isStandalone,
    paperTheme,
    exiting,
    t,
    cardRef,
    compactCapture,
    value,
    clipboardError,
    webWatchOpen,
    setWebWatchOpen,
    isHttpUrl,
    aiOpen,
    setAiOpen,
    submitting,
    submitError,
    submitNotice,
    setSubmitNotice,
    closePanel,
    submitWithAction,
    handleAddToDossier,
    importLocalFile,
  } = model
  const clipboardAlert = clipboardError && <p role="alert" className="gn-caption rounded-[var(--r-sm)] bg-[var(--surface)] p-3 text-[var(--vermilion)]">{clipboardError}</p>
  const renderUrlActions = () => (
    isHttpUrl && (
      <div className="mt-3 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2">
        <p className="gn-meta mb-1.5 font-medium text-[var(--ink-muted)]">{t('r20.capture.smartRoute')}</p>
        <div className="flex flex-wrap gap-2">
          <EditorialButton
            type="button"
            variant="plain" className="gn-meta border border-[var(--rule)] px-2 py-1 text-[var(--ink)]"
            onClick={() => void submitWithAction('save')}
          >{t('r20.capture.openReader')}</EditorialButton>
          <EditorialButton
            type="button"
            variant="plain" className="gn-meta border border-[var(--rule)] px-2 py-1 text-[var(--ink)]"
            onClick={() => void handleAddToDossier()}
          >{t('r20.capture.addDossier')}</EditorialButton>
          <EditorialButton
            type="button"
            variant="plain" className="gn-meta border border-[var(--rule)] px-2 py-1 text-[var(--ink)]"
            onClick={() => {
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
            }}
          >{t('r20.capture.discoverFeed')}</EditorialButton>
          <EditorialButton
            type="button"
            variant="plain" className="gn-meta border border-[var(--rule)] px-2 py-1 text-[var(--ink)]"
            onClick={() => setWebWatchOpen(true)}
          >{t('r20.capture.newWebWatch')}</EditorialButton>
        </div>
      </div>
    )
  )

  const renderCaptureActions = () => (
    <div className={cn('flex shrink-0 flex-wrap items-center gap-2 border-t border-[var(--rule)]', compactCapture ? 'mt-3 pt-3' : 'mt-5 pt-4')}>
      <EditorialButton variant="ghost" size={compactCapture ? 'sm' : 'md'} onClick={closePanel}>{t('common.cancel')}</EditorialButton>
      <EditorialButton
        type="button"
        aria-expanded={aiOpen}
        onClick={() => setAiOpen((prev) => !prev)}
        variant="plain" className="gn-meta inline-flex items-center gap-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
      >
        <PenLine size={14} />
        <span>{t('r23.capture.aiOptional')}</span>
        <ChevronDown size={14} className={cn('transition-transform', aiOpen && 'rotate-180')} />
      </EditorialButton>
      <span className="ml-auto" />
      <EditorialButton
        variant="primary"
        size={compactCapture ? 'sm' : 'md'}
        disabled={submitting || !value.trim()}
        icon={<BookOpen size={14} />}
        onClick={() => void submitWithAction('save')} data-capture-action="read-now"
      >{t('r23.capture.readNow')}</EditorialButton>
      <EditorialButton
        variant="secondary"
        size={compactCapture ? 'sm' : 'md'}
        disabled={submitting || !value.trim()}
        icon={<BookmarkPlus size={14} />}
        onClick={() => void submitWithAction('save', { readLater: true })} data-capture-action="read-later"
      >{t('r23.capture.saveToReadLater')}</EditorialButton>
      <EditorialButton
        variant="secondary"
        size={compactCapture ? 'sm' : 'md'}
        disabled={submitting || !value.trim()}
        icon={<FolderPlus size={14} />}
        onClick={() => void handleAddToDossier()} data-capture-action="add-dossier"
      >{t('r20.capture.addDossier')}</EditorialButton>
    </div>
  )

  const renderCaptureHeading = () => (
    <div
      className={
        isStandalone
          ? 'app-drag-region flex shrink-0 items-start justify-between gap-4'
          : 'flex items-start justify-between gap-4'
      }
    >
      <div>
        <div className="gn-meta flex items-center gap-2 font-medium text-[var(--ink-muted)]">
          <GlassNewsMark size={14} />
          <span>{t('modals.importMaterial')}</span>
        </div>
        <h2 className={cn('font-editorial mt-2 font-semibold text-[var(--ink)]', compactCapture ? 'gn-section-title' : 'gn-section-title')}>
          {compactCapture ? t('modals.pasteLinkOrExcerptAnd') : t('modals.pasteTheArticleLinkOr')}
        </h2>
      </div>

      <button
        type="button"
        aria-label={t('modals.closeImportedMaterial')}
        onClick={closePanel}
        className="app-no-drag gn-icon-btn size-8"
      >
        <X size={16} />
      </button>
    </div>
  )

  const renderAiActions = () => (
    aiOpen && (
      <div className="mt-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2">
        <p className="gn-meta text-[var(--ink-muted)]">{t('r23.capture.aiOptionalHint')}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <EditorialButton
            variant="ghost"
            size={compactCapture ? 'sm' : 'md'}
            disabled={submitting || !value.trim()}
            icon={<Layers3 size={14} />}
            onClick={() => void submitWithAction('swarm')}
          >{t('modals.directlyDeduceTrends')}</EditorialButton>
          <EditorialButton
            variant="ghost"
            size={compactCapture ? 'sm' : 'md'}
            disabled={submitting || !value.trim()}
            icon={<ArrowUpRight size={14} />}
            onClick={() => void submitWithAction('debate')}
          >{t('modals.beginToStudyAndJudge')}</EditorialButton>
        </div>
      </div>
    )
  )

  return (
    <div
      ref={cardRef}
      className={compactCapture ? 'w-full' : undefined}
      onDragOver={(event) => {
        event.preventDefault()
      }}
      onDrop={(event) => {
        event.preventDefault()
        const dropped = event.dataTransfer?.files?.[0]
        if (dropped) void importLocalFile(dropped)
      }}
    >
      {!compactCapture && clipboardAlert}
      <GlassCard
        tint={0.72}
        blur={10}
        optics={deskOptics(paperTheme)}
        className={cn(
          'gn-modal-frame',
          exiting ? 'animate-modal-out' : 'animate-modal-in',
          compactCapture
            ? 'flex max-h-[calc(100dvh-36px)] w-full flex-col rounded-[var(--r-xl)] p-4 text-[var(--ink)]'
            : isStandalone
              ? 'w-full rounded-[var(--r-xl)] p-5 text-[var(--ink)]'
              : 'flex max-h-[calc(100vh-84px)] w-[min(660px,92vw)] flex-col rounded-[var(--r-xl)] p-7 text-[var(--ink)]',
        )}
      >
        {renderCaptureHeading()}

        <div
          className={
            compactCapture
              ? 'mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1'
              : isStandalone
                ? 'mt-4 space-y-3'
                : 'mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5'
          }
        >
          {compactCapture && clipboardAlert}
          <CaptureTarget model={model} />

        <CaptureFields model={model} />
        </div>

        {submitError && (
          <p role="alert" className={cn('gn-caption mt-3 rounded-[var(--r-sm)] border border-[var(--vermilion)] bg-[var(--surface)] px-3 py-2 text-[var(--vermilion)]', compactCapture && 'max-h-14 shrink-0 overflow-y-auto')}>
            {submitError}{t('modals.theInputHasBeenReserved')}</p>
        )}

        {submitNotice && (
          <p role="status" className={cn('gn-caption mt-3 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2 text-[var(--ink-muted)]', compactCapture && 'max-h-14 shrink-0 overflow-y-auto')}>
            {submitNotice}
          </p>
        )}

        {renderUrlActions()}

        {renderCaptureActions()}

        {renderAiActions()}
        <WebWatchPickerModal open={webWatchOpen} initialUrl={value.trim()} onClose={() => setWebWatchOpen(false)} />
      </GlassCard>
    </div>
  )
}

export function QuickCaptureModal({
  captureShortcutLabel,
  paperTheme,
  targetLang,
  translationEngineReady,
  clusters,
  defaultClusterId,
  exiting = false,
  onClose,
  onSubmit,
}: {
  captureShortcutLabel?: string
  paperTheme?: PaperThemeId
  targetLang?: TranslationTargetLang
  translationEngineReady?: boolean
  clusters: TopicCluster[]
  defaultClusterId: string
  exiting?: boolean
  onClose: () => void
  onSubmit: CaptureSubmitHandler
}) {
  const { t } = useI18n()

  return (
    <dialog open
      className={cn(
        'fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-[var(--scrim)] px-6 pt-[56px] pb-6 backdrop-blur-[4px]',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}
      aria-modal="true"
      aria-label={t('modals.importMaterial')}
    >
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={onClose} className="absolute inset-0 cursor-default" />
      <div className="relative">
        <CapturePanel
          captureShortcutLabel={captureShortcutLabel}
          paperTheme={paperTheme}
          targetLang={targetLang}
          translationEngineReady={translationEngineReady}
          clusters={clusters}
          defaultClusterId={defaultClusterId}
          exiting={exiting}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      </div>
    </dialog>
  )
}

export function CaptureWindowView({
  captureShortcutLabel,
  paperTheme,
  targetLang,
  translationEngineReady,
  clusters,
  defaultClusterId,
  onClose,
  onSubmit,
}: {
  captureShortcutLabel?: string
  paperTheme?: PaperThemeId
  targetLang?: TranslationTargetLang
  translationEngineReady?: boolean
  clusters: TopicCluster[]
  defaultClusterId: string
  onClose: () => void
  onSubmit: CaptureSubmitHandler
}) {
  return (
    <div className="capture-shell">
      <CapturePanel
        isStandalone
        captureShortcutLabel={captureShortcutLabel}
        paperTheme={paperTheme}
        targetLang={targetLang}
        translationEngineReady={translationEngineReady}
        clusters={clusters}
        defaultClusterId={defaultClusterId}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    </div>
  )
}

export type { CaptureSubmitPayload } from './capture-types'
export type { CaptureSubmitOutcome } from './capture-types'
export type { CaptureSubmitHandler } from './capture-types'
