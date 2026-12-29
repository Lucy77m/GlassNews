import type { WebContents } from 'electron'
import { SEARCH_SCOPES, type SearchQueryInput } from '../../../src/contracts/r8'
import { asLibraryKind } from '../../../src/contracts/library-match'
import { captureDatabaseCancellation, getDatabase } from '../../backend/database'
import { libraryQueryResult, planLibraryQuery } from '../../backend/library-query'
import { searchLibraryInSlices } from '../../backend/library-search'
import { querySearchIndex } from '../../backend/search-index'

export function parsePaletteRequest(raw: unknown): SearchQueryInput {
  const payload = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const scope = SEARCH_SCOPES.find((key) => key === (payload.scope ?? 'all'))
  const timeRange = (['all', '24h', '7d', '30d'] as const).find((key) => key === (payload.timeRange ?? 'all'))
  if (!scope || !timeRange) throw new Error('Invalid search filter')
  const query = typeof payload.query === 'string' ? payload.query : ''
  const limit = typeof payload.limit === 'number' && Number.isFinite(payload.limit) ? payload.limit : undefined
  if (scope !== 'library') return { query, scope, timeRange, limit }
  const libraryKind = asLibraryKind(payload.libraryKind)
  if (payload.libraryKind !== undefined && !libraryKind) throw new Error('Invalid library filter')
  if (payload.includeAliases !== undefined && typeof payload.includeAliases !== 'boolean') throw new Error('Invalid alias filter')
  return { query, scope, timeRange, limit, libraryKind, includeAliases: payload.includeAliases !== false }
}

const latest = new WeakMap<WebContents, symbol>()

export async function queryPalette(sender: WebContents, raw: unknown, shouldCancel: () => boolean) {
  const ticket = Symbol()
  latest.set(sender, ticket)
  const input = parsePaletteRequest(raw)
  if (input.scope !== 'library') return querySearchIndex(input)

  const db = getDatabase()
  const start = Date.now()
  const cancelled = captureDatabaseCancellation(() =>
    shouldCancel() || sender.isDestroyed() || latest.get(sender) !== ticket)
  const plan = planLibraryQuery(input, new Date(start))
  const page = plan && await searchLibraryInSlices(db, plan, cancelled)
  return libraryQueryResult(input.query, page, start)
}
