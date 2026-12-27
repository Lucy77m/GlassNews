import { ipcMain } from 'electron'
import type { RumorDomain, RumorListQuery, RumorOverrideInput, RumorState } from '../../../src/contracts/provenance'
import { getDatabase } from '../../backend/database'
import { discoverFeedsForUrl } from '../../backend/feed-discovery'
import { buildTopicProvenancePacket } from '../../backend/provenance'
import { listRumorTopics, setTopicRumorOverride } from '../../backend/rumor-engine'
import { loadSourceLabelKeys } from '../../backend/source-label-keys'
import { buildSourceQualityReport } from '../../backend/source-quality'
import { asRecord } from '../../desktop-settings'
import { readStoredSettings } from '../../settings-service'
import type { MainIpcContext } from '../types'

const DOMAINS: readonly RumorDomain[] = ['tech-ai', 'finance-biz', 'society', 'ent-gossip', 'sports', 'general']
const STATES: readonly RumorState[] = ['none', 'unverified', 'confirmed', 'debunked', 'disputed', 'market_signal']

function bounded(value: unknown, maxLen = 160): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : ''
}

function sanitizeRumorListQuery(input: unknown): RumorListQuery {
  const raw = asRecord(input)
  const domain = raw.domain === 'all' || DOMAINS.includes(raw.domain as RumorDomain)
    ? (raw.domain as RumorListQuery['domain'])
    : undefined
  const rawStatus = raw.status ?? raw.state
  const status = rawStatus === 'all' || (STATES.includes(rawStatus as RumorState) && rawStatus !== 'none')
    ? (rawStatus as RumorListQuery['status'])
    : undefined
  const limit = typeof raw.limit === 'number' && Number.isFinite(raw.limit)
    ? Math.min(200, Math.max(1, Math.round(raw.limit)))
    : undefined
  const hours = typeof raw.hours === 'number' && Number.isFinite(raw.hours)
    ? Math.min(720, Math.max(1, Math.round(raw.hours)))
    : undefined
  const search = bounded(raw.search ?? raw.query, 120) || undefined
  return { domain, status, limit, hours, search }
}

function sanitizeRumorOverrideInput(input: unknown): RumorOverrideInput {
  const raw = asRecord(input)
  const topicId = bounded(raw.topicId, 160)
  const state = raw.state === null
    ? null
    : STATES.includes(raw.state as RumorState)
      ? (raw.state as RumorState)
      : null
  const note = bounded(raw.note, 240) || undefined
  return { topicId, state, note }
}

export function registerR18ProvenanceIpc(ctx: MainIpcContext): void {
  function database() {
    if (ctx.backupRestoreInFlight || ctx.isQuitting) throw new Error('Workspace is unavailable')
    return getDatabase()
  }

  ipcMain.handle('backend:get-topic-provenance', (_event, topicId: unknown) => {
    const id = bounded(topicId, 160)
    if (!id) return null
    return buildTopicProvenancePacket(database(), id)
  })

  ipcMain.handle('backend:list-rumors', (_event, input: unknown) => {
    return listRumorTopics(database(), sanitizeRumorListQuery(input))
  })

  ipcMain.handle('backend:set-rumor-override', (_event, input: unknown) => {
    const parsed = sanitizeRumorOverrideInput(input)
    if (!parsed.topicId) return { ok: false }
    const ok = setTopicRumorOverride(database(), parsed)
    return { ok }
  })

  ipcMain.handle('backend:discover-feeds', async (_event, url: unknown) => {
    const target = bounded(url, 600)
    if (!target) return { ok: false, targetUrl: '', candidates: [], error: '地址为空' }
    return discoverFeedsForUrl(target)
  })

  ipcMain.handle('backend:get-source-quality', (_event, days: unknown) => {
    const parsedDays = typeof days === 'number' && Number.isFinite(days) ? days : 30
    const db = database()
    return { ...buildSourceQualityReport(db, readStoredSettings(), { days: parsedDays }), labelKeys: loadSourceLabelKeys(db) }
  })
}
