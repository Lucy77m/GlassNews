import { ipcMain } from 'electron'
import type { SearchScope, SearchTimeRange } from '../../src/contracts/r8'
import type { SavedSearchFilters, SavedSearchInput } from '../../src/contracts/r23'
import { getDatabase } from '../backend/database'
import {
  listSavedSearches,
  removeSavedSearch,
  saveSavedSearch,
  setSavedSearchPinned,
} from '../backend/saved-searches'
import type { MainIpcContext } from './types'

const SCOPES: readonly SearchScope[] = [
  'all',
  'topics',
  'sources',
  'articles',
  'saved',
  'highlights',
  'github',
  'debates',
]
const TIME_RANGES: readonly SearchTimeRange[] = ['all', '24h', '7d', '30d']

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function bounded(value: unknown, maxLen = 200): string {
  return String(value ?? '').trim().slice(0, maxLen)
}

function parseFilters(raw: unknown): SavedSearchFilters {
  const rec = asRecord(raw)
  const filters: SavedSearchFilters = {}
  let count = 0
  for (const [key, value] of Object.entries(rec)) {
    if (count >= 20) break
    if (!/^[a-zA-Z0-9_-]{1,40}$/.test(key)) continue
    if (typeof value === 'string') {
      filters[key] = value.slice(0, 200)
      count += 1
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      filters[key] = value
      count += 1
    } else if (typeof value === 'boolean') {
      filters[key] = value
      count += 1
    }
  }
  if (typeof filters.timeRange === 'string' && !(TIME_RANGES as readonly string[]).includes(filters.timeRange)) {
    delete filters.timeRange
  }
  return filters
}

export function parseR23SavedSearchInput(input: unknown): SavedSearchInput {
  const rec = asRecord(input)
  const id = bounded(rec.id, 64)
  const scopeRaw = bounded(rec.scope, 24)
  const scope = (SCOPES as readonly string[]).includes(scopeRaw)
    ? (scopeRaw as SearchScope)
    : 'all'
  return {
    ...(id ? { id } : {}),
    name: bounded(rec.name, 80),
    query: bounded(rec.query, 2000),
    scope,
    filters: parseFilters(rec.filters),
    ...(typeof rec.pinned === 'boolean' ? { pinned: rec.pinned } : {}),
  }
}

export function registerR23ExperienceIpc(_ctx: MainIpcContext): void {
  ipcMain.handle('r23:saved-searches-list', () => listSavedSearches(getDatabase()))

  ipcMain.handle('r23:saved-searches-save', (_event, input: unknown) =>
    saveSavedSearch(parseR23SavedSearchInput(input), getDatabase()),
  )

  ipcMain.handle('r23:saved-searches-remove', (_event, id: unknown) =>
    removeSavedSearch(bounded(id, 64), getDatabase()),
  )

  ipcMain.handle('r23:saved-searches-pin', (_event, id: unknown, pinned: unknown) =>
    setSavedSearchPinned(bounded(id, 64), pinned === true, getDatabase()),
  )
}
