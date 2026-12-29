import type { SearchQueryInput, SearchQueryResult } from '../../src/contracts/r8'
import { asLibraryKind } from '../../src/contracts/library-match'
import type { LibraryPage, LibrarySearchOptions } from './library-search'
import { parseLibraryOperators, resolveOperatorCutoff } from './search-operators'

export function planLibraryQuery(input: SearchQueryInput, now: Date): LibrarySearchOptions | null {
  const raw = input.query.trim()
  // Never silently truncate a condition or a late scope modifier.
  if (raw.length > 2000 || raw.split(/\s+/).length > 24) throw new Error('Library query too long')
  const parsed = parseLibraryOperators(raw)
  if (!parsed) return null
  const { tokens, operators } = parsed
  const kind = asLibraryKind(input.libraryKind)
  if (input.libraryKind !== undefined && !kind) throw new Error('Unknown library kind')
  return {
    mode: 'search', tokens, operators, kind,
    aliases: input.includeAliases !== false,
    cutoff: resolveOperatorCutoff(input.timeRange, operators.since, now),
    limit: input.limit ?? 24,
  }
}

export function libraryQueryResult(query: string, page: LibraryPage | null, startMs: number): SearchQueryResult {
  if (!page) return {
    query: query.trim(), mode: 'library', invalidLibraryFilters: true,
    tookMs: Date.now() - startMs, totalIndexed: 0, totalMatched: 0, hits: [],
  }
  return {
    query: query.trim(),
    mode: 'library',
    totalIndexed: page.total,
    totalMatched: page.matched,
    tookMs: Date.now() - startMs,
    hits: page.hits.map((hit) => ({
      docId: `${hit.kind}:${hit.id}`, kind: hit.kind, entityId: hit.id,
      title: hit.title, snippet: hit.snippet, libraryMatches: hit.matches, score: hit.score,
      ...(hit.url ? { url: hit.url } : {}),
      ...(hit.sourceLabel ? { sourceLabel: hit.sourceLabel } : {}),
      ...(hit.platform ? { platform: hit.platform } : {}),
      ...(hit.publishedAt ? { publishedAt: hit.publishedAt } : {}),
    })),
  }
}
