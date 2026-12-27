import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { LocalImportedDoc } from '@/contracts/r23'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { setCaptureIntent } from '@/lib/capture-intent'
import { showToast } from '@/lib/toast-store'
import { getR23Bridge } from '@/platform/r23-bridge'
import { classifyWindowDrop, hasDropCueType, isPotentialWindowDrop, parseDroppedDocument, type DropIssue } from './window-drop-input'

const ISSUES: Record<DropIssue, I18nKey> = {
  singleDocument: 'r30.drop.singleDocument',
  unsupportedDocument: 'r30.drop.unsupportedDocument',
  emptyDocument: 'r30.drop.emptyDocument',
  documentTooLarge: 'r23.capture.localDocTooLarge',
  invalidLink: 'r30.drop.invalidLink',
  documentUnavailable: 'r23.capture.localDocUnavailable',
  documentFailed: 'r23.capture.localDocFailed',
  documentOpenFailed: 'r30.drop.documentOpenFailed',
}

type WindowDropOptions = {
  enabled: boolean
  blocked: boolean
  openCapture: (open: boolean) => void
  onOpenDocument?: (document: LocalImportedDoc) => void
}

export function useWindowDropImport({ enabled, blocked, openCapture, onOpenDocument }: WindowDropOptions) {
  const { t } = useI18n()
  const [dragging, setDragging] = useState(false)
  const [localDocument, setLocalDocument] = useState<LocalImportedDoc | null>(null)
  const latest = useRef({ blocked, openCapture, onOpenDocument, t, documentOpen: false })
  useLayoutEffect(() => {
    latest.current = { blocked, openCapture, onOpenDocument, t, documentOpen: Boolean(localDocument) }
  }, [blocked, openCapture, onOpenDocument, t, localDocument])
  const closeDocument = useCallback(() => setLocalDocument(null), [])

  useEffect(() => {
    if (!enabled) return

    let internal = false
    let depth = 0
    let importing = false
    let active = true
    const clearCue = () => { depth = 0; setDragging(false) }
    const beginInternal = () => { internal = true; clearCue() }
    const endDrag = () => { internal = false; clearCue() }

    const protectExternal = (event: DragEvent) => {
      if (internal) return
      event.preventDefault()
      const data = event.dataTransfer
      if (!data) return
      data.dropEffect = isPotentialWindowDrop(data.types) ? 'copy' : 'none'
      // Drag data is protected until drop; plain text alone cannot be identified as a link yet.
      setDragging(hasDropCueType(data.types) && !latest.current.blocked && !latest.current.documentOpen)
    }
    const enter = (event: DragEvent) => {
      if (internal) return
      depth += 1
      protectExternal(event)
    }
    const leave = () => {
      if (internal) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }
    const finish = async (file: File) => {
      importing = true
      try {
        const result = await parseDroppedDocument(file, getR23Bridge()?.localDocs)
        if (!active) return
        if (result.ok) {
          if (latest.current.blocked) {
            showToast(latest.current.t('r23.capture.localDocImported', { title: result.document.title }), 'success')
          } else if (latest.current.onOpenDocument) {
            showToast(latest.current.t('r23.capture.localDocImported', { title: result.document.title }), 'success')
            latest.current.onOpenDocument(result.document)
          } else {
            setLocalDocument(result.document)
          }
        } else {
          showToast(result.error || latest.current.t(ISSUES[result.issue]), 'error')
        }
      } finally {
        importing = false
      }
    }

    const drop = (event: DragEvent) => {
      const wasInternal = internal
      endDrag()
      if (wasInternal) return
      // The same drop must never reach a nested capture handler or navigate the renderer.
      event.preventDefault()
      event.stopPropagation()
      if (!event.dataTransfer) return
      const item = classifyWindowDrop(event.dataTransfer)
      const current = latest.current
      if (item.kind === 'ignored') return
      if (current.blocked || current.documentOpen || importing) {
        showToast(current.t(importing ? 'r30.drop.importing' : 'r30.drop.closePanel'), 'warning')
        return
      }
      if (item.kind === 'problem') {
        showToast(current.t(ISSUES[item.issue]), 'error')
      } else if (item.kind === 'link') {
        setCaptureIntent({ input: item.url })
        current.openCapture(true)
      } else {
        void finish(item.file)
      }
    }

    window.addEventListener('dragstart', beginInternal, true)
    window.addEventListener('dragend', endDrag, true)
    window.addEventListener('dragenter', enter, true)
    window.addEventListener('dragover', protectExternal, true)
    window.addEventListener('dragleave', leave, true)
    window.addEventListener('drop', drop, true)
    window.addEventListener('blur', clearCue)
    return () => {
      active = false
      window.removeEventListener('dragstart', beginInternal, true)
      window.removeEventListener('dragend', endDrag, true)
      window.removeEventListener('dragenter', enter, true)
      window.removeEventListener('dragover', protectExternal, true)
      window.removeEventListener('dragleave', leave, true)
      window.removeEventListener('drop', drop, true)
      window.removeEventListener('blur', clearCue)
    }
  }, [enabled])

  return { dragging, localDocument, closeDocument }
}
