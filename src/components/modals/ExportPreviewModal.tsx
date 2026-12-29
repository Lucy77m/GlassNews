import type { ToastFn } from '@/lib/toast-store'
import { saveGeneratedFile } from '@/platform/save-generated-file'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { Copy, Download, FileText, FolderOutput, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { GlassButton, GlassCard } from '@/components/liquid-glass'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import type { DebateSession, TopicCluster } from '@/contracts/glassnews'
import type { SwarmExportDigest } from '@/contracts/swarm'
import { getDomainTheme } from '@/lib/cluster-metrics'
import { buildReviewMarkdown } from '@/lib/export-markdown'
import { renderBroadsheetPosterDataUrl } from '@/lib/export-poster'
import { resolveTranslationEntry, useTranslationState } from '@/lib/translation-store'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import { getPlatformAdapter } from '@/platform'
import { formatExportFilename } from '@/settings/defaults'
import type { PaperThemeId, DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { deskOptics } from '@/styles/desk-papers'
import { useI18n } from '@/i18n/useI18n'

type ExportPreviewModalProps = {
  cluster: TopicCluster
  debate: DebateSession | undefined
  settings?: SettingsV1
  exportSettings?: SettingsV1['export']
  paperTheme?: PaperThemeId
  exiting?: boolean
  /** R10：该议题最新趋势推演摘要，可勾选附带导出。 */
  swarmDigest?: SwarmExportDigest | null
  onClose: () => void
  onToast: ToastFn
}

type ExportTab = 'poster' | 'markdown'

export function ExportPreviewModal({
  cluster,
  debate,
  settings,
  exportSettings,
  paperTheme = 'studio-white',
  exiting = false,
  swarmDigest = null,
  onClose,
  onToast,
}: ExportPreviewModalProps) {
  const { t } = useI18n()
  const cardRef = useRef<HTMLDivElement>(null)
  const bodyScrollRef = useRef<HTMLDivElement | null>(null)
  useDialogFocus(cardRef, onClose, !exiting)
  const translationState = useTranslationState()

  const defaultFormat = exportSettings?.defaultFormat ?? 'poster'
  const posterScale = exportSettings?.posterScale ?? 2
  const includeSourceFooter = exportSettings?.includeSourceFooter ?? true
  const filenameTemplate = exportSettings?.filenameTemplate ?? '{id}-glassnews-{date}'
  const domainId = getDomainTheme(cluster).id

  const [tab, setTab] = useState<ExportTab>(defaultFormat)
  const [includeTranslations, setIncludeTranslations] = useState(
    settings?.translation.includeInMarkdownExport ?? true,
  )
  const [includeSwarm, setIncludeSwarm] = useState(Boolean(swarmDigest))
  const [posterDataUrl, setPosterDataUrl] = useState<string | null>(null)
  const [renderingPoster, setRenderingPoster] = useState(true)
  const [posterError, setPosterError] = useState('')
  const [retry, setRetry] = useState(0)
  const [exportingVault, setExportingVault] = useState(false)

  const markdown = useMemo(
    () =>
      buildReviewMarkdown(cluster, debate, {
        includeSourceFooter,
        includeTranslations: Boolean(settings && includeTranslations),
        resolveTranslation: settings
          ? (text) => resolveTranslationEntry(text, settings)
          : undefined,
        swarm: swarmDigest,
        includeSwarm,
      }),
    [
      cluster,
      debate,
      includeSourceFooter,
      includeTranslations,
      settings,
      translationState.revision,
      swarmDigest,
      includeSwarm,
    ],
  )

  useEffect(() => {
    let cancelled = false
    setRenderingPoster(true)
    setPosterDataUrl(null)
    setPosterError('')
    const rafId = window.requestAnimationFrame(() => {
      try {
        const nextUrl = renderBroadsheetPosterDataUrl(cluster, debate, {
          scale: posterScale,
          includeSourceFooter,
          paperTheme,
        })
        if (!cancelled) setPosterDataUrl(nextUrl)
      } catch {
        if (!cancelled) setPosterError(t('modals.imageGenerationFailedPleaseTry'))
      } finally {
        if (!cancelled) setRenderingPoster(false)
      }
    })
    return () => {
      cancelled = true
      window.cancelAnimationFrame(rafId)
    }
  }, [cluster, debate, posterScale, includeSourceFooter, paperTheme, retry, t])

  const mdFilename = useMemo(
    () => formatExportFilename(filenameTemplate, { id: cluster.id, domain: domainId, ext: 'md' }),
    [filenameTemplate, cluster.id, domainId],
  )
  const pngFilename = useMemo(
    () => formatExportFilename(filenameTemplate, { id: cluster.id, domain: domainId, ext: 'png' }),
    [filenameTemplate, cluster.id, domainId],
  )

  const copyMarkdown = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(markdown)
      onToast(t('modals.markdownDocumentCopiedToClipboard'), 'success')
    } catch {
      onToast(t('modals.copyFailedPleaseManuallySelect'), 'error')
    }
  }

  const downloadMarkdown = async () => {
    const res = await getPlatformAdapter().vault.saveAsMarkdown({
      title: cluster.headline,
      markdown,
      suggestedFilename: mdFilename,
    })
    if (res.ok) {
      onToast(t('modals.saved', { v0: res.filePath || mdFilename }), 'success')
    } else if (!res.canceled && res.error) {
      onToast(res.error, 'error')
    }
  }

  const writeToVault = async () => {
    if (exportingVault) return
    if (!settings?.vault.directory) {
      onToast(t('modals.pleaseFirstBindTheLocal'), 'warning')
      return
    }
    setExportingVault(true)
    try {
      const res = await getPlatformAdapter().vault.exportMarkdown({
        kind: 'topic',
        glassnewsId: `topic:${cluster.id}`,
        title: cluster.headline,
        markdown,
        suggestedFilename: mdFilename,
      })
      if (res.ok) {
        const verb =
          res.action === 'updated'
            ? t('modals.updated')
            : res.action === 'suffixed'
              ? t('modals.newArticleSavedAs')
              : t('modals.hasBeenWritten')
        onToast(t('modals.localNoteLibrary', { verb, v1: res.relativePath || res.filePath || mdFilename }), 'success')
      } else if (res.error) {
        onToast(res.error, 'error')
      }
    } finally {
      setExportingVault(false)
    }
  }

  const downloadPng = async () => {
    if (!posterDataUrl) return
    const result = await saveGeneratedFile(pngFilename, posterDataUrl)
    if (result === 'canceled') return
    if (result === 'failed') return onToast(t('r21.export.failed'), 'error')
    onToast(t('modals.downloadInitiated', { pngFilename }), 'success')
  }

  return (
    <dialog open
      className={cn(
        'fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-[var(--scrim)] px-6 pt-[56px] pb-6 backdrop-blur-[4px]',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}
      aria-modal="true"
      aria-label={t('modals.exportAnalysisReport')}
    >
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={onClose} className="absolute inset-0 cursor-default" />
      <div ref={cardRef} className="relative">
        <GlassCard
          tint={0.78}
          blur={10}
          optics={deskOptics(paperTheme, true)}
          className={cn(
            'gn-modal-frame',
            'flex max-h-[calc(100vh-84px)] w-[min(860px,94vw)] flex-col rounded-[var(--r-xl)] text-[var(--ink)]',
            exiting ? 'animate-modal-out' : 'animate-modal-in',
          )}
        >
          <div className="flex items-center justify-between border-b border-[var(--rule)] px-6 py-4">
            <div>
              <div className="gn-meta text-[var(--ink-subtle)]">{t('modals.exportLocalAnalysisReport')}</div>
              <h2 className="font-editorial gn-section-title mt-0.5 font-semibold text-[var(--ink)]">
                {cluster.headline}
              </h2>
            </div>

            <EditorialButton
              type="button"
              data-autofocus
              aria-label={t('modals.turnOffExportPreview')}
              onClick={onClose}
              variant="icon" className="size-8"
            >
              <X size={16} />
            </EditorialButton>
          </div>

          <div className="border-b border-[var(--rule)] px-6 py-2.5">
            <SegmentedControl<ExportTab>
              ariaLabel={t('modals.selectExportPreviewFormat')}
              compact
              value={tab}
              onChange={setTab}
              options={[
                { value: 'poster', label: t('modals.featuredImagePngXHd', { posterScale }) },
                { value: 'markdown', label: t('modals.markdownDocumentMd') },
              ]}
            />
          </div>

          <div className="relative flex min-h-0 flex-1 flex-col">
          <div ref={bodyScrollRef} className="min-h-0 flex-1 overflow-y-auto p-6">
            {tab === 'poster' ? (
              renderingPoster ? (
                <div className="gn-ui flex min-h-[260px] items-center justify-center rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/65 text-[var(--ink-muted)]">{t('modals.generatingHdPictures')}</div>
              ) : posterDataUrl ? (
                <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/75 p-3">
                  <img
                    src={posterDataUrl}
                    alt={t('modals.glassnewsTimesHighDefinitionFeature', { posterScale })}
                    className="mx-auto block h-auto w-full max-w-[780px] rounded-[var(--r-sm)] border border-[var(--rule)]"
                  />
                </div>
              ) : (
                <div className="gn-ui py-12 text-center text-[var(--ink-subtle)]">
                  <p role="alert">{posterError || t('modals.theCurrentEnvironmentDoesNot')}</p>
                  <button type="button" className="gn-input mt-3 px-3 py-2" onClick={() => setRetry((value) => value + 1)}>{t('modals.regenerate')}</button>
                </div>
              )
            ) : (
              renderExportOptions({ mdFilename, settings, includeSourceFooter, includeTranslations, setIncludeTranslations, t, swarmDigest, includeSwarm, setIncludeSwarm, copyMarkdown, markdown })
            )}
          </div>
          <ScrollToTopButton scrollRef={bodyScrollRef} resetKey={tab} />
          </div>

          {renderExportActions({ t, exportingVault, writeToVault, downloadMarkdown, downloadPng, renderingPoster, posterDataUrl })}
        </GlassCard>
      </div>
    </dialog>
  )
}

function renderExportActions({
  t,
  exportingVault,
  writeToVault,
  downloadMarkdown,
  downloadPng,
  renderingPoster,
  posterDataUrl,
}: {
  t: ReturnType<typeof useI18n>['t']
  exportingVault: boolean
  writeToVault: () => Promise<void>
  downloadMarkdown: () => Promise<void>
  downloadPng: () => void
  renderingPoster: boolean
  posterDataUrl: string | null
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--rule)] px-6 py-4">
      <span className="gn-meta text-[var(--ink-muted)]">{t('modals.generateAndExportLocallyWithout')}</span>
      <div className="flex flex-wrap items-center gap-2.5">
        <EditorialButton
          variant="secondary"
          size="md"
          icon={<FolderOutput size={14} />}
          disabled={exportingVault}
          onClick={() => void writeToVault()}
        >
          {exportingVault ? t('modals.writing') : t('modals.writeToLocalNoteLibrary')}
        </EditorialButton>

        <EditorialButton
          variant="secondary"
          size="md"
          icon={<FileText size={14} />}
          onClick={() => void downloadMarkdown()}
        >{t('modals.saveDocumentMd')}</EditorialButton>

        <GlassButton
          size="sm"
          material="tinted"
          pull={false}
          icon={<Download size={14} />}
          iconPosition="start"
          onClick={downloadPng}
          disabled={renderingPoster || !posterDataUrl}
          className="bg-[var(--accent)] text-[var(--surface)]"
        >{t('modals.saveImagePng')}</GlassButton>
      </div>
    </div>
  )
}

function renderExportOptions({
  mdFilename,
  settings,
  includeSourceFooter,
  includeTranslations,
  setIncludeTranslations,
  t,
  swarmDigest,
  includeSwarm,
  setIncludeSwarm,
  copyMarkdown,
  markdown,
}: {
  mdFilename: string
  settings: SettingsV1 | undefined
  includeSourceFooter: boolean
  includeTranslations: boolean
  setIncludeTranslations: React.Dispatch<React.SetStateAction<boolean>>
  t: ReturnType<typeof useI18n>['t']
  swarmDigest: SwarmExportDigest | null
  includeSwarm: boolean
  setIncludeSwarm: React.Dispatch<React.SetStateAction<boolean>>
  copyMarkdown: () => Promise<void>
  markdown: string
}) {
  return (
    <div className="overflow-hidden rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/90">
      <div className="gn-caption flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] px-4 py-2.5 text-[var(--ink-muted)]">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <FileText size={14} />
          <span>{mdFilename}</span>
        </span>
        <div className="flex items-center gap-3">
          {settings && includeSourceFooter && (
            <label className="gn-meta inline-flex cursor-pointer items-center gap-1.5 text-[var(--ink-muted)]">
              <input
                type="checkbox"
                checked={includeTranslations}
                onChange={(e) => setIncludeTranslations(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>{t('modals.comesWithSourceTranslation')}</span>
            </label>
          )}
          {swarmDigest && (
            <label className="gn-meta inline-flex cursor-pointer items-center gap-1.5 text-[var(--ink-muted)]">
              <input
                type="checkbox"
                aria-label={t('modals.comesWithASummaryOf')}
                checked={includeSwarm}
                onChange={(e) => setIncludeSwarm(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>{t('modals.comesWithASummaryOf')}</span>
            </label>
          )}
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Copy size={14} />}
            onClick={() => void copyMarkdown()}
            className="text-[var(--accent)]"
          >{t('modals.copyFullText')}</EditorialButton>
        </div>
      </div>
      <pre className="gn-caption max-h-[420px] overflow-auto p-4 font-mono leading-[1.6] text-[var(--ink)] whitespace-pre-wrap">
        {markdown}
      </pre>
    </div>
  )
}
