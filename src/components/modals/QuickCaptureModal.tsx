import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  BookOpen,
  BookmarkPlus,
  ChevronDown,
  Clipboard,
  FileText,
  FolderPlus,
  Languages,
  Layers3,
  Link2,
  Sparkles,
  X,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { GlassCard } from '@/components/liquid-glass'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { GlassNewsMark } from '@/components/shell/GlassNewsMark'
import type { DossierSummary } from '@/contracts/dossier'
import type { TopicCluster, TopicDomainTheme } from '@/contracts/glassnews'
import type { TranslationTargetLang } from '@/contracts/translation'
import { consumeCaptureIntent } from '@/lib/capture-intent'
import {
  detectTextLanguage,
  formatDetectedLanguageLabel,
  needsTranslation,
} from '@/lib/translation-lang'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import type { CapturePayload, CaptureTargetMode } from '@/lib/workspace-actions'
import { DOMAIN_LABELS } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { getProvenanceBridge } from '@/platform/provenance-bridge'
import { getR23Bridge } from '@/platform/r23-bridge'
import { WebWatchPickerModal } from '@/components/settings/sections/sources/WebWatchPickerModal'
import { getLightGlassCardOptics, type PaperThemeId } from '@/styles/palette'
import { useI18n } from '@/i18n/useI18n'

export type CaptureSubmitPayload = CapturePayload

export type CaptureSubmitOutcome = {
  /** 素材已落盘（独立窗通知失败时仍为 true） */
  saved?: boolean
  /** 主窗口是否已收到刷新跳转通知；false 表示已保存但未通知 */
  notified?: boolean
}

export type CaptureSubmitHandler = (
  payload: CaptureSubmitPayload,
) => void | Promise<void | CaptureSubmitOutcome>

const MAX_LOCAL_DOC_BYTES = 5 * 1024 * 1024

type CapturePanelProps = {
  isStandalone?: boolean
  captureShortcutLabel?: string
  paperTheme?: PaperThemeId
  targetLang?: TranslationTargetLang
  translationEngineReady?: boolean
  clusters: TopicCluster[]
  defaultClusterId: string
  exiting?: boolean
  onClose: () => void
  onSubmit: CaptureSubmitHandler
}

function CapturePanel({
  isStandalone = false,
  captureShortcutLabel = 'Ctrl + Shift + G',
  paperTheme = 'studio-white',
  targetLang = 'zh-CN',
  translationEngineReady = false,
  clusters,
  defaultClusterId,
  exiting = false,
  onClose,
  onSubmit,
}: CapturePanelProps) {
  const { t } = useI18n()

  const cardRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const compactCapture = isStandalone && getPlatformAdapter().desktop?.platform === 'linux'
  useDialogFocus(cardRef, onClose, !exiting)

  const [initialIntent] = useState(() => consumeCaptureIntent())
  const [value, setValue] = useState(initialIntent?.input ?? '')
  const [clipboardError, setClipboardError] = useState('')
  const [webWatchOpen, setWebWatchOpen] = useState(false)
  const isHttpUrl = /^https?:\/\//i.test(value.trim())
  const [targetMode, setTargetMode] = useState<CaptureTargetMode>(
    clusters.length > 0 ? 'existing' : 'new',
  )
  const [selectedClusterId, setSelectedClusterId] = useState(
    defaultClusterId || clusters[0]?.id || '',
  )
  const [newHeadline, setNewHeadline] = useState(initialIntent?.title ?? '')
  const [domainTheme, setDomainTheme] = useState<TopicDomainTheme>('ai')
  const [translateImmediately, setTranslateImmediately] = useState(translationEngineReady)
  const [dossiers, setDossiers] = useState<DossierSummary[]>([])
  const [dossierId, setDossierId] = useState('')
  const [newDossierTitle, setNewDossierTitle] = useState('')
  const [hasDossierBridge, setHasDossierBridge] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [localDocNotice, setLocalDocNotice] = useState('')

  const detectedForeignLang = useMemo(() => {
    if (!needsTranslation(value, targetLang)) return null
    return detectTextLanguage(value)
  }, [value, targetLang])

  if (clusters.length === 0 && targetMode === 'existing') {
    setTargetMode('new')
  }
  if (!clusters.some((item) => item.id === selectedClusterId)) {
    const fallbackId = defaultClusterId || clusters[0]?.id || ''
    if (fallbackId !== selectedClusterId) setSelectedClusterId(fallbackId)
  }
  const selectedDossierId = dossierId || dossiers[0]?.id || ''

  useEffect(() => {
    const bridge = getDossierBridge()
    setHasDossierBridge(Boolean(bridge))
    if (!bridge) return
    let active = true
    bridge
      .list()
      .then((list) => {
        if (!active || !Array.isArray(list)) return
        setDossiers(list)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const handlePasteClipboard = async () => {
    setClipboardError('')
    try {
      if (!navigator.clipboard?.readText) throw new Error('clipboard unavailable')
      const clipText = await navigator.clipboard.readText()
      if (clipText && clipText.trim()) {
        setValue(clipText.trim())
        return
      }
      setClipboardError(t('modals.thereIsNoTextIn'))
    } catch {
      setClipboardError(t('modals.unableToReadClipboardPlease'))
    }
  }

  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitNotice, setSubmitNotice] = useState('')

  // 独立快捕窗隐藏后复用同一窗口实例：重新聚焦时清掉上一轮残留的错误与提示
  useEffect(() => {
    if (!isStandalone) return
    const desktop = getPlatformAdapter().desktop
    if (!desktop?.onCaptureFocus) return
    return desktop.onCaptureFocus(() => {
      setClipboardError('')
      setSubmitError('')
      setSubmitNotice('')
      setLocalDocNotice('')
    })
  }, [isStandalone])

  const closePanel = () => {
    setClipboardError('')
    setSubmitError('')
    setSubmitNotice('')
    setLocalDocNotice('')
    onClose()
  }

  const performSubmit = async (
    action: CapturePayload['action'],
    options?: { readLater?: boolean },
  ) => {
    const trimmed = value.trim()
    if (!trimmed) return
    const outcome = await onSubmit({
      action,
      targetMode,
      clusterId: targetMode === 'existing' ? selectedClusterId || clusters[0]?.id : undefined,
      newTopicHeadline: targetMode === 'new' ? newHeadline.trim() || undefined : undefined,
      domainTheme: targetMode === 'new' ? domainTheme : undefined,
      rawInput: trimmed,
      translateImmediately: Boolean(detectedForeignLang && translateImmediately),
      ...(options?.readLater ? { readLater: true } : {}),
    })
    setValue('')
    setNewHeadline('')
    if (outcome && outcome.notified === false) {
      setSubmitNotice(t('modals.theMaterialHasBeenSaved'))
    }
  }

  const submitWithAction = async (
    action: CapturePayload['action'],
    options?: { readLater?: boolean },
  ) => {
    const trimmed = value.trim()
    if (!trimmed || submitting) return
    setSubmitting(true)
    setSubmitError('')
    setSubmitNotice('')
    try {
      await performSubmit(action, options)
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : t('modals.submissionFailedPleaseCheckAnd'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleAddToDossier = async () => {
    const trimmed = value.trim()
    if (!trimmed || submitting) return
    const bridge = getDossierBridge()
    if (!bridge) {
      setSubmitNotice(t('r23.capture.dossierUnavailable'))
      return
    }
    const newTitle = newDossierTitle.trim()
    const targetId = selectedDossierId
    if (!newTitle && !targetId) {
      setSubmitNotice(t('r23.capture.chooseOrNameDossier'))
      return
    }
    setSubmitting(true)
    setSubmitError('')
    setSubmitNotice('')
    try {
      let finalId = targetId
      let finalTitle = dossiers.find((item) => item.id === targetId)?.title ?? ''
      if (newTitle) {
        const created = await bridge.create({
          title: newTitle.slice(0, 80),
          targetPlatform: 'research',
          status: 'inbox',
        })
        finalId = created.id
        finalTitle = created.title
        setDossiers((prev) => [
          {
            ...created,
            itemCount: 0,
            topicCount: 0,
            savedCount: 0,
            highlightCount: 0,
            noteCount: 0,
            draftCount: 0,
          },
          ...prev,
        ])
        setDossierId(created.id)
      }
      const url = /^https?:\/\//i.test(trimmed) ? trimmed : undefined
      const itemTitle = url ? url : trimmed.slice(0, 120)
      await bridge.addItem(finalId, {
        itemKind: url ? 'saved' : 'note',
        entityId: url ?? `capture-${Date.now()}`,
        title: itemTitle,
        ...(url ? { url } : { excerpt: trimmed.slice(0, 500) }),
      })
      setNewDossierTitle('')
      await performSubmit('save')
      setSubmitNotice(t('r23.capture.dossierAddedNamed', { title: finalTitle || itemTitle }))
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : t('modals.submissionFailedPleaseCheckAnd'))
    } finally {
      setSubmitting(false)
    }
  }

  const importLocalFile = async (file: File) => {
    setLocalDocNotice('')
    if (!file) return
    if (file.size > MAX_LOCAL_DOC_BYTES) {
      setLocalDocNotice(t('r23.capture.localDocTooLarge'))
      return
    }
    const bridge = getR23Bridge()
    if (!bridge?.localDocs) {
      setLocalDocNotice(t('r23.capture.localDocUnavailable'))
      return
    }
    try {
      const content = await file.text()
      const result = await bridge.localDocs.import({ fileName: file.name, content })
      if (result.ok && result.doc) {
        setLocalDocNotice(t('r23.capture.localDocImported', { title: result.doc.title }))
      } else {
        setLocalDocNotice(result.error || t('r23.capture.localDocFailed'))
      }
    } catch {
      setLocalDocNotice(t('r23.capture.localDocFailed'))
    }
  }

  const clipboardAlert = clipboardError && <p role="alert" className="gn-caption rounded-[var(--r-sm)] bg-[var(--surface)] p-3 text-[var(--vermilion)]">{clipboardError}</p>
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
        optics={getLightGlassCardOptics(paperTheme)}
        className={cn(
          exiting ? 'animate-modal-out' : 'animate-modal-in',
          compactCapture
            ? 'flex max-h-[calc(100dvh-36px)] w-full flex-col rounded-[var(--r-xl)] p-4 text-[var(--ink)]'
            : isStandalone
              ? 'w-full rounded-[var(--r-xl)] p-5 text-[var(--ink)]'
              : 'flex max-h-[calc(100vh-84px)] w-[min(660px,92vw)] flex-col rounded-[var(--r-xl)] p-7 text-[var(--ink)]',
        )}
      >
        <div
          className={
            isStandalone
              ? 'app-drag-region flex shrink-0 items-start justify-between gap-4'
              : 'flex items-start justify-between gap-4'
          }
        >
          <div>
            <div className="gn-meta flex items-center gap-2 font-medium text-[var(--ink-muted)]">
              <GlassNewsMark size={15} />
              <span>{t('modals.importMaterial')}</span>
            </div>
            <h2 className={cn('font-editorial mt-2 font-semibold text-[var(--ink)]', compactCapture ? 'text-lg' : 'gn-section-title')}>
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
          <div className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)]/85 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="gn-meta font-medium text-[var(--ink-muted)]">{t('modals.writeTarget')}</span>
            <SegmentedControl<CaptureTargetMode>
              ariaLabel={t('modals.importWriteTarget')}
              compact
              value={targetMode}
              onChange={(next) => {
                if (next === 'existing' && clusters.length === 0) return
                setTargetMode(next)
              }}
              options={
                clusters.length > 0
                  ? [
                      { value: 'existing', label: t('modals.appendToExistingHotspot') },
                      { value: 'new', label: t('modals.createANewLocalHotspot') },
                    ]
                  : [{ value: 'new', label: t('modals.createANewLocalHotspot') }]
              }
            />
          </div>

          {targetMode === 'existing' ? (
            <select
              aria-label={t('modals.selectTargetIssue')}
              value={selectedClusterId}
              onChange={(event) => setSelectedClusterId(event.target.value)}
              className="gn-input gn-caption h-9 w-full cursor-pointer font-medium"
            >
              {clusters.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.headline}
                </option>
              ))}
            </select>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px]">
              <input
                type="text"
                aria-label={t('modals.newIssueTitle')}
                value={newHeadline}
                onChange={(event) => setNewHeadline(event.target.value)}
                placeholder={t('modals.newTopicTitleLeaveIt')}
                className="gn-input gn-caption h-9 w-full"
              />
              <select
                aria-label={t('modals.newTopicArea')}
                value={domainTheme}
                onChange={(event) => setDomainTheme(event.target.value as TopicDomainTheme)}
                className="gn-input gn-caption h-9 w-full cursor-pointer"
              >
                <option value="ai">{DOMAIN_LABELS.ai}</option>
                <option value="finance">{DOMAIN_LABELS.finance}</option>
                <option value="governance">{DOMAIN_LABELS.governance}</option>
                <option value="creator">{DOMAIN_LABELS.creator}</option>
              </select>
            </div>
          )}
        </div>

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
            icon={<Link2 size={13} />}
            onClick={() => setValue('https://demo.invalid/demo-source')}
          >{t('modals.fillInTheDemoPlaceholder')}</EditorialButton>

          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Clipboard size={13} />}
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
            accept=".md,.markdown,.html,.htm,.txt,text/markdown,text/html,text/plain"
            aria-label={t('r23.capture.importLocalDoc')}
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void importLocalFile(file)
            }}
          />
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<FileText size={13} />}
            onClick={() => fileInputRef.current?.click()}
          >{t('r23.capture.importLocalDoc')}</EditorialButton>
          <span className="gn-meta text-[var(--ink-muted)]">{t('r23.capture.importLocalDocHint')}</span>
        </div>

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

        {isHttpUrl && (
          <div className="mt-3 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2">
            <p className="gn-meta mb-1.5 font-medium text-[var(--ink-muted)]">{t('r20.capture.smartRoute')}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1 text-[var(--ink)]"
                onClick={() => void submitWithAction('save')}
              >{t('r20.capture.openReader')}</button>
              <button
                type="button"
                className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1 text-[var(--ink)]"
                onClick={() => void handleAddToDossier()}
              >{t('r20.capture.addDossier')}</button>
              <button
                type="button"
                className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1 text-[var(--ink)]"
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
              >{t('r20.capture.discoverFeed')}</button>
              <button
                type="button"
                className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1 text-[var(--ink)]"
                onClick={() => setWebWatchOpen(true)}
              >{t('r20.capture.newWebWatch')}</button>
            </div>
          </div>
        )}

        <div className={cn('flex shrink-0 flex-wrap items-center gap-2 border-t border-[var(--rule)]', compactCapture ? 'mt-3 pt-3' : 'mt-5 pt-4')}>
          <EditorialButton variant="ghost" size={compactCapture ? 'sm' : 'md'} onClick={closePanel}>{t('common.cancel')}</EditorialButton>
          <button
            type="button"
            aria-expanded={aiOpen}
            onClick={() => setAiOpen((prev) => !prev)}
            className="gn-meta inline-flex cursor-pointer items-center gap-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            <Sparkles size={13} />
            <span>{t('r23.capture.aiOptional')}</span>
            <ChevronDown size={13} className={cn('transition-transform', aiOpen && 'rotate-180')} />
          </button>
          <span className="ml-auto" />
          <EditorialButton
            variant="primary"
            size={compactCapture ? 'sm' : 'md'}
            disabled={submitting || !value.trim()}
            icon={<BookOpen size={14} />}
            onClick={() => void submitWithAction('save')}
          >{t('r23.capture.readNow')}</EditorialButton>
          <EditorialButton
            variant="secondary"
            size={compactCapture ? 'sm' : 'md'}
            disabled={submitting || !value.trim()}
            icon={<BookmarkPlus size={14} />}
            onClick={() => void submitWithAction('save', { readLater: true })}
          >{t('r23.capture.saveToReadLater')}</EditorialButton>
          <EditorialButton
            variant="secondary"
            size={compactCapture ? 'sm' : 'md'}
            disabled={submitting || !value.trim()}
            icon={<FolderPlus size={14} />}
            onClick={() => void handleAddToDossier()}
          >{t('r20.capture.addDossier')}</EditorialButton>
        </div>

        {aiOpen && (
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
        )}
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
