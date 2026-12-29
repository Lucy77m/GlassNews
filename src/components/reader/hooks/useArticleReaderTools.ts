import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ArticleDocument } from '@/contracts/backend'
import { estimateReadingMinutes, extractArticleToc, type ArticleTocItem } from '@/lib/article-toc'
import { findMatchesInBlocks, type ArticleFindMatch, type FindMatchSpan } from '@/lib/highlight-anchor'
import type { ReaderFindIntent } from '@/lib/library-passage-jump'
import { type LightboxImageItem } from '../ImageLightbox'
import type { RefObject } from 'react'
import { matchesAcceleratorEvent } from '@/settings/defaults'

interface ManualFindOverride {
  open: boolean
  query: string
  matchBoundary: boolean
  forRequestId: number
}

interface ActiveIndexState {
  key: string
  index: number
}

function resolveFindSnapshot(
  findIntent: ReaderFindIntent | null | undefined,
  manualFind: ManualFindOverride | null,
  loading: boolean,
  hasBlocks: boolean,
) {
  const intentQuery = findIntent?.query.trim() ?? ''
  const intentRequestId = findIntent?.requestId ?? 0
  const intentActive = Boolean(
    intentQuery && !loading && hasBlocks && manualFind?.forRequestId !== intentRequestId,
  )
  const findOpen = intentActive || (manualFind?.open ?? false)
  const findQuery = intentActive ? intentQuery : (manualFind?.query ?? '')
  const findMatchBoundary = intentActive
    ? Boolean(findIntent?.matchBoundary)
    : (manualFind?.matchBoundary ?? false)
  const findFocusNonce = intentActive ? intentRequestId : 0
  return { intentQuery, intentRequestId, intentActive, findOpen, findQuery, findMatchBoundary, findFocusNonce }
}

function wrapMatchIndex(index: number, count: number): number {
  return count > 0 ? ((index % count) + count) % count : 0
}

function buildFindSpanMaps(findMatches: readonly ArticleFindMatch[], activeIndex: number) {
  const findSpansByBlock = new Map<number, FindMatchSpan[]>()
  const listFindSpansByBlock = new Map<number, Map<number, FindMatchSpan[]>>()
  findMatches.forEach((match, idx) => {
    const span: FindMatchSpan = {
      start: match.start,
      end: match.end,
      matchIndex: match.matchIndex,
      active: idx === activeIndex,
    }
    if (match.listItemIndex !== undefined) {
      let perBlock = listFindSpansByBlock.get(match.blockIndex)
      if (!perBlock) {
        perBlock = new Map<number, FindMatchSpan[]>()
        listFindSpansByBlock.set(match.blockIndex, perBlock)
      }
      const existing = perBlock.get(match.listItemIndex) ?? []
      existing.push(span)
      perBlock.set(match.listItemIndex, existing)
      return
    }
    const existing = findSpansByBlock.get(match.blockIndex) ?? []
    existing.push(span)
    findSpansByBlock.set(match.blockIndex, existing)
  })
  return { findSpansByBlock, listFindSpansByBlock }
}

function useReaderFindState({
  doc, loading, bodyScrollRef, findIntent,
}: {
  doc: ArticleDocument | null
  loading: boolean
  bodyScrollRef: RefObject<HTMLDivElement | null>
  findIntent?: ReaderFindIntent | null
}) {
  const [manualFind, setManualFind] = useState<ManualFindOverride | null>(null)
  const [activeIndexState, setActiveIndexState] = useState<ActiveIndexState>({ key: '', index: 0 })
  const lastJumpedRequestRef = useRef(0)

  const snapshot = resolveFindSnapshot(findIntent, manualFind, loading, Boolean(doc?.blocks.length))
  const { intentQuery, intentRequestId, intentActive, findOpen, findQuery, findMatchBoundary, findFocusNonce } = snapshot

  const findMatches = useMemo(() => {
    if (!findOpen || !findQuery.trim() || !doc?.blocks) return []
    return findMatchesInBlocks(doc.blocks, findQuery, findMatchBoundary ? { matchBoundary: true } : undefined)
  }, [doc?.blocks, findMatchBoundary, findOpen, findQuery])

  const activeKey = `${intentActive ? intentRequestId : 0}:${findQuery}`
  const findActiveIndex = activeIndexState.key === activeKey ? activeIndexState.index : 0
  const safeFindActiveIndex = wrapMatchIndex(findActiveIndex, findMatches.length)

  const setFindActiveIndex = useCallback(
    (updater: number | ((prev: number) => number)) => {
      setActiveIndexState((prev) => {
        const current = prev.key === activeKey ? prev.index : 0
        const next = typeof updater === 'function' ? updater(current) : updater
        return { key: activeKey, index: next }
      })
    },
    [activeKey],
  )

  const { findSpansByBlock, listFindSpansByBlock } = useMemo(
    () => buildFindSpanMaps(findMatches, safeFindActiveIndex),
    [findMatches, safeFindActiveIndex],
  )

  useEffect(() => {
    if (!findOpen || findMatches.length === 0) return
    const isFreshIntentJump = intentActive && lastJumpedRequestRef.current !== intentRequestId
    const frame = window.requestAnimationFrame(() => {
      const activeMark = bodyScrollRef.current?.querySelector<HTMLElement>('[data-find-active="true"]')
      if (!activeMark) return
      const reducedMotion = typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (isFreshIntentJump) lastJumpedRequestRef.current = intentRequestId
      activeMark.scrollIntoView({
        behavior: isFreshIntentJump || reducedMotion ? 'instant' : 'smooth',
        block: 'center',
      })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [findOpen, findMatches.length, safeFindActiveIndex, intentActive, intentRequestId, bodyScrollRef])

  const setFindOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setManualFind((prev) => {
        const currentOpen = intentActive || (prev?.open ?? false)
        const currentQuery = intentActive ? intentQuery : (prev?.query ?? '')
        const currentBoundary = intentActive ? Boolean(findIntent?.matchBoundary) : (prev?.matchBoundary ?? false)
        const resolvedOpen = typeof next === 'function' ? next(currentOpen) : next
        return {
          open: resolvedOpen,
          query: resolvedOpen ? currentQuery : '',
          matchBoundary: resolvedOpen ? currentBoundary : false,
          forRequestId: intentRequestId,
        }
      })
    },
    [findIntent?.matchBoundary, intentActive, intentQuery, intentRequestId],
  )

  const handleFindQueryChange = useCallback(
    (next: string) => {
      setManualFind({ open: true, query: next, matchBoundary: false, forRequestId: intentRequestId })
    },
    [intentRequestId],
  )

  const closeFind = useCallback(() => {
    setManualFind({ open: false, query: '', matchBoundary: false, forRequestId: intentRequestId })
  }, [intentRequestId])

  return {
    intentActive, findOpen, setFindOpen, findQuery, findFocusNonce,
    setFindQuery: handleFindQueryChange, closeFind, setFindActiveIndex,
    findMatches, safeFindActiveIndex, findSpansByBlock, listFindSpansByBlock,
  }
}

export function useArticleReaderTools({
  doc, loading = false, fallbackSummary, bodyScrollRef, findIntent,
}: {
  doc: ArticleDocument | null
  loading?: boolean
  fallbackSummary?: string | null
  bodyScrollRef: RefObject<HTMLDivElement | null>
  findIntent?: ReaderFindIntent | null
}) {
  const [tocOpen, setTocOpen] = useState(false)
  const [lightboxKey, setLightboxKey] = useState<string | null>(null)
  const [resolvedImages, setResolvedImages] = useState<LightboxImageItem[]>([])
  const findState = useReaderFindState({ doc, loading, bodyScrollRef, findIntent })

  const lightboxIndex = lightboxKey === null ? null :
    resolvedImages.findIndex((image) => (image.originalUrl || image.src) === lightboxKey)
  const tocItems = useMemo(() => extractArticleToc(doc?.blocks ?? []), [doc?.blocks])
  const readingStats = useMemo(
    () => estimateReadingMinutes(doc?.blocks ?? [], fallbackSummary ?? undefined),
    [doc?.blocks, fallbackSummary],
  )

  const handleImageResolved = useCallback((item: LightboxImageItem) => {
    const key = item.originalUrl || item.src
    setResolvedImages((prev) =>
      prev.some((existing) => (existing.originalUrl || existing.src) === key) ? prev : [...prev, item],
    )
  }, [])

  const handleOpenLightbox = useCallback((item: LightboxImageItem) => {
    handleImageResolved(item)
    setLightboxKey(item.originalUrl || item.src)
  }, [handleImageResolved])

  const closeLightbox = () => setLightboxKey(null)
  const handleJumpToc = useCallback((item: ArticleTocItem) => {
    const target = bodyScrollRef.current?.querySelector<HTMLElement>(`#${item.id}`)
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [bodyScrollRef])

  return {
    tocOpen: findState.intentActive ? false : tocOpen,
    setTocOpen,
    findOpen: findState.findOpen,
    setFindOpen: findState.setFindOpen,
    findQuery: findState.findQuery,
    findFocusNonce: findState.findFocusNonce,
    setFindQuery: findState.setFindQuery,
    closeFind: findState.closeFind,
    setFindActiveIndex: findState.setFindActiveIndex,
    lightboxIndex,
    closeLightbox,
    resolvedImages,
    tocItems,
    readingMinutes: readingStats.minutes,
    findMatches: findState.findMatches,
    safeFindActiveIndex: findState.safeFindActiveIndex,
    findSpansByBlock: findState.findSpansByBlock,
    listFindSpansByBlock: findState.listFindSpansByBlock,
    handleImageResolved,
    handleOpenLightbox,
    handleJumpToc,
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
      // TOC remains pure-mode only; web mode supports native find-in-page via Ctrl+F.
      setTocOpen(false)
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
