import { resolvePaywallHint, resolveSourceContentProfile } from './source-hygiene'
import type { DatabaseSync } from 'node:sqlite'
import type {
  SourceQualityGap,
  SourceQualityMetric,
  SourceQualityReport,
  SuggestedPrimaryDomain,
} from '../../src/contracts/provenance'

export function computeSourceQualityGrade(metric: Partial<SourceQualityMetric>) {
  const reasons: string[] = []
  let score = 100
  const deduct = (name: string, points: number) => {
    if (Math.round(points) > 0) {
      reasons.push(name)
      score -= Math.round(points)
    }
  }
  deduct('failures', Math.min(20, Math.max((metric.failureRate ?? 0) * 20, (metric.consecutiveFailures ?? 0) * 5)))
  deduct('latency', (metric.avgLatencyMs ?? 0) > 4000 ? 5 : 0)
  deduct('stale', metric.stale || (metric.newestItemAgeDays ?? 0) > 30 ? 20 : (metric.newestItemAgeDays ?? 0) > 7 ? 8 : 0)
  deduct('reprints', (metric.reprintRatio ?? 0) * 20)
  deduct('time', 10 * (metric.missingTimeCount ?? 0) / Math.max(1, metric.totalItems ?? 0))
  if ((metric.readabilitySamples ?? 0) >= 3) {
    deduct('readability', 15 * (1 - (metric.readabilityRate ?? 1)))
    deduct('walls', 10 * (metric.wallRate ?? 0))
  }
  const qualityGrade = score >= 80 ? 'A' : score >= 55 ? 'B' : 'C'
  return { qualityScore: Math.min(100, Math.max(0, score)), qualityGrade, qualityReasons: reasons } as const
}

const DAY_MS = 24 * 3_600_000
const STALE_AGE_DAYS = 30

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

  const unavailable = new Set<SourceQualityGap>()
  /** One group of figures failing leaves the others usable, but it is never counted as zero. */
  const optional = (gap: SourceQualityGap, read: () => void) => {
    try {
      read()
    } catch (error) {
      // Databases opened from before a column was added never had the figure.
      if (error instanceof Error && /no such column/i.test(error.message)) return
      unavailable.add(gap)
      console.warn('[source-quality] figures unavailable', gap, error instanceof Error ? error.message : 'unknown')
    }
  }

  // Without this query there is no report at all, so its failure reaches the caller.
  const sourceRows = db.prepare(`
      SELECT
        s.platform AS platform,
        COALESCE(NULLIF(s.source_label, ''), s.platform) AS source_label,
        COUNT(*) AS total_items,
        SUM(CASE WHEN sp.is_reprint = 1 THEN 1 ELSE 0 END) AS reprint_count,
        SUM(CASE WHEN sp.provenance_kind IN ('primary_clue', 'earliest_observed') THEN 1 ELSE 0 END) AS primary_clue_count,
        SUM(CASE WHEN sp.rumor_signal IN ('rumor', 'disputed', 'market_signal') THEN 1 ELSE 0 END) AS rumor_items,
        SUM(CASE WHEN sp.rumor_signal = 'confirmed' THEN 1 ELSE 0 END) AS confirmed_count,
        SUM(CASE WHEN sp.rumor_signal = 'debunked' THEN 1 ELSE 0 END) AS debunked_count,
        MAX(COALESCE(NULLIF(s.published_at, ''), s.captured_at)) AS newest_item_at
      FROM sources s
      LEFT JOIN source_provenance sp ON sp.source_id = s.id
      WHERE COALESCE(s.captured_at, s.published_at) >= ?
      GROUP BY s.platform, source_label
      ORDER BY total_items DESC, source_label ASC
    `).all(cutoffIso) as Array<Record<string, unknown>>

  const missingTimeMap = new Map<string, number>()
  optional('time', () => {
    const missingRows = db.prepare(`
      SELECT s.platform AS platform,
             COALESCE(NULLIF(s.source_label, ''), s.platform) AS source_label,
             SUM(CASE WHEN COALESCE(s.time_basis, 'unknown') = 'unknown' THEN 1 ELSE 0 END) AS missing_time_count
      FROM sources s
      WHERE COALESCE(s.captured_at, s.published_at) >= ?
      GROUP BY s.platform, source_label
    `).all(cutoffIso) as Array<Record<string, unknown>>
    for (const row of missingRows) {
      missingTimeMap.set(`${String(row.platform)}|${String(row.source_label)}`, Number(row.missing_time_count ?? 0))
    }
  })

  const healthMap = new Map<string, { board?: string; avgLatencyMs?: number; consecutiveFailures: number; lastErrorKind?: string }>()
  optional('health', () => {
    const adapterHealth = db.prepare(`
      SELECT adapter_id, avg_latency_ms, consecutive_failures, error_kind FROM source_adapters_state
    `).all() as Array<Record<string, unknown>>
    for (const row of adapterHealth) {
      healthMap.set(String(row.adapter_id), {
        avgLatencyMs: Number(row.avg_latency_ms) || undefined,
        consecutiveFailures: Number(row.consecutive_failures ?? 0),
        lastErrorKind: row.error_kind ? String(row.error_kind) : undefined,
      })
    }
    const feedHealth = db.prepare(`
      SELECT id, avg_latency_ms, COALESCE(NULLIF(title, ''), url) AS key, consecutive_failures, error_kind FROM feeds
    `).all() as Array<Record<string, unknown>>
    for (const row of feedHealth) {
      healthMap.set(String(row.key), {
        board: 'feed:' + row.id, avgLatencyMs: Number(row.avg_latency_ms) || undefined,
        consecutiveFailures: Number(row.consecutive_failures ?? 0),
        lastErrorKind: row.error_kind ? String(row.error_kind) : undefined,
      })
    }
  })

  const runFailureRateMap = new Map<string, number>()
  optional('runs', () => {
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
  })

  const samples = new Map<string, Partial<SourceQualityMetric>>()
  optional('readability', () => {
    const rows = db.prepare(`
      SELECT s.platform, COALESCE(NULLIF(s.source_label,''),s.platform) AS label, MIN(s.url) AS url,
        COUNT(ac.url) AS n, SUM(CASE WHEN ac.status='ok' AND length(trim(ac.plain_text))>0 THEN 1 ELSE 0 END) AS readable,
        SUM(CASE WHEN ac.status IN ('login_wall','paywall') THEN 1 ELSE 0 END) AS walls
      FROM sources s LEFT JOIN article_cache ac ON ac.url = s.url
      WHERE COALESCE(s.captured_at,s.published_at) >= ? GROUP BY s.platform, label
    `).all(cutoffIso)
    for (const row of rows) {
      const n = Number(row.n)
      samples.set(String(row.platform) + '|' + row.label, {
        contentProfile: resolveSourceContentProfile(String(row.platform), String(row.url), String(row.label)),
        paywallHint: resolvePaywallHint(String(row.url)), readabilitySamples: n,
        ...(n ? { readabilityRate: Number(row.readable) / n, wallRate: Number(row.walls) / n } : {}),
      })
    }
  })

  const nowMs = now.getTime()
  const sources: SourceQualityMetric[] = sourceRows.map((row) => {
    const platform = String(row.platform)
    const sourceLabel = String(row.source_label)
    const totalItems = Number(row.total_items ?? 0)
    const reprintCount = Number(row.reprint_count ?? 0)
    const primaryClueCount = Number(row.primary_clue_count ?? 0)
    const health = healthMap.get(sourceLabel) ?? healthMap.get(platform)
    const newestAt = row.newest_item_at ? Date.parse(String(row.newest_item_at)) : NaN
    const newestAgeDays = Number.isFinite(newestAt) ? Math.max(0, (nowMs - newestAt) / DAY_MS) : undefined
    const missingTimeCount = missingTimeMap.get(`${platform}|${sourceLabel}`)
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
      ...samples.get(platform + '|' + sourceLabel),
      avgLatencyMs: health?.avgLatencyMs,
      ...(unavailable.has('runs') ? {} : { failureRate: runFailureRateMap.get(health?.board ?? platform) ?? 0 }),
      consecutiveFailures: health?.consecutiveFailures ?? 0,
      lastErrorKind: health?.lastErrorKind,
      ...(newestAgeDays !== undefined ? {
        newestItemAgeDays: Math.round(newestAgeDays * 10) / 10,
        stale: newestAgeDays > STALE_AGE_DAYS,
      } : {}),
      ...(missingTimeCount !== undefined ? { missingTimeCount } : {}),
    }
  })

  const summary = { A: 0, B: 0, C: 0 }
  // A grade from partial figures would look better or worse than the source is.
  const gradable = ![...unavailable].some((gap) => gap !== 'cited')
  if (gradable) for (const metric of sources) {
    const grade = computeSourceQualityGrade(metric)
    Object.assign(metric, grade)
    summary[grade.qualityGrade]++
  }

  const suggestedPrimaryDomains: SuggestedPrimaryDomain[] = []
  optional('cited', () => {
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
  })

  return {
    ...(gradable ? { summary } : {}),
    ...(unavailable.size ? { unavailable: [...unavailable] } : {}),
    generatedAt: now.toISOString(),
    windowDays: days,
    sources,
    suggestedPrimaryDomains,
  }
}
