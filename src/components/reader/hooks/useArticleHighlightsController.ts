import type { ToastFn } from '@/lib/toast-store'
import { decodeDisplayEntities } from '@/lib/editorial-display'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ArticleDocument } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import type { ArticleHighlight, HighlightColor } from '@/contracts/r8'
import type { HighlightCategory } from '@/contracts/r23'
import { displaySourceName } from '@/lib/format'
import { formatCitationQuote } from '@/lib/highlight-anchor'
import { useArticleHighlights } from '@/lib/use-article-highlights'
import type { RefObject } from 'react'
import { useI18n } from '@/i18n/useI18n'

type SelectionToolbarState = {
  top: number
  left: number
  blockIndex: number
  startOffset: number
  endOffset: number
  quoteText: string
  prefixText: string
  suffixText: string
  existing?: ArticleHighlight | null
}

export function useArticleHighlightsController({
  activeSource, articleRootRef, bodyScrollRef, displayTitle, doc, inWebMode, loading,
  onHighlightScrolled, onToast, scrollToHighlightId,
}: {
  activeSource: SourceItem
  articleRootRef: RefObject<HTMLElement | null>
  bodyScrollRef: RefObject<HTMLDivElement | null>
  displayTitle: string
  doc: ArticleDocument | null
  inWebMode: boolean
  loading: boolean
  onHighlightScrolled?: () => void
  onToast?: ToastFn
  scrollToHighlightId?: string
}) {
  const { t } = useI18n()
  const [toolbarState, setToolbarState] = useState<SelectionToolbarState | null>(null)
  const [flashHighlightId, setFlashHighlightId] = useState<string | null>(null)
  const flashTimerRef = useRef<number | null>(null)
  const {
    highlights,
    create: createHighlight,
    update: updateHighlight,
    remove: removeHighlight,
  } = useArticleHighlights(activeSource.url)
  const highlightsByBlock = useMemo(() => {
    const map = new Map<number, ArticleHighlight[]>()
    for (const hl of highlights) {
      const list = map.get(hl.blockIndex) ?? []
      list.push(hl)
      map.set(hl.blockIndex, list)
    }
    return map
  }, [highlights])
  useEffect(
    () => () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current)
      }
    },
    [],
  )
  const jumpToHighlight = useCallback((hl: ArticleHighlight) => {
    const container = bodyScrollRef.current
    if (!container) return
    const target =
      container.querySelector<HTMLElement>(`[data-highlight-id="${hl.id}"]`) ??
      container.querySelector<HTMLElement>(`[data-block-index="${hl.blockIndex}"]`)
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setFlashHighlightId(hl.id)
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current)
    }
    flashTimerRef.current = window.setTimeout(() => {
      setFlashHighlightId(null)
    }, 1600)
  }, [bodyScrollRef])

  useEffect(() => {
    if (!scrollToHighlightId || loading || !doc || highlights.length === 0) return
    const match = highlights.find((hl) => hl.id === scrollToHighlightId)
    if (!match) return
    const timer = window.setTimeout(() => {
      jumpToHighlight(match)
      onHighlightScrolled?.()
    }, 80)
    return () => window.clearTimeout(timer)
  }, [scrollToHighlightId, loading, doc, highlights, jumpToHighlight, onHighlightScrolled])
  const handleCopyCitation = useCallback(
    (quoteText: string) => {
      const formatted = formatCitationQuote(
        quoteText,
        displayTitle,
        displaySourceName(activeSource),
        activeSource.url,
      )
      void navigator.clipboard
        .writeText(formatted)
        .then(
          () => onToast?.(t('common.copiedWithSourceCitation'), 'success'),
          () => onToast?.(t('common.clipboardIsNotAvailable'), 'error'),
        )
    },
    [activeSource, displayTitle, onToast, t],
  )

  const handleClickHighlight = useCallback((hl: ArticleHighlight, rect: DOMRect) => {
    const rootRect = articleRootRef.current?.getBoundingClientRect()
    if (!rootRect) return
    const top = Math.max(54, rect.top - rootRect.top - 48)
    const left = Math.min(Math.max(12, rect.left - rootRect.left), Math.max(12, rootRect.width - 280))
    setToolbarState({
      top,
      left,
      blockIndex: hl.blockIndex,
      startOffset: hl.startOffset,
      endOffset: hl.endOffset,
      quoteText: hl.quoteText,
      prefixText: hl.prefixText,
      suffixText: hl.suffixText,
      existing: hl,
    })
  }, [articleRootRef])

  const handleBodyMouseUp = useCallback(() => {
    if (inWebMode || loading || !doc) return
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return
    const rawQuote = selection.toString()
    const trimmed = rawQuote.trim()
    if (trimmed.length < 2) return

    const range = selection.getRangeAt(0)
    const startNode =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? (range.startContainer as HTMLElement)
        : range.startContainer.parentElement
    const endNode =
      range.endContainer.nodeType === Node.ELEMENT_NODE
        ? (range.endContainer as HTMLElement)
        : range.endContainer.parentElement
    const startBlock = startNode?.closest<HTMLElement>('[data-block-index]')
    const endBlock = endNode?.closest<HTMLElement>('[data-block-index]')
    if (!startBlock || !endBlock || startBlock !== endBlock) return

    const startRole = startNode?.closest<HTMLElement>('[data-bilingual-role]')
    const endRole = endNode?.closest<HTMLElement>('[data-bilingual-role]')
    if (
      startRole?.dataset.bilingualRole === 'controls' ||
      endRole?.dataset.bilingualRole === 'controls' ||
      startRole !== endRole
    ) {
      return
    }

    const startListItem = startNode?.closest<HTMLElement>('[data-list-item-index]')
    const endListItem = endNode?.closest<HTMLElement>('[data-list-item-index]')
    if (startListItem !== endListItem) return

    const blockIndex = Number(startBlock.dataset.blockIndex)
    if (!Number.isFinite(blockIndex)) return

    const anchorEl = startRole ?? startListItem ?? startBlock
    const preRange = document.createRange()
    preRange.selectNodeContents(anchorEl)
    preRange.setEnd(range.startContainer, range.startOffset)
    const rawStartOffset = preRange.toString().length
    const leadingTrim = rawQuote.length - rawQuote.trimStart().length
    const localStartOffset = rawStartOffset + leadingTrim
    const localEndOffset = localStartOffset + trimmed.length
    const fullText = anchorEl.textContent ?? ''
    const prefixText = fullText.slice(Math.max(0, localStartOffset - 32), localStartOffset)
    const suffixText = fullText.slice(localEndOffset, Math.min(fullText.length, localEndOffset + 32))

    let itemBaseOffset = 0
    if (startListItem) {
      const listItemIndex = Number(startListItem.dataset.listItemIndex)
      const activeBlock = doc.blocks[blockIndex]
      if (activeBlock?.type === 'list' && Number.isFinite(listItemIndex)) {
        for (let i = 0; i < listItemIndex && i < activeBlock.items.length; i++) {
          itemBaseOffset += decodeDisplayEntities(activeBlock.items[i] ?? '').length + 1
        }
      }
    }
    const startOffset = itemBaseOffset + localStartOffset
    const endOffset = startOffset + trimmed.length

    const rect = range.getBoundingClientRect()
    const rootRect = articleRootRef.current?.getBoundingClientRect()
    if (!rootRect || (rect.width === 0 && rect.height === 0)) return

    const top = Math.max(54, rect.top - rootRect.top - 48)
    const left = Math.min(
      Math.max(12, rect.left - rootRect.left + rect.width / 2 - 120),
      Math.max(12, rootRect.width - 280),
    )

    setToolbarState({
      top,
      left,
      blockIndex,
      startOffset,
      endOffset,
      quoteText: trimmed,
      prefixText,
      suffixText,
      existing: null,
    })
  }, [doc, inWebMode, loading, articleRootRef])

  const handleCommitHighlight = useCallback(
    async (color: HighlightColor, note?: string, category?: HighlightCategory) => {
      if (!toolbarState) return
      const nextCategory = category ?? toolbarState.existing?.category ?? 'quote'
      if (toolbarState.existing) {
        const updated = await updateHighlight({
          id: toolbarState.existing.id,
          color,
          note: note ?? toolbarState.existing.note,
          category: nextCategory,
        })
        if (updated) onToast?.(t('common.excerptUpdated'), 'success')
      } else {
        const created = await createHighlight({
          articleUrl: activeSource.url,
          articleTitle: displayTitle,
          platform: activeSource.platform,
          sourceLabel: displaySourceName(activeSource),
          blockIndex: toolbarState.blockIndex,
          startOffset: toolbarState.startOffset,
          endOffset: toolbarState.endOffset,
          quoteText: toolbarState.quoteText,
          prefixText: toolbarState.prefixText,
          suffixText: toolbarState.suffixText,
          color,
          category: nextCategory,
          note: note ?? '',
        })
        if (created) onToast?.(t('common.savedToLocalExcerpt'), 'success')
      }
      window.getSelection()?.removeAllRanges()
      setToolbarState(null)
    },
    [activeSource, createHighlight, displayTitle, onToast, toolbarState, updateHighlight, t],
  )

  const handleDeleteHighlight = useCallback(
    async (id: string) => {
      const ok = await removeHighlight(id)
      if (ok) onToast?.(t('common.excerptRemoved'), 'success')
      setToolbarState(null)
    },
    [onToast, removeHighlight, t],
  )
  return {
    highlights, highlightsByBlock, flashHighlightId, toolbarState, setToolbarState,
    updateHighlight, jumpToHighlight, handleCopyCitation, handleClickHighlight, handleBodyMouseUp,
    handleCommitHighlight, handleDeleteHighlight,
  }
}
