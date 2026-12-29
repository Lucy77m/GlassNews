import { useEffect, useMemo, useState } from 'react'
import type { LibraryFiltersInput } from '@/contracts/library-match'
import type { SearchHit, SearchQueryResult, SearchScope, SearchTimeRange } from '@/contracts/r8'
import { getPlatformAdapter } from '@/platform'

type Request = LibraryFiltersInput & { query: string; scope: SearchScope; timeRange: SearchTimeRange }
type Response = { request: Request; result: SearchQueryResult | null }

async function search(request: Request, signal: AbortSignal): Promise<SearchQueryResult> {
  const adapter = getPlatformAdapter()
  const result = await adapter.search.query({ ...request, limit: 24 })
  // The legacy backend cannot apply scope/time restrictions. Never broaden
  // an explicit filter or issue an extra query for a superseded request.
  if (signal.aborted || result.hits.length || result.totalIndexed ||
      request.scope !== 'all' || request.timeRange !== 'all') return result

  const fallback = await adapter.backend.searchLocal({ query: request.query, limit: 12 })
  const hits = fallback.map<SearchHit>((hit, score) => ({
    docId: `${hit.kind}:${hit.id}`,
    kind: hit.kind === 'topic' ? 'topic' : hit.kind === 'article' ? 'article' : 'source',
    entityId: hit.kind === 'topic' ? (hit.topicId ?? hit.id) : hit.id,
    topicId: hit.topicId,
    title: hit.title,
    snippet: hit.snippet,
    platform: hit.platform,
    sourceLabel: hit.sourceLabel,
    url: hit.url,
    score,
  }))
  return { ...result, mode: hits.length ? 'like' : 'empty', hits, totalIndexed: hits.length }
}

export function usePaletteSearch(query: string, scope: SearchScope, timeRange: SearchTimeRange, library: LibraryFiltersInput = {}) {
  const trimmed = query.trim()
  const [attempt, setAttempt] = useState(0)
  const [response, setResponse] = useState<Response | null>(null)
  const { includeAliases, libraryKind } = library
  const tooLong = scope === 'library' && (trimmed.length > 2000 || trimmed.split(/\s+/).length > 24)
  const request = useMemo(() => trimmed && !tooLong ? {
    query: trimmed, scope, timeRange,
    ...(scope === 'library' ? { includeAliases, libraryKind } : {}),
  } : null, [trimmed, scope, timeRange, includeAliases, libraryKind, tooLong, attempt])

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      const result = await search(request, controller.signal).catch(() => null)
      if (!controller.signal.aborted) setResponse({ request, result })
    }, 100)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [request])

  // Invalidate synchronously (before effects run), including A → B → A.
  const current = response?.request === request ? response : null
  return {
    searchResult: current?.result ?? null,
    tooLong,
    searchingLocal: request !== null && !current,
    searchFailed: current?.result === null,
    retry: () => setAttempt((previous) => previous + 1),
  }
}
