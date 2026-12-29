import { app, dialog, ipcMain, safeStorage } from 'electron'
import { writeAtomicFile } from '../../atomic-file'
import { buildDiagnosticBundle } from '../../diagnostic-bundle'
import { runDbDiagnostics } from '../../backend/db-diagnostics'
import { SEARCH_SCOPES, type SearchScope, type SearchTimeRange } from '../../../src/contracts/r8'
import type {
  LocalDocImportInput,
  ReadingHistoryQuery,
  RecordReadingHistoryInput,
  SavedSearchFilters,
  SavedSearchInput,
} from '../../../src/contracts/r23'
import {
  listRecentAudioPlaybackStates,
  removeAudioPlaybackState,
} from '../../backend/audio-resume'
import { getDatabase, getDatabasePath } from '../../backend/database'
import {
  getLocalDoc,
  importLocalDocAsync,
  listLocalDocs,
  removeLocalDoc,
} from '../../backend/local-doc-importer'
import { parsePdfIsolated } from './pdf-import'
import {
  clearReadingHistory,
  listReadingHistory,
  recordReadingHistory,
  removeReadingHistoryEntry,
} from '../../backend/reading-history'
import {
  listSavedSearches,
  removeSavedSearch,
  saveSavedSearch,
  setSavedSearchPinned,
} from '../../backend/saved-searches'
import {
  exportSingleArticlePdf,
  normalizeSingleArticlePdfInput,
} from '../../backend/single-article-exporter'
import { getDeepLinkRuntime, getDefaultDeepLinkStatus } from '../../deep-link-service'
import { buildEntityProfile } from '../../backend/entity-profile'
import {
  listRelatedTopicsForRepo,
  listTrackedReleaseHighlights,
} from '../../backend/github-topic-links'
import {
  listTopicCurationOverrides,
  mergeTopics,
  revertTopicCuration,
  splitTopicSource,
} from '../../backend/topic-curation'
import { updateMetrics } from '../../backend/topic-store'
import { readStoredSettings, writeStoredSettings } from '../../settings-service'
import type { MainIpcContext } from '../types'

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
  const scope = (SEARCH_SCOPES as readonly string[]).includes(scopeRaw)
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

export function parseLocalDocImportInput(input: unknown): LocalDocImportInput {
  const rec = asRecord(input)
  const encoding = rec.encoding === 'base64' ? 'base64' : rec.encoding === 'utf8' ? 'utf8' : undefined
  const sourceUrl = bounded(rec.sourceUrl, 2048)
  const author = bounded(rec.author, 160)
  const publishedAt = bounded(rec.publishedAt, 80)
  const clipOrigin = bounded(rec.clipOrigin, 40)
  return {
    fileName: bounded(rec.fileName, 260),
    content: typeof rec.content === 'string' ? rec.content : '',
    ...(encoding ? { encoding } : {}),
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(author ? { author } : {}),
    ...(publishedAt ? { publishedAt } : {}),
    ...(clipOrigin ? { clipOrigin } : {}),
  }
}

export function parseReadingHistoryInput(input: unknown): RecordReadingHistoryInput {
  const rec = asRecord(input)
  const ratio = Number(rec.progressRatio)
  return {
    url: bounded(rec.url, 2048),
    title: bounded(rec.title, 300),
    platform: bounded(rec.platform, 64) || 'manual',
    ...(rec.sourceLabel ? { sourceLabel: bounded(rec.sourceLabel, 80) } : {}),
    ...(rec.topicId ? { topicId: bounded(rec.topicId, 80) } : {}),
    ...(Number.isFinite(ratio) ? { progressRatio: ratio } : {}),
    ...(typeof rec.countVisit === 'boolean' ? { countVisit: rec.countVisit } : {}),
  }
}

export function parseReadingHistoryQuery(input: unknown): ReadingHistoryQuery {
  const rec = asRecord(input)
  const query: ReadingHistoryQuery = {}
  if (typeof rec.query === 'string' && rec.query.trim()) query.query = bounded(rec.query, 200)
  const limit = Number(rec.limit)
  if (Number.isFinite(limit)) query.limit = limit
  const offset = Number(rec.offset)
  if (Number.isFinite(offset)) query.offset = offset
  return query
}

export function registerR23ExperienceIpc(ctx: MainIpcContext): void {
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

  ipcMain.handle('r23:deep-link-status', () => {
    const runtime = getDeepLinkRuntime()
    if (runtime) return runtime.getStatus()
    return getDefaultDeepLinkStatus(readStoredSettings())
  })

  ipcMain.handle('r23:deep-link-set-enabled', async (_event, enabled: unknown) => {
    const next = enabled === true
    const current = asRecord(readStoredSettings())
    const desktop = asRecord(current.desktop)
    const updated = { ...current, desktop: { ...desktop, enableProtocolHandler: next } }
    await writeStoredSettings(updated)
    const runtime = getDeepLinkRuntime()
    if (runtime) return runtime.configureRegistration(updated)
    return getDefaultDeepLinkStatus(updated)
  })

  ipcMain.handle('r23:deep-link-consume-pending', () => {
    const runtime = getDeepLinkRuntime()
    return runtime ? runtime.consumePending() : []
  })

  ipcMain.handle('r23:local-docs-import', async (event, input: unknown) =>
    importLocalDocAsync(parseLocalDocImportInput(input), getDatabase(), {
      parsePdf: (buffer) => parsePdfIsolated(buffer, event.sender),
    }),
  )

  ipcMain.handle('r23:local-docs-list', () => listLocalDocs(getDatabase()))

  ipcMain.handle('r23:local-docs-get', (_event, id: unknown) =>
    getLocalDoc(bounded(id, 160), getDatabase()),
  )

  ipcMain.handle('r23:local-docs-remove', (_event, id: unknown) =>
    removeLocalDoc(bounded(id, 160), getDatabase()),
  )

  ipcMain.handle('r23:reading-history-record', (_event, input: unknown) => {
    const settings = asRecord(readStoredSettings())
    const reading = asRecord(settings.reading)
    if (reading.recordHistory === false) {
      return { ok: false, error: 'reading_history_disabled' }
    }
    return recordReadingHistory(parseReadingHistoryInput(input), getDatabase())
  })

  ipcMain.handle('r23:reading-history-list', (_event, query: unknown) =>
    listReadingHistory(parseReadingHistoryQuery(query), getDatabase()),
  )

  ipcMain.handle('r23:reading-history-remove', (_event, url: unknown) =>
    removeReadingHistoryEntry(bounded(url, 2048), getDatabase()),
  )

  ipcMain.handle('r23:reading-history-clear', () => clearReadingHistory(getDatabase()))

  ipcMain.handle('r23:audio-recent-states', (_event, options: unknown) => {
    const rec = asRecord(options)
    const kind =
      rec.kind === 'podcast' || rec.kind === 'article' || rec.kind === 'all'
        ? rec.kind
        : 'all'
    return listRecentAudioPlaybackStates({ kind, limit: Number(rec.limit) || 8 }, getDatabase())
  })

  ipcMain.handle('r23:audio-remove-state', (_event, audioUrl: unknown) =>
    removeAudioPlaybackState(bounded(audioUrl, 1024), getDatabase()),
  )

  ipcMain.handle('r23:article-export-pdf', async (_event, input: unknown) => {
    const normalized = normalizeSingleArticlePdfInput(input)
    const options = {
      title: '导出纯净 PDF',
      defaultPath: `glassnews-article-${new Date().toISOString().slice(0, 10)}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    }
    const result = ctx.mainWindow
      ? await dialog.showSaveDialog(ctx.mainWindow, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) {
      return { ok: false, error: 'canceled' }
    }
    // 渲染进程传入的 filePath 一律忽略：只能写入原生保存对话框选定的路径。
    return exportSingleArticlePdf({ ...normalized, filePath: result.filePath })
  })

  ipcMain.handle('r23:entity-profile', (_event, input: unknown) => {
    const rec = asRecord(input)
    const days = rec.days === 7 ? 7 : 30
    return buildEntityProfile({ entity: bounded(rec.entity, 120), days }, getDatabase())
  })

  ipcMain.handle('r23:curation-list', () => listTopicCurationOverrides(getDatabase()))

  ipcMain.handle('r23:curation-merge', (_event, input: unknown) => {
    const rec = asRecord(input)
    const result = mergeTopics(getDatabase(), {
      sourceTopicId: bounded(rec.sourceTopicId, 120),
      targetTopicId: bounded(rec.targetTopicId, 120),
      ...(rec.reason ? { reason: bounded(rec.reason, 300) } : {}),
    })
    if (result.ok && result.topicId) {
      try { updateMetrics(result.topicId) } catch { /* ignore metrics failure */ }
    }
    return result
  })

  ipcMain.handle('r23:curation-split', (_event, input: unknown) => {
    const rec = asRecord(input)
    const result = splitTopicSource(getDatabase(), {
      topicId: bounded(rec.topicId, 120),
      sourceId: bounded(rec.sourceId, 120),
      ...(rec.newHeadline ? { newHeadline: bounded(rec.newHeadline, 300) } : {}),
    })
    if (result.ok) {
      try {
        if (result.createdTopicId) updateMetrics(result.createdTopicId)
        updateMetrics(bounded(rec.topicId, 120))
      } catch { /* ignore metrics failure */ }
    }
    return result
  })

  ipcMain.handle('r23:curation-revert', (_event, id: unknown) => {
    const result = revertTopicCuration(getDatabase(), bounded(id, 120))
    if (result.ok && result.override) {
      try {
        updateMetrics(result.override.fromTopicId)
        updateMetrics(result.override.toTopicId)
      } catch { /* ignore metrics failure */ }
    }
    return result
  })

  ipcMain.handle('r23:github-release-highlights', () => listTrackedReleaseHighlights(getDatabase()))

  ipcMain.handle('r23:github-related-topics', (_event, key: unknown) =>
    listRelatedTopicsForRepo(bounded(key, 160), getDatabase()),
  )

  ipcMain.handle('r23:diagnostics-export-bundle', async () => {
    let safeStorageAvailable = false
    try {
      safeStorageAvailable = safeStorage.isEncryptionAvailable()
    } catch {
      safeStorageAvailable = false
    }
    const db = getDatabase()
    let dbReport: unknown = null
    try {
      dbReport = runDbDiagnostics(db, { dbPath: getDatabasePath() })
    } catch {
      dbReport = null
    }
    const settings = asRecord(readStoredSettings())
    const appearance = asRecord(settings.appearance)
    const sources = asRecord(settings.sources)
    const motion = asRecord(settings.motion)
    const backup = asRecord(asRecord(settings.backup).autoBackup)
    const bundle = buildDiagnosticBundle({
      appVersion: app.getVersion(),
      platform: process.platform,
      electronVersion: process.versions.electron,
      chromeVersion: process.versions.chrome,
      safeStorageAvailable,
      storageBackend: 'electron-ipc',
      glassProbe: null,
      settings: {
        language: typeof appearance.language === 'string' ? appearance.language : undefined,
        paperTheme: typeof appearance.paperTheme === 'string' ? appearance.paperTheme : undefined,
        networkMode: typeof sources.networkMode === 'string' ? sources.networkMode : undefined,
        motion: typeof motion.mode === 'string' ? motion.mode : undefined,
        fontScale: typeof appearance.fontScale === 'number' ? appearance.fontScale : undefined,
        density: typeof appearance.density === 'string' ? appearance.density : undefined,
        autoBackup: { enabled: backup.enabled === true, cadence: String(backup.cadence ?? 'daily') },
      },
      dbReport,
    })
    const options = {
      title: '导出脱敏诊断包',
      defaultPath: `glassnews-diagnostics-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [
        { name: 'JSON', extensions: ['json'] },
        { name: 'Markdown', extensions: ['md'] },
      ],
    }
    const result = ctx.mainWindow
      ? await dialog.showSaveDialog(ctx.mainWindow, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { ok: false, error: 'canceled' }
    const filePath = result.filePath
    const isMarkdown = filePath.toLowerCase().endsWith('.md')
    try {
      await writeAtomicFile(filePath, () => (isMarkdown ? bundle.markdown : bundle.json))
      return { ok: true, filePath }
    } catch {
      return { ok: false, error: 'write_failed' }
    }
  })
}
