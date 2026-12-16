import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ArticleDocument } from '@/contracts/backend'
import { estimateReadingMinutes, extractArticleToc, type ArticleTocItem } from '@/lib/article-toc'
import { findMatchesInBlocks, type FindMatchSpan } from '@/lib/highlight-anchor'
import { type LightboxImageItem } from '../ImageLightbox'
import type { RefObject } from 'react'
import { matchesAcceleratorEvent } from '@/settings/defaults'

export function useArticleReaderTools({
  doc, fallbackSummary, bodyScrollRef,
}: {
  doc: ArticleDocument | null
  fallbackSummary?: string | null
  bodyScrollRef: RefObject<HTMLDivElement | null>
}) {
  const [readerMenuOpen, setReaderMenuOpen] = useState(false)
  const [tocOpen, setTocOpen] = useState(false)
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [findActiveIndex, setFindActiveIndex] = useState(0)
  const [lightboxKey, setLightboxKey] = useState<string | null>(null)
  const [resolvedImages, setResolvedImages] = useState<LightboxImageItem[]>([])
  const lightboxIndex = lightboxKey === null ? null :
    resolvedImages.findIndex((image) => (image.originalUrl || image.src) === lightboxKey)
  const tocItems = useMemo(() => extractArticleToc(doc?.blocks ?? []), [doc?.blocks])
  const readingStats = useMemo(
    () => estimateReadingMinutes(doc?.blocks ?? [], fallbackSummary ?? undefined),
    [doc?.blocks, fallbackSummary],
  )
  const readingMinutes = readingStats.minutes

  const findMatches = useMemo(
    () => (findOpen && findQuery.trim() && doc?.blocks ? findMatchesInBlocks(doc.blocks, findQuery) : []),
    [doc?.blocks, findOpen, findQuery],
  )
  const safeFindActiveIndex =
    findMatches.length > 0 ? ((findActiveIndex % findMatches.length) + findMatches.length) % findMatches.length : 0

  const { findSpansByBlock, listFindSpansByBlock } = useMemo(() => {
    const blockMap = new Map<number, FindMatchSpan[]>()
    const listMap = new Map<number, Map<number, FindMatchSpan[]>>()
    findMatches.forEach((match, idx) => {
      const span: FindMatchSpan = {
        start: match.start,
        end: match.end,
        matchIndex: match.matchIndex,
        active: idx === safeFindActiveIndex,
      }
      if (match.listItemIndex !== undefined) {
        let perBlock = listMap.get(match.blockIndex)
        if (!perBlock) {
          perBlock = new Map<number, FindMatchSpan[]>()
          listMap.set(match.blockIndex, perBlock)
        }
        const existing = perBlock.get(match.listItemIndex) ?? []
        existing.push(span)
        perBlock.set(match.listItemIndex, existing)
      } else {
        const existing = blockMap.get(match.blockIndex) ?? []
        existing.push(span)
        blockMap.set(match.blockIndex, existing)
      }
    })
    return { findSpansByBlock: blockMap, listFindSpansByBlock: listMap }
  }, [findMatches, safeFindActiveIndex])
  useEffect(() => {
    setFindActiveIndex(0)
  }, [findQuery])

  useEffect(() => {
    if (!findOpen || findMatches.length === 0) return
    const activeMark = bodyScrollRef.current?.querySelector<HTMLElement>('[data-find-active="true"]')
    activeMark?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [findOpen, findMatches.length, safeFindActiveIndex])
  const handleImageResolved = useCallback((item: LightboxImageItem) => {
    const key = item.originalUrl || item.src
    setResolvedImages((prev) => {
      if (prev.some((existing) => (existing.originalUrl || existing.src) === key)) return prev
      return [...prev, item]
    })
  }, [])

  const handleOpenLightbox = useCallback((item: LightboxImageItem) => {
    handleImageResolved(item)
    setLightboxKey(item.originalUrl || item.src)
  }, [handleImageResolved])
  const closeLightbox = () => setLightboxKey(null)
  const handleJumpToc = useCallback((item: ArticleTocItem) => {
    const target = bodyScrollRef.current?.querySelector<HTMLElement>(`#${item.id}`)
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])
  return {
    readerMenuOpen, setReaderMenuOpen, tocOpen, setTocOpen, findOpen, setFindOpen, findQuery,
    setFindQuery, setFindActiveIndex, lightboxIndex, closeLightbox, resolvedImages, tocItems,
    readingMinutes, findMatches, safeFindActiveIndex, findSpansByBlock, listFindSpansByBlock,
    handleImageResolved, handleOpenLightbox, handleJumpToc,
  }
}

export function useReaderFindShortcut({
  inWebMode, blocked, articleRootRef, setTocOpen, setFindOpen, captureShortcut,
}: {
  inWebMode: boolean
  blocked: boolean
  articleRootRef: RefObject<HTMLElement | null>
  setTocOpen: (open: boolean) => void
  setFindOpen: (open: boolean) => void
  captureShortcut?: string
}) {
  useEffect(() => {
    if (inWebMode) {
      // A hidden find bar or TOC would keep the native web view suppressed.
      setTocOpen(false)
      setFindOpen(false)
      return
    }
    if (blocked) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if (!matchesAcceleratorEvent(event, 'CommandOrControl+F') ||
          (captureShortcut && matchesAcceleratorEvent(event, captureShortcut))) return
      event.preventDefault()
      setTocOpen(false)
      setFindOpen(true)
      // Repeated Ctrl+F should return from the article to the existing query.
      const input = articleRootRef.current?.querySelector<HTMLInputElement>('[data-article-find-bar] input')
      input?.focus()
      input?.select()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [articleRootRef, blocked, captureShortcut, inWebMode, setTocOpen, setFindOpen])
}
