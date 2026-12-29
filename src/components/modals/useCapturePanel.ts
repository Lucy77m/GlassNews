import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DossierSummary } from '@/contracts/dossier'
import type { TopicDomainTheme } from '@/contracts/glassnews'
import {
  CLIP_QUOTE_MAX_LENGTH,
  CLIP_TITLE_MAX_LENGTH,
  type ClipIntent,
} from '@/contracts/r37'
import {
  buildClipSnapshotFileName,
  buildClipSnapshotHtml,
  clipInputText,
  clipSnapshotByteLength,
  validateClipPublicUrl,
} from '@/lib/capture-clip'
import { consumeCaptureIntent, peekCaptureIntent, type CaptureClipDraft } from '@/lib/capture-intent'
import { detectTextLanguage, needsTranslation } from '@/lib/translation-lang'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import type { CapturePayload, CaptureTargetMode } from '@/lib/workspace-actions'
import { getPlatformAdapter } from '@/platform'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { getR23Bridge } from '@/platform/r23-bridge'
import { getSettingsSnapshot, updateSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import { LocalDocBatchRunner, type LocalDocBatchEntry } from '@/lib/local-doc-batch-import'
import { registerLocalDocDropZone } from '@/lib/local-doc-drop-zone'
import { requestOpenLocalDoc } from '@/lib/watchlist-intent'
import { type CapturePanelProps } from './capture-types'

export function useCapturePanel({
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

  const [initialIntent] = useState(() => peekCaptureIntent())
  useEffect(() => {
    if (initialIntent && peekCaptureIntent() === initialIntent) consumeCaptureIntent()
  }, [initialIntent])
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
  const [batchEntries, setBatchEntries] = useState<LocalDocBatchEntry[]>([])
  const [batchRunning, setBatchRunning] = useState(false)
  const [batchTruncated, setBatchTruncated] = useState(0)
  const batchRunnerRef = useRef<LocalDocBatchRunner<File> | null>(null)

  const [clip] = useState<CaptureClipDraft | null>(() => initialIntent?.clip ?? null)
  const [clipTitle, setClipTitleState] = useState(
    () => initialIntent?.clip?.title ?? initialIntent?.title ?? '',
  )
  const [clipQuote, setClipQuote] = useState(() => initialIntent?.clip?.quote ?? '')
  const [clipIntent, setClipIntent] = useState<ClipIntent>(() => initialIntent?.clip?.intent ?? 'read')
  const [clipFeeds] = useState<string[]>(() => initialIntent?.clip?.feeds ?? [])
  const [clipSnapshotBytes] = useState(() =>
    initialIntent?.clip?.snapshotHtml ? clipSnapshotByteLength(initialIntent.clip.snapshotHtml) : 0,
  )
  const [subscribedFeeds, setSubscribedFeeds] = useState<string[]>(() => {
    try {
      const urls = getSettingsSnapshot().settings.sources.customRssUrls
      return Array.isArray(urls) ? [...urls] : []
    } catch {
      return []
    }
  })
  const [clipFeedNotice, setClipFeedNotice] = useState('')
  const [snapshotChoice, setSnapshotChoice] = useState<'link' | 'snapshot' | null>(null)
  const [snapshotBusy, setSnapshotBusy] = useState(false)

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
      setClipFeedNotice('')
    })
  }, [isStandalone])

  const closePanel = () => {
    setClipboardError('')
    setSubmitError('')
    setSubmitNotice('')
    setLocalDocNotice('')
    setClipFeedNotice('')
    onClose()
  }

  const updateClipTitle = (next: string) => {
    const bounded = clipInputText(next, CLIP_TITLE_MAX_LENGTH)
    setClipTitleState(bounded)
    setNewHeadline((prev) => (prev === clipTitle || !prev.trim() ? bounded : prev))
  }

  const updateClipQuote = (next: string) => {
    setClipQuote(clipInputText(next, CLIP_QUOTE_MAX_LENGTH))
  }

  const subscribeClipFeed = (rawUrl: string): boolean => {
    const checked = validateClipPublicUrl(rawUrl)
    if (!checked.ok) {
      setClipFeedNotice(t('r37.clip.feedInvalid'))
      return false
    }
    updateSettings((prev) => {
      const currentUrls = Array.isArray(prev.sources.customRssUrls) ? prev.sources.customRssUrls : []
      const trimmed = currentUrls.map((item) => item.trim())
      const nextUrls = trimmed.includes(checked.url) ? currentUrls : [...currentUrls, checked.url]
      const nextDisabled = (prev.sources.disabledCustomRssUrls ?? []).filter((item) => item !== checked.url)
      return {
        ...prev,
        sources: {
          ...prev.sources,
          customRssUrls: nextUrls,
          disabledCustomRssUrls: nextDisabled,
        },
      }
    })
    setSubscribedFeeds((prev) => (prev.includes(checked.url) ? prev : [...prev, checked.url]))
    setClipFeedNotice(t('r37.clip.feedSubscribed'))
    return true
  }

  const importClipSnapshot = async () => {
    const snapshotHtml = clip?.snapshotHtml
    if (!snapshotHtml || snapshotBusy) return
    const bridge = getR23Bridge()
    if (!bridge?.localDocs) {
      setSubmitError(t('r23.capture.localDocUnavailable'))
      return
    }
    setSnapshotBusy(true)
    setSubmitError('')
    setClipFeedNotice('')
    try {
      const cleanTitle = clipInputText(clipTitle, CLIP_TITLE_MAX_LENGTH).trim()
      const result = await bridge.localDocs.import({
        fileName: buildClipSnapshotFileName(cleanTitle, clip.url),
        content: buildClipSnapshotHtml(snapshotHtml, cleanTitle),
        sourceUrl: clip.url,
        clipOrigin: clip.source === 'bridge' ? 'clipper-bridge' : 'glassnews-clip',
      })
      if (result.ok && result.doc) {
        setSnapshotChoice('snapshot')
        if (isStandalone) {
          setLocalDocNotice(t('r23.capture.localDocImported', { title: result.doc.title }))
        } else {
          onClose()
          requestOpenLocalDoc(result.doc.id)
        }
      } else {
        setSubmitError(result.error || t('r23.capture.localDocFailed'))
      }
    } catch {
      setSubmitError(t('r23.capture.localDocFailed'))
    } finally {
      setSnapshotBusy(false)
    }
  }

  const performSubmit = async (
    action: CapturePayload['action'],
    options?: { readLater?: boolean },
  ) => {
    const trimmed = value.trim()
    if (!trimmed) return
    const clipMeta: CapturePayload['clip'] = clip
      ? {
          source: clip.source,
          ...(clipTitle.trim() ? { title: clipTitle.trim().slice(0, CLIP_TITLE_MAX_LENGTH) } : {}),
          ...(clipQuote.trim() ? { quote: clipQuote.trim().slice(0, CLIP_QUOTE_MAX_LENGTH) } : {}),
          intent: clipIntent,
          ...(clipFeeds.length > 0 ? { feeds: clipFeeds } : {}),
        }
      : undefined
    const outcome = await onSubmit({
      action,
      targetMode,
      clusterId: targetMode === 'existing' ? selectedClusterId || clusters[0]?.id : undefined,
      newTopicHeadline: targetMode === 'new' ? newHeadline.trim() || undefined : undefined,
      domainTheme: targetMode === 'new' ? domainTheme : undefined,
      rawInput: trimmed,
      translateImmediately: Boolean(detectedForeignLang && translateImmediately),
      ...(options?.readLater ? { readLater: true } : {}),
      ...(clipMeta ? { clip: clipMeta } : {}),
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
      const clipItemTitle = clip ? clipTitle.trim().slice(0, 120) : ''
      const clipExcerpt = clip ? clipQuote.trim().slice(0, CLIP_QUOTE_MAX_LENGTH) : ''
      const itemTitle = clipItemTitle || (url ? url : trimmed.slice(0, 120))
      await bridge.addItem(finalId, {
        itemKind: url ? 'saved' : 'note',
        entityId: url ?? `capture-${Date.now()}`,
        title: itemTitle,
        ...(url
          ? { url, ...(clipExcerpt ? { excerpt: clipExcerpt } : {}) }
          : { excerpt: trimmed.slice(0, 500) }),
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

  const importLocalFiles = useCallback(async (files: File[]) => {
    if (!Array.isArray(files) || files.length === 0 || batchRunnerRef.current) return
    setLocalDocNotice('')
    const bridge = getR23Bridge()
    if (!bridge?.localDocs) {
      setLocalDocNotice(t('r23.capture.localDocUnavailable'))
      return
    }
    const runner = new LocalDocBatchRunner<File>({
      files,
      onUpdate: (entries, truncated) => {
        setBatchEntries(entries)
        setBatchTruncated(truncated)
      },
    })
    batchRunnerRef.current = runner
    setBatchRunning(true)
    setBatchEntries(runner.getEntries())
    setBatchTruncated(runner.truncated)
    try {
      const finalEntries = await runner.run({ import: (input) => bridge.localDocs.import(input) })
      const succeeded = finalEntries.filter((entry) => entry.status === 'imported' || entry.status === 'updated')
      if (succeeded.length === 1 && files.length === 1 && succeeded[0]?.docId) {
        setLocalDocNotice(t('r23.capture.localDocImported', { title: succeeded[0].title ?? succeeded[0].fileName }))
        if (!isStandalone) {
          onClose()
          requestOpenLocalDoc(succeeded[0].docId)
        }
      } else if (succeeded.length > 0) {
        setLocalDocNotice(t('r37.batch.summaryToast', { count: succeeded.length }))
      }
    } catch {
      setLocalDocNotice(t('r23.capture.localDocFailed'))
    } finally {
      batchRunnerRef.current = null
      setBatchRunning(false)
    }
  }, [isStandalone, onClose, t])

  useEffect(() => {
    const card = cardRef.current
    if (!card) return
    return registerLocalDocDropZone(card, (files) => {
      void importLocalFiles(files)
    })
  }, [importLocalFiles])

  const cancelBatch = useCallback(() => {
    batchRunnerRef.current?.cancel()
  }, [])

  const dismissBatch = useCallback(() => {
    if (batchRunnerRef.current) return
    setBatchEntries([])
    setBatchTruncated(0)
  }, [])

  const handleBatchOpenDoc = useCallback((docId: string, title: string) => {
    if (isStandalone) {
      setLocalDocNotice(t('r23.capture.localDocImported', { title }))
      return
    }
    onClose()
    requestOpenLocalDoc(docId)
  }, [isStandalone, onClose, t])

  return {
    isStandalone,
    captureShortcutLabel,
    paperTheme,
    translationEngineReady,
    clusters,
    exiting,
    onClose,
    t,
    cardRef,
    fileInputRef,
    compactCapture,
    value,
    setValue,
    clipboardError,
    webWatchOpen,
    setWebWatchOpen,
    isHttpUrl,
    targetMode,
    setTargetMode,
    selectedClusterId,
    setSelectedClusterId,
    newHeadline,
    setNewHeadline,
    domainTheme,
    setDomainTheme,
    translateImmediately,
    setTranslateImmediately,
    dossiers,
    setDossierId,
    newDossierTitle,
    setNewDossierTitle,
    hasDossierBridge,
    aiOpen,
    setAiOpen,
    localDocNotice,
    detectedForeignLang,
    selectedDossierId,
    handlePasteClipboard,
    submitting,
    submitError,
    submitNotice,
    setSubmitNotice,
    closePanel,
    submitWithAction,
    handleAddToDossier,
    importLocalFile: (file: File) => importLocalFiles([file]),
    importLocalFiles,
    batchEntries,
    batchRunning,
    batchTruncated,
    cancelBatch,
    dismissBatch,
    handleBatchOpenDoc,
    clip,
    clipTitle,
    setClipTitle: updateClipTitle,
    clipQuote,
    setClipQuote: updateClipQuote,
    clipIntent,
    setClipIntent,
    clipFeeds,
    subscribedFeeds,
    subscribeClipFeed,
    clipFeedNotice,
    clipSnapshotBytes,
    snapshotChoice,
    setSnapshotChoice,
    snapshotBusy,
    importClipSnapshot,
  }
}
