import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { SearchScope } from '../../src/contracts/r8'
import type {
  SavedSearch,
  SavedSearchFilters,
  SavedSearchInput,
  SavedSearchMutationResult,
} from '../../src/contracts/r23'
import { getDatabase, type DbRow } from './database'

const VALID_SCOPES: readonly SearchScope[] = [
  'all',
  'topics',
  'sources',
  'articles',
  'saved',
  'highlights',
  'github',
  'debates',
]

function asScope(raw: unknown): SearchScope {
  return typeof raw === 'string' && (VALID_SCOPES as readonly string[]).includes(raw)
    ? (raw as SearchScope)
    : 'all'
}

function parseFilters(raw: unknown): SavedSearchFilters {
  if (typeof raw !== 'string' || !raw.trim()) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed as SavedSearchFilters
  } catch {
    return {}
  }
}

function mapRow(row: DbRow): SavedSearch {
  return {
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    query: String(row.query ?? ''),
    scope: asScope(row.scope),
    filters: parseFilters(row.filters_json),
    pinned: Number(row.pinned ?? 0) === 1,
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  }
}

export function listSavedSearches(db: DatabaseSync = getDatabase()): SavedSearch[] {
  const rows = db
    .prepare(
      `SELECT id, name, query, scope, filters_json, pinned, created_at, updated_at
       FROM saved_searches
       ORDER BY pinned DESC, updated_at DESC, created_at DESC`,
    )
    .all() as DbRow[]
  return rows.map(mapRow)
}

export function getSavedSearch(
  db: DatabaseSync = getDatabase(),
  id?: string,
): SavedSearch | null {
  if (!id) return null
  const row = db
    .prepare(
      `SELECT id, name, query, scope, filters_json, pinned, created_at, updated_at
       FROM saved_searches WHERE id = ?`,
    )
    .get(id) as DbRow | undefined
  return row ? mapRow(row) : null
}

export function saveSavedSearch(
  input: SavedSearchInput,
  db: DatabaseSync = getDatabase(),
  nowIso: string = new Date().toISOString(),
): SavedSearchMutationResult {
  const name = String(input?.name ?? '').trim().slice(0, 80)
  const query = String(input?.query ?? '').trim().slice(0, 2000)
  if (!name) return { ok: false, error: 'name is required' }
  if (!query) return { ok: false, error: 'query is required' }
  const scope = asScope(input?.scope)
  const rawFilters = input?.filters && typeof input.filters === 'object' && !Array.isArray(input.filters)
    ? input.filters
    : {}
  let filtersJson = '{}'
  try {
    const serialized = JSON.stringify(rawFilters)
    if (serialized.length <= 8_000) filtersJson = serialized
  } catch {
    filtersJson = '{}'
  }
  const existingId = typeof input?.id === 'string' && input.id.trim()
    ? input.id.trim().slice(0, 64)
    : null
  const existing = getSavedSearch(db, existingId ?? undefined)
  const id = existing?.id ?? existingId ?? `saved-${randomUUID()}`
  const createdAt = existing?.createdAt ?? nowIso
  const pinned = typeof input?.pinned === 'boolean'
    ? (input.pinned ? 1 : 0)
    : existing
      ? (existing.pinned ? 1 : 0)
      : 0

  db.prepare(
    `INSERT INTO saved_searches (id, name, query, scope, filters_json, pinned, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       query = excluded.query,
       scope = excluded.scope,
       filters_json = excluded.filters_json,
       pinned = excluded.pinned,
       updated_at = excluded.updated_at`,
  ).run(id, name, query, scope, filtersJson, pinned, createdAt, nowIso)

  const saved = getSavedSearch(db, id)
  return saved ? { ok: true, item: saved } : { ok: false, error: 'failed to persist saved search' }
}

export function removeSavedSearch(
  id: string,
  db: DatabaseSync = getDatabase(),
): { ok: boolean } {
  const trimmed = String(id ?? '').trim()
  if (!trimmed) return { ok: false }
  const result = db.prepare('DELETE FROM saved_searches WHERE id = ?').run(trimmed)
  return { ok: Number(result.changes ?? 0) > 0 }
}

export function setSavedSearchPinned(
  id: string,
  pinned: boolean,
  db: DatabaseSync = getDatabase(),
  nowIso: string = new Date().toISOString(),
): { ok: boolean } {
  const trimmed = String(id ?? '').trim()
  if (!trimmed) return { ok: false }
  const result = db
    .prepare('UPDATE saved_searches SET pinned = ?, updated_at = ? WHERE id = ?')
    .run(pinned ? 1 : 0, nowIso, trimmed)
  return { ok: Number(result.changes ?? 0) > 0 }
}
