import { useCallback, useEffect, useState } from 'react'
import type {
  ArticleHighlight,
  CreateHighlightInput,
  UpdateHighlightInput,
} from '@/contracts/r8'
import { normalizeReadUrl } from '@/lib/read-state-keys'
import { getPlatformAdapter } from '@/platform'

const listeners = new Set<() => void>()

export function emitHighlightsChanged(): void {
  for (const listener of listeners) {
    listener()
  }
}

export function subscribeHighlightsChanged(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useArticleHighlights(articleUrl: string) {
  const [highlights, setHighlights] = useState<ArticleHighlight[]>([])
  const [loading, setLoading] = useState(false)
  const normalizedUrl = normalizeReadUrl(articleUrl) || articleUrl.trim()

  const reload = useCallback(async () => {
    if (!normalizedUrl) {
      setHighlights([])
      return
    }
    setLoading(true)
    try {
      const adapter = getPlatformAdapter()
      const list = await adapter.highlights.list({ articleUrl })
      setHighlights(list)
    } catch {
      setHighlights([])
    } finally {
      setLoading(false)
    }
  }, [articleUrl, normalizedUrl])

  useEffect(() => {
    void reload()
    return subscribeHighlightsChanged(() => {
      void reload()
    })
  }, [reload])

  const create = useCallback(async (input: CreateHighlightInput): Promise<ArticleHighlight | null> => {
    try {
      const adapter = getPlatformAdapter()
      const created = await adapter.highlights.create(input)
      setHighlights((prev) => [created, ...prev.filter((item) => item.id !== created.id)])
      emitHighlightsChanged()
      return created
    } catch {
      return null
    }
  }, [])

  const update = useCallback(async (input: UpdateHighlightInput): Promise<ArticleHighlight | null> => {
    try {
      const adapter = getPlatformAdapter()
      const updated = await adapter.highlights.update(input)
      if (updated) {
        setHighlights((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
        emitHighlightsChanged()
      }
      return updated
    } catch {
      return null
    }
  }, [])

  const remove = useCallback(async (id: string): Promise<boolean> => {
    try {
      const adapter = getPlatformAdapter()
      const ok = await adapter.highlights.remove(id)
      if (ok) {
        setHighlights((prev) => prev.filter((item) => item.id !== id))
        emitHighlightsChanged()
      }
      return ok
    } catch {
      return false
    }
  }, [])

  return {
    highlights,
    loading,
    reload,
    create,
    update,
    remove,
  }
}

export function useHighlightsCount(): number {
  const [count, setCount] = useState(0)

  const refresh = useCallback(async () => {
    try {
      const list = await getPlatformAdapter().highlights.list({ limit: 500 })
      setCount(list.length)
    } catch {
      // ignore transient errors
    }
  }, [])

  useEffect(() => {
    void refresh()
    return subscribeHighlightsChanged(() => {
      void refresh()
    })
  }, [refresh])

  return count
}
