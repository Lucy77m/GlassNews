import { Clipboard, FileText, Languages, Link2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { formatDetectedLanguageLabel } from '@/lib/translation-lang'

import type { useCapturePanel } from './useCapturePanel'
import { CaptureClipPreview } from './CaptureClipPreview'
import { LocalDocsBatchPanel } from '@/views/watchlist/LocalDocsBatchPanel'

export function CaptureFields({ model }: { model: ReturnType<typeof useCapturePanel> }) {
  const {
    isStandalone,
    captureShortcutLabel,
    translationEngineReady,
    t,
    fileInputRef,
    value,
    setValue,
    translateImmediately,
    setTranslateImmediately,
    dossiers,
    setDossierId,
    newDossierTitle,
    setNewDossierTitle,
    hasDossierBridge,
    localDocNotice,
    detectedForeignLang,
    selectedDossierId,
    handlePasteClipboard,
    importLocalFiles,
    batchEntries,
    batchRunning,
    batchTruncated,
    cancelBatch,
    dismissBatch,
    handleBatchOpenDoc,
  } = model
  return (
    <>
      <CaptureClipPreview model={model} />
      <textarea
        data-autofocus
        aria-label={t('modals.typeOrPasteLinksAnd')}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={t('modals.pasteWebLinksOrText')}
        className={
          isStandalone
            ? 'gn-input gn-body mt-3 min-h-[96px] w-full resize-y rounded-[var(--r-md)] p-3.5'
            : 'gn-input gn-body mt-3 min-h-[140px] w-full resize-y rounded-[var(--r-md)] p-4'
        }
      />

      <div className="gn-caption mt-3 flex flex-wrap items-center gap-2.5">
        <EditorialButton
          variant="secondary"
          size="sm"
          icon={<Link2 size={14} />}
          onClick={() => setValue('https://demo.invalid/demo-source')}
        >{t('modals.fillInTheDemoPlaceholder')}</EditorialButton>

        <EditorialButton
          variant="secondary"
          size="sm"
          icon={<Clipboard size={14} />}
          onClick={() => void handlePasteClipboard()}
        >{t('modals.readClipboard')}</EditorialButton>

        <span className="gn-meta ml-auto flex items-center gap-1.5 text-[var(--ink-muted)]">
          <span>{t('section.shortcuts')}</span>
          <kbd className="gn-kbd">{captureShortcutLabel}</kbd>
        </span>
      </div>

      <div className="gn-caption mt-3 flex flex-wrap items-center gap-2.5">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".md,.markdown,.html,.htm,.txt,.pdf,.eml,application/pdf,message/rfc822,text/markdown,text/html,text/plain"
          aria-label={t('r23.capture.importLocalDoc')}
          data-capture-file-input=""
          className="hidden"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? [])
            event.target.value = ''
            if (files.length > 0) void importLocalFiles(files)
          }}
        />
        <EditorialButton
          variant="secondary"
          size="sm"
          icon={<FileText size={14} />}
          onClick={() => fileInputRef.current?.click()}
        >{t('r23.capture.importLocalDoc')}</EditorialButton>
        <span className="gn-meta text-[var(--ink-muted)]">{t('r23.capture.importLocalDocHint')}</span>
      </div>

      {batchEntries.length > 0 && (
        <LocalDocsBatchPanel
          entries={batchEntries}
          running={batchRunning}
          truncated={batchTruncated}
          compact
          onCancel={cancelBatch}
          onDismiss={dismissBatch}
          onOpenDoc={handleBatchOpenDoc}
        />
      )}

      {localDocNotice && (
        <p role="status" className="gn-caption mt-3 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2 text-[var(--ink-muted)]">
          {localDocNotice}
        </p>
      )}

      {hasDossierBridge && (
        <div className="mt-3 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)]/85 p-3">
          <p className="gn-meta mb-2 font-medium text-[var(--ink-muted)]">{t('r23.capture.dossierSection')}</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select
              aria-label={t('r23.capture.dossierPick')}
              value={selectedDossierId}
              onChange={(event) => setDossierId(event.target.value)}
              className="gn-input gn-caption h-9 w-full cursor-pointer"
            >
              {dossiers.length === 0 && <option value="">{t('r23.capture.dossierPick')}</option>}
              {dossiers.map((item) => (
                <option key={item.id} value={item.id}>{item.title}</option>
              ))}
            </select>
            <input
              type="text"
              aria-label={t('r23.capture.dossierNew')}
              value={newDossierTitle}
              onChange={(event) => setNewDossierTitle(event.target.value)}
              placeholder={t('r23.capture.dossierNewPlaceholder')}
              className="gn-input gn-caption h-9 w-full"
            />
          </div>
        </div>
      )}

      {detectedForeignLang && (
        <div className="gn-caption mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-2 text-[var(--ink)]">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--accent)]">
            <Languages size={14} />
            <span>{t('modals.recognizedAs')}{formatDetectedLanguageLabel(detectedForeignLang)}{t('modals.material')}</span>
          </span>
          <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--ink)]">
            <input
              type="checkbox"
              checked={translateImmediately}
              onChange={(e) => setTranslateImmediately(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t('modals.translateImmediatelyAfterSaving')}{!translationEngineReady && (
                <span className="gn-meta ml-1 text-[var(--ink-muted)]">{t('modals.keyOrOllamaNeedsTo')}</span>
              )}
            </span>
          </label>
        </div>
      )}
    </>
  )
}
