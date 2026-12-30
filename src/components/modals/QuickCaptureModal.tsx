import { X } from 'lucide-react'
import { GlassCard } from '@/components/liquid-glass'
import { GlassNewsMark } from '@/components/shell/GlassNewsMark'
import type { TopicCluster } from '@/contracts/glassnews'
import type { TranslationTargetLang } from '@/contracts/translation'
import { cn } from '@/lib/utils'
import { LazyWebWatchPicker } from '@/components/settings/sections/sources/LazyWebWatchPicker'
import { deskOptics } from '@/styles/desk-papers'
import type { PaperThemeId } from '@/styles/palette'
import { useI18n } from '@/i18n/useI18n'
import { type CaptureSubmitHandler, type CapturePanelProps } from './capture-types'

import { useCapturePanel } from './useCapturePanel'
import { CaptureTarget } from './CaptureTarget'
import { CaptureActions } from './CaptureActions'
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
    submitError,
    submitNotice,
    closePanel,
    importLocalFile,
  } = model
  const clipboardAlert = clipboardError && <p role="alert" className="gn-caption rounded-[var(--r-sm)] bg-[var(--surface)] p-3 text-[var(--vermilion)]">{clipboardError}</p>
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

        <CaptureActions model={model} />
        <LazyWebWatchPicker open={webWatchOpen} initialUrl={value.trim()} onClose={() => setWebWatchOpen(false)} />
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
