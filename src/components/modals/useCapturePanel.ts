import { useEffect, useMemo, useRef, useState } from 'react'
import type { DossierSummary } from '@/contracts/dossier'
import type { TopicDomainTheme } from '@/contracts/glassnews'
import { consumeCaptureIntent } from '@/lib/capture-intent'
import { detectTextLanguage, needsTranslation } from '@/lib/translation-lang'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import type { CapturePayload, CaptureTargetMode } from '@/lib/workspace-actions'
import { getPlatformAdapter } from '@/platform'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { getR23Bridge } from '@/platform/r23-bridge'
import { useI18n } from '@/i18n/useI18n'
import { arrayBufferToBase64, isBinaryLocalDocument, maxLocalDocBytesForName } from '@/app/hooks/window-drop-input'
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
    const limitBytes = maxLocalDocBytesForName(file.name)
    if (file.size > limitBytes) {
      setLocalDocNotice(t('r23.capture.localDocTooLarge'))
      return
    }
    const bridge = getR23Bridge()
    if (!bridge?.localDocs) {
      setLocalDocNotice(t('r23.capture.localDocUnavailable'))
      return
    }
    try {
      const result = isBinaryLocalDocument(file.name)
        ? await bridge.localDocs.import({
            fileName: file.name,
            content: arrayBufferToBase64(await file.arrayBuffer()),
            encoding: 'base64',
          })
        : await bridge.localDocs.import({ fileName: file.name, content: await file.text() })
      if (result.ok && result.doc) {
        setLocalDocNotice(t('r23.capture.localDocImported', { title: result.doc.title }))
        if (!isStandalone) {
          onClose()
          requestOpenLocalDoc(result.doc.id)
        }
      } else {
        setLocalDocNotice(result.error || t('r23.capture.localDocFailed'))
      }
    } catch {
      setLocalDocNotice(t('r23.capture.localDocFailed'))
    }
  }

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
    importLocalFile,
  }
}
