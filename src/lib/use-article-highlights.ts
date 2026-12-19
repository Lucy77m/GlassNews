import { useRequestScope } from '@/lib/use-request-scope'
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

  const requests = useRequestScope(normalizedUrl)
  const reload = useCallback(async () => {
    const current = requests.begin()
    if (!normalizedUrl) {
      setLoading(false)
      setHighlights([])
      return
    }
    setLoading(true)
    try {
      const adapter = getPlatformAdapter()
      const list = await adapter.highlights.list({ articleUrl })
      if (!current()) return
      setHighlights(list)
    } catch {
      if (!current()) return
      setHighlights([])
    } finally {
      requests.finish(setLoading, current)
    }
  }, [requests, articleUrl, normalizedUrl])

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
      if (requests.active()) setHighlights((prev) => [created, ...prev.filter((item) => item.id !== created.id)])
      emitHighlightsChanged()
      return created
    } catch {
      return null
    }
  }, [requests])

  const update = useCallback(async (input: UpdateHighlightInput): Promise<ArticleHighlight | null> => {
    try {
      const adapter = getPlatformAdapter()
      const updated = await adapter.highlights.update(input)
      if (updated) {
        if (requests.active()) setHighlights((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
        emitHighlightsChanged()
      }
      return updated
    } catch {
      return null
    }
  }, [requests])

  const remove = useCallback(async (id: string): Promise<boolean> => {
    try {
      const adapter = getPlatformAdapter()
      const ok = await adapter.highlights.remove(id)
      if (ok) {
        if (requests.active()) setHighlights((prev) => prev.filter((item) => item.id !== id))
        emitHighlightsChanged()
      }
      return ok
    } catch {
      return false
    }
  }, [requests])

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

  const requests = useRequestScope()
  const refresh = useCallback(async () => {
    const current = requests.begin()
    try {
      const list = await getPlatformAdapter().highlights.list({ limit: 500 })
      if (current()) setCount(list.length)
    } catch {
      // ignore transient errors
    }
  }, [requests])

  useEffect(() => {
    void refresh()
    return subscribeHighlightsChanged(() => {
      void refresh()
    })
  }, [refresh])

  return count
}
