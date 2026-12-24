import { ipcMain } from 'electron'
import type { PersonalTrack, ProgressQuery } from '../../src/contracts/progress'
import { getDatabase } from '../backend/database'
import { acknowledgeProgress, getProgressEvidence, getTrendSeries, listCatchUp, listExcludedTopics, progressScope, trackOverview } from '../backend/progress'
import { asRecord } from '../desktop-settings'
import { readStoredSettings } from '../settings-service'
import type { MainIpcContext } from './types'

function bounded(value: unknown, size = 120): string {
  return typeof value === 'string' ? value.trim().slice(0, size) : ''
}

const categories = ['all', 'ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports']

function category(value: unknown): PersonalTrack['category'] {
  return categories.includes(value as string) ? value as PersonalTrack['category'] : undefined
}

function sanitizeTrack(value: unknown): PersonalTrack | undefined {
  const row = asRecord(value)
  const id = bounded(row.id)
  if (!id) return undefined
  return {
    id, name: bounded(row.name), category: category(row.category),
    keyword: bounded(row.keyword), excludeKeyword: bounded(row.excludeKeyword),
    ruleId: bounded(row.ruleId), customTopicId: bounded(row.customTopicId),
  }
}

function safeVersion(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined
}

function sanitizeQuery(input: unknown): ProgressQuery {
  const raw = asRecord(input)
  return { category: category(raw.category), track: sanitizeTrack(raw.track), before: safeVersion(raw.before), excludedOnly: raw.excludedOnly === true, days: raw.days === 30 ? 30 : 7 }
}

export function registerProgressIpc(ctx: MainIpcContext): void {
  function database() {
    if (ctx.isQuitting) throw new Error('Workspace is unavailable')
    return writableDatabase()
  }
  /** The window hands over its last marks while quitting; the database closes only after every window has. */
  function writableDatabase() {
    if (ctx.backupRestoreInFlight) throw new Error('Workspace is unavailable')
    return getDatabase()
  }
  ipcMain.handle('backend:list-catch-up', (_event, input: unknown) => {
    const query = sanitizeQuery(input)
    const db = database()
    const scope = progressScope(readStoredSettings(), query, query.excludedOnly, db)
    return query.excludedOnly ? listExcludedTopics(db, scope, query.before) : listCatchUp(db, scope, query.before)
  })
  ipcMain.handle('backend:acknowledge-progress', (_event, input: unknown) => {
    const receipts = Array.isArray(input) ? input.slice(0, 50).flatMap((item) => {
      const row = asRecord(item)
      const topicId = bounded(row.topicId)
      const version = safeVersion(row.version)
      return topicId && version ? [{ topicId, version }] : []
    }) : []
    acknowledgeProgress(writableDatabase(), receipts)
  })
  ipcMain.handle('backend:get-progress-evidence', (_event, topicId: unknown) =>
    getProgressEvidence(database(), bounded(topicId), progressScope(readStoredSettings(), {}, true)))
  ipcMain.handle('backend:get-trend-series', (_event, input: unknown) => {
    const query = sanitizeQuery(input)
    const settings = readStoredSettings()
    return getTrendSeries(database(), progressScope(settings, query), query.days ?? 7,
      asRecord(asRecord(settings).sources).networkMode === 'global')
  })
  ipcMain.handle('backend:get-track-overview', (_event, input: unknown) =>
    trackOverview(database(), readStoredSettings(), Array.isArray(input)
      ? input.slice(0, 12).flatMap((raw) => sanitizeTrack(raw) ?? []) : []))
  ipcMain.handle('backend:set-evidence-exclusion', (_event, topic: unknown, source: unknown, excluded: unknown) => {
    const db = database()
    const topicId = bounded(topic)
    const sourceId = bounded(source)
    if (excluded === true) {
      db.prepare(`INSERT OR IGNORE INTO evidence_exclusions
        SELECT topic_id, source_id FROM topic_sources WHERE topic_id = ? AND source_id = ?`).run(topicId, sourceId)
    } else if (excluded === false) {
      db.prepare('DELETE FROM evidence_exclusions WHERE topic_id = ? AND source_id = ?').run(topicId, sourceId)
    }
  })
}

