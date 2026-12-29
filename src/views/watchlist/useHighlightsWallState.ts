import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ArticleHighlight, HighlightColor } from '@/contracts/r8'
import type { HighlightCategory } from '@/contracts/r23'
import { normalizeHighlightCategory } from '@/lib/highlight-export'
import { emitHighlightsChanged, subscribeHighlightsChanged } from '@/lib/use-article-highlights'
import { getPlatformAdapter } from '@/platform'

export type HighlightColorFilter = 'all' | HighlightColor

export type HighlightCategoryFilter = 'all' | HighlightCategory

export interface HighlightsWallState {
  highlights: ArticleHighlight[]
  loading: boolean
  loadFailed: boolean
  reload: () => void
  clearFilters: () => void
  colorFilter: HighlightColorFilter
  setColorFilter: (color: HighlightColorFilter) => void
  categoryFilter: HighlightCategoryFilter
  setCategoryFilter: (category: HighlightCategoryFilter) => void
  searchQuery: string
  setSearchQuery: (q: string) => void
  filteredHighlights: ArticleHighlight[]
  selectedId: string
  setSelectedId: (id: string) => void
  activeHighlight: ArticleHighlight | null
  readingHighlight: ArticleHighlight | null
  setReadingHighlight: (hl: ArticleHighlight | null) => void
  updateHighlightItem: (
    id: string,
    patch: { color?: HighlightColor; note?: string; category?: HighlightCategory },
  ) => Promise<void>
  deleteHighlightItem: (id: string) => Promise<void>
}

export function useHighlightsWallState(enabled: boolean,initial?:ArticleHighlight): HighlightsWallState {
  const [highlights, setHighlights] = useState<ArticleHighlight[]>([])
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [colorFilter, setColorFilter] = useState<HighlightColorFilter>('all')
  const [categoryFilter, setCategoryFilter] = useState<HighlightCategoryFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedId, setSelectedId] = useState(initial?.id??'')
  const [readingHighlight, setReadingHighlight] = useState<ArticleHighlight | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const list = await getPlatformAdapter().highlights.list({ limit: 400 })
      if (initial && !list.some((row) => row.id === initial.id)) {
        const targets = await getPlatformAdapter().highlights.list({
          highlightId: initial.id, articleUrl: initial.articleUrl, limit: 500,
        })
        const target = targets.find((item) => item.id === initial.id)
        if (target) list.unshift(target)
      }
      setHighlights(list)
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [initial])

  useEffect(() => {
    if (!enabled) return
    void reload()
    return subscribeHighlightsChanged(() => {
      void reload()
    })
  }, [enabled, reload])

  const filteredHighlights = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return highlights.filter((item) => {
      if (colorFilter !== 'all' && item.color !== colorFilter) return false
      if (categoryFilter !== 'all' && normalizeHighlightCategory(item.category) !== categoryFilter) return false
      if (!q) return true
      return (
        item.quoteText.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q) ||
        item.articleTitle.toLowerCase().includes(q) ||
        (item.sourceLabel?.toLowerCase().includes(q) ?? false)
      )
    })
  }, [categoryFilter, colorFilter, highlights, searchQuery])

  const activeHighlight = useMemo(
    () =>
      filteredHighlights.find((item) => item.id === selectedId) ??
      filteredHighlights[0] ??
      null,
    [filteredHighlights, selectedId],
  )

  const updateHighlightItem = useCallback(
    async (id: string, patch: { color?: HighlightColor; note?: string; category?: HighlightCategory }) => {
      const updated = await getPlatformAdapter().highlights.update({ id, ...patch })
      if (updated) {
        setHighlights((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
        emitHighlightsChanged()
      }
    },
    [],
  )

  const deleteHighlightItem = useCallback(async (id: string) => {
    const ok = await getPlatformAdapter().highlights.remove(id)
    if (ok) {
      setHighlights((prev) => prev.filter((item) => item.id !== id))
      setReadingHighlight((prev) => (prev?.id === id ? null : prev))
      emitHighlightsChanged()
    }
  }, [])

  return {
    highlights,
    loading,
    loadFailed,
    reload: () => void reload(),
    clearFilters: () => {
      setColorFilter('all')
      setCategoryFilter('all')
      setSearchQuery('')
    },
    colorFilter,
    setColorFilter,
    categoryFilter,
    setCategoryFilter,
    searchQuery,
    setSearchQuery,
    filteredHighlights,
    selectedId,
    setSelectedId,
    activeHighlight,
    readingHighlight,
    setReadingHighlight,
    updateHighlightItem,
    deleteHighlightItem,
  }
}
