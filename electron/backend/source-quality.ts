import type { DatabaseSync } from 'node:sqlite'
import type {
  SourceQualityMetric,
  SourceQualityReport,
  SuggestedPrimaryDomain,
} from '../../src/contracts/provenance'

const DAY_MS = 24 * 3_600_000

function safeHostname(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return null
  }
}

function readSubscribedDomainSet(db: DatabaseSync, settings: unknown): Set<string> {
  const domains = new Set<string>()
  const addUrl = (raw: unknown) => {
    if (typeof raw !== 'string') return
    const host = safeHostname(raw)
    if (host) domains.add(host)
  }

  try {
    const feedRows = db.prepare('SELECT url FROM feeds').all() as Array<{ url?: string }>
    for (const row of feedRows) addUrl(row.url)
  } catch {
    // minimal schema
  }

  if (settings && typeof settings === 'object') {
    const src = (settings as {
      sources?: {
        customRssUrls?: unknown[]
        cnRssPresets?: Array<{ url?: string }>
        globalRssPresets?: Array<{ url?: string }>
      }
    }).sources
    for (const u of src?.customRssUrls ?? []) addUrl(u)
    for (const p of src?.cnRssPresets ?? []) addUrl(p?.url)
    for (const p of src?.globalRssPresets ?? []) addUrl(p?.url)
  }
  return domains
}

export interface SourceQualityQuery {
  days?: number
}

/**
 * 基于本地 SQLite 近 N 天统计构建信息源质量面板数据（纯本地聚合、零网络请求）。
 */
export function buildSourceQualityReport(
  db: DatabaseSync,
  settings: unknown = {},
  query: SourceQualityQuery = {},
  now = new Date(),
): SourceQualityReport {
  const days = Math.min(90, Math.max(1, Math.round(query.days ?? 30)))
  const cutoffIso = new Date(now.getTime() - days * DAY_MS).toISOString()
  const subscribedDomains = readSubscribedDomainSet(db, settings)

  let sourceRows: Array<Record<string, unknown>> = []
  try {
    sourceRows = db.prepare(`
      SELECT
        s.platform AS platform,
        COALESCE(NULLIF(s.source_label, ''), s.platform) AS source_label,
        COUNT(*) AS total_items,
        SUM(CASE WHEN sp.is_reprint = 1 THEN 1 ELSE 0 END) AS reprint_count,
        SUM(CASE WHEN sp.provenance_kind IN ('primary_clue', 'earliest_observed') THEN 1 ELSE 0 END) AS primary_clue_count,
        SUM(CASE WHEN sp.rumor_signal IN ('rumor', 'disputed', 'market_signal') THEN 1 ELSE 0 END) AS rumor_items,
        SUM(CASE WHEN sp.rumor_signal = 'confirmed' THEN 1 ELSE 0 END) AS confirmed_count,
        SUM(CASE WHEN sp.rumor_signal = 'debunked' THEN 1 ELSE 0 END) AS debunked_count
      FROM sources s
      LEFT JOIN source_provenance sp ON sp.source_id = s.id
      WHERE COALESCE(s.captured_at, s.published_at) >= ?
      GROUP BY s.platform, source_label
      ORDER BY total_items DESC, source_label ASC
    `).all(cutoffIso) as Array<Record<string, unknown>>
  } catch {
    sourceRows = []
  }

  const healthMap = new Map<string, { consecutiveFailures: number; lastErrorKind?: string }>()
  try {
    const adapterHealth = db.prepare(`
      SELECT adapter_id, consecutive_failures, last_error_kind FROM source_adapters_state
    `).all() as Array<Record<string, unknown>>
    for (const row of adapterHealth) {
      healthMap.set(String(row.adapter_id), {
        consecutiveFailures: Number(row.consecutive_failures ?? 0),
        lastErrorKind: row.last_error_kind ? String(row.last_error_kind) : undefined,
      })
    }
  } catch {
    // ignore
  }
  try {
    const feedHealth = db.prepare(`
      SELECT COALESCE(NULLIF(title, ''), url) AS key, consecutive_failures, last_error_kind FROM feeds
    `).all() as Array<Record<string, unknown>>
    for (const row of feedHealth) {
      healthMap.set(String(row.key), {
        consecutiveFailures: Number(row.consecutive_failures ?? 0),
        lastErrorKind: row.last_error_kind ? String(row.last_error_kind) : undefined,
      })
    }
  } catch {
    // ignore
  }

  const runFailureRateMap = new Map<string, number>()
  try {
    const runRows = db.prepare(`
      SELECT board,
        COUNT(*) AS total_runs,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_runs
      FROM observation_runs
      WHERE observed_at >= ?
      GROUP BY board
    `).all(cutoffIso) as Array<Record<string, unknown>>
    for (const row of runRows) {
      const total = Number(row.total_runs ?? 0)
      const failed = Number(row.failed_runs ?? 0)
      if (total > 0) runFailureRateMap.set(String(row.board), Number((failed / total).toFixed(4)))
    }
  } catch {
    // ignore
  }

  const sources: SourceQualityMetric[] = sourceRows.map((row) => {
    const platform = String(row.platform)
    const sourceLabel = String(row.source_label)
    const totalItems = Number(row.total_items ?? 0)
    const reprintCount = Number(row.reprint_count ?? 0)
    const primaryClueCount = Number(row.primary_clue_count ?? 0)
    const health = healthMap.get(sourceLabel) ?? healthMap.get(platform)
    return {
      platform,
      sourceLabel,
      totalItems,
      reprintCount,
      reprintRatio: totalItems > 0 ? Number((reprintCount / totalItems).toFixed(4)) : 0,
      primaryClueCount,
      primaryClueRatio: totalItems > 0 ? Number((primaryClueCount / totalItems).toFixed(4)) : 0,
      rumorItems: Number(row.rumor_items ?? 0),
      confirmedCount: Number(row.confirmed_count ?? 0),
      debunkedCount: Number(row.debunked_count ?? 0),
      failureRate: runFailureRateMap.get(platform) ?? 0,
      consecutiveFailures: health?.consecutiveFailures ?? 0,
      lastErrorKind: health?.lastErrorKind,
    }
  })

  const suggestedPrimaryDomains: SuggestedPrimaryDomain[] = []
  try {
    const citedRows = db.prepare(`
      SELECT sp.cited_domain AS domain,
             COUNT(*) AS cited_count,
             GROUP_CONCAT(DISTINCT COALESCE(sp.cited_outlet, '')) AS outlets,
             MAX(s.url) AS sample_url
      FROM source_provenance sp
      JOIN sources s ON s.id = sp.source_id
      WHERE sp.cited_domain IS NOT NULL AND sp.cited_domain <> ''
        AND COALESCE(s.captured_at, s.published_at) >= ?
      GROUP BY sp.cited_domain
      ORDER BY cited_count DESC, sp.cited_domain ASC
      LIMIT 30
    `).all(cutoffIso) as Array<Record<string, unknown>>
    for (const row of citedRows) {
      const domain = String(row.domain).toLowerCase().replace(/^www\./, '')
      if (!domain || subscribedDomains.has(domain)) continue
      const sampleOutlets = String(row.outlets ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 3)
      suggestedPrimaryDomains.push({
        domain,
        citedCount: Number(row.cited_count ?? 0),
        sampleOutlets,
        sampleUrl: row.sample_url ? String(row.sample_url) : undefined,
      })
      if (suggestedPrimaryDomains.length >= 10) break
    }
  } catch {
    // minimal schema
  }

  return {
    generatedAt: now.toISOString(),
    windowDays: days,
    sources,
    suggestedPrimaryDomains,
  }
}
