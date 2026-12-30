import { withoutMergedTopics } from '../../backend/merged-topics'
import { getObservedRadar } from '../../backend/observed-radar'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { SourceProxyMode } from '../../../src/contracts/source-routing'
import type { TopicCategory } from '../../../src/contracts/glassnews'
import type { AgentApiSettings } from '../../../src/contracts/agent'
import { AGENT_MCP_SERVER_VERSION, DEFAULT_AGENT_PORT } from '../../../src/contracts/agent'
import type { TranslationTargetLang } from '../../../src/contracts/translation'
import { isTranslationTargetLang } from '../../../src/contracts/translation'
import type { FreeTranslationRequest, FreeTranslationRunResult } from '../../free-translation'
import { runFreeDirectTranslation } from '../../free-translation'
import type { FetchLike } from '../../backend/net-client'
import { getBurstRadarSnapshot, getTopicSpreadTimeline } from '../../backend/lifecycle'
import type { BurstRadarSnapshot } from '../../../src/contracts/lifecycle'
import { sanitizeAutomationSettings } from '../../../src/contracts/automation-settings'
import { SOURCE_PACKS, isPackSourceDisabled, listPackSourceIds } from '../../../src/contracts/desktop-source-packs'
import { AGENT_WEBHOOK_PUSH_COOLDOWN_MS, validateAgentWebhookDigestArgs } from '../../../src/contracts/webhook-push'
import { redactSensitivePayload, redactSensitiveText } from '../redaction'
import { MCP_RESOURCE_MAP, getMcpPromptDefinition, getMcpToolDefinition, type McpPromptDefinition } from '../tools-registry'
import { buildTopicProvenancePacket, RUMOR_NEUTRAL_DISCLAIMER } from '../../backend/provenance'
import { listRumorTopics } from '../../backend/rumor-engine'
import { buildSourceQualityReport } from '../../backend/source-quality'
import { buildDossierPacket, buildDossierPacketForTopic, listDossiers } from '../../backend/dossier-store'
import { buildCreatorBrief, buildResearchBrief } from '../../../src/lib/creator-briefs'
import { buildCitationExport } from '../../../src/lib/citation-export'
import type { CitationFormat, DossierEvidencePacket, DossierPlatform, DossierStatus } from '../../../src/contracts/dossier'
import type { RumorDomain, RumorState } from '../../../src/contracts/provenance'
import { askLocalLibrary, getTopicCoverage, type LibraryQaInput } from '../../backend/library-qa'
import {
  SEARCH_PROVIDER_META,
  providerRequiresApiKey,
  searchWatchRowToFeed,
  webWatchRowToSource,
} from '../../backend/r20-watch-rows'
import { isPrivateOrReservedHost } from '../../backend/url-safety'
import { computeLocalReadingStats } from '../../backend/reading-stats'
import { generateWeeklyReview } from '../../backend/weekly-review'
import type { CopilotScopeKind, LibraryQaResult, SearchWatchProviderId } from '../../../src/contracts/r20'
import { isSearchWatchProviderId } from '../../../src/contracts/r20'

export type ToolErrorCode =
  | 'INVALID_ARGUMENT'
  | 'UNKNOWN_TOOL'
  | 'UNKNOWN_RESOURCE'
  | 'NOT_FOUND'
  | 'WRITE_DISABLED'
  | 'WEBHOOK_DISABLED'
  | 'WEBHOOK_RATE_LIMITED'
  | 'WEBHOOK_DELIVERY_FAILED'
import { listRules, listSourcePacks, listWebhookChannels } from './automation'
import { listDossiersRead, getDossierPacketRead, buildCreatorBriefRead } from './dossiers'
import { listFeedSyncAccountsRead } from './sync'
import { listWebWatchesRead, listSearchWatchesRead } from './watches'
import { browseSourceDirectoryRead, getArticleCommentsRead, getTopicDiscussionsRead } from './discussions'
import { getDiagnosticSummaryRead, getEntityProfileRead, listReadingHistoryRead, listSavedSearchesRead } from './r23-curation'
import { TOPIC_CATEGORIES, ToolFailure, asFiniteNumber, asRecord, asString, asStringArray, clampInt, dbOrThrow, type HandlerHost, type Row, type ToolEnvelope } from './shared'

/**
 * 议题、正文阅读、搜索、时间线、爆发热力榜、传闻/溯源/信噪比与本地阅读统计/周报只读工具。
 */

export function getReadingStatsRead(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const days = args.days === 30 ? 30 : 7
    const stats = dbOrThrow(host.withDb(
      (db) => computeLocalReadingStats(db, { days, now: new Date(host.nowMs()), dbInfo: db }),
      null,
    ))
    if (!stats) {
      return { stats: null, note: '本机尚未初始化 GlassNews 本地数据库；请先运行桌面端完成一次同步。' }
    }
    return { stats }
  }

export function generateWeeklyReviewRead(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const weekKeyRaw = asString(args.weekKey).trim()
    if (weekKeyRaw && !/^\d{4}-W\d{2}$/.test(weekKeyRaw)) {
      throw new ToolFailure('INVALID_ARGUMENT', 'weekKey 格式应为 YYYY-Www（如 2026-W51）。')
    }
    const maxTopics = clampInt(args.maxTopics, 10, 3, 20)
    const review = dbOrThrow(host.withDb(
      (db) => generateWeeklyReview(db, {
        ...(weekKeyRaw ? { weekKey: weekKeyRaw } : {}),
        now: new Date(host.nowMs()),
        persist: false,
        maxTopics,
      }),
      null,
    ))
    if (!review) {
      return { review: null, note: '本机尚未初始化 GlassNews 本地数据库；请先运行桌面端完成一次同步。' }
    }
    return { review, persisted: false, note: '只读生成：未写入 weekly_reviews 表。' }
  }

export function askLocalLibraryRead(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const selectionText = asString(args.selectionText).trim().slice(0, 2000)
    const query = asString(args.query).trim() || selectionText.slice(0, 120)
    if (!query) throw new ToolFailure('INVALID_ARGUMENT', 'query 必填。')
    const scopeEntityId = asString(args.scopeEntityId).trim().slice(0, 200)
    const scopeUrl = asString(args.scopeUrl).trim().slice(0, 1000)
    const rawScope = asString(args.scopeKind)
    const scopeKind: CopilotScopeKind =
      rawScope === 'query' || rawScope === 'selection' || rawScope === 'topic' || rawScope === 'article' || rawScope === 'library' || rawScope === 'dossier'
        ? rawScope
        : scopeEntityId
          ? 'topic'
          : scopeUrl
            ? 'article'
            : selectionText
              ? 'selection'
              : 'query'
    const nowIso = new Date(host.nowMs()).toISOString()
    const input: LibraryQaInput = {
      query,
      scopeKind,
      ...(scopeEntityId ? { scopeEntityId } : {}),
      ...(scopeUrl ? { scopeUrl } : {}),
      ...(selectionText ? { selectionText } : {}),
    }
    const fallback: LibraryQaResult = {
      query,
      answer: '本机尚未初始化资料库，暂无可用证据；请在桌面端完成一次同步后重试。',
      citations: [],
      timeline: [],
      caveats: ['本回答由本地规则确定性合成，不调用任何生成式模型。'],
      hasRumorRisk: false,
      hasUnknownTime: false,
      generatedAt: nowIso,
    }
    return dbOrThrow(host.withDb((db) => askLocalLibrary(db, input, nowIso), fallback)) as unknown as Record<string, unknown>
  }

export function getTopicCoverageRead(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const topicId = asString(args.topicId).trim()
    if (!topicId) throw new ToolFailure('INVALID_ARGUMENT', 'topicId 必填。')
    const coverage = dbOrThrow(host.withDb((db) => getTopicCoverage(db, topicId), null))
    if (!coverage) throw new ToolFailure('NOT_FOUND', `未找到议题：${topicId}`)
    return coverage as unknown as Record<string, unknown>
  }


export function resolveDateRange(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const now = new Date(host.nowMs())
    const parseDay = (value: unknown, endOfDay: boolean): Date | null => {
      if (typeof value !== 'string' || !value.trim()) return null
      const raw = value.trim()
      const dayOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/)
      if (dayOnly) {
        const base = new Date(Date.UTC(Number(dayOnly[1]), Number(dayOnly[2]) - 1, Number(dayOnly[3])))
        if (endOfDay) base.setUTCHours(23, 59, 59, 999)
        return Number.isFinite(base.getTime()) ? base : null
      }
      const parsed = new Date(raw)
      return Number.isFinite(parsed.getTime()) ? parsed : null
    }
    const customStart = parseDay(args.startDate, false)
    const customEnd = parseDay(args.endDate, true)
    if (customStart || customEnd) {
      const end = customEnd ?? now
      const start = customStart ?? new Date(end.getTime() - 7 * 86_400_000)
      if (start.getTime() > end.getTime()) throw new ToolFailure('INVALID_ARGUMENT', 'startDate 不能晚于 endDate。')
      return { period: 'custom', start: start.toISOString(), end: end.toISOString(), days: Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86_400_000)) }
    }
    const period = args.period === 'today' || args.period === 'yesterday' || args.period === 'last_7_days' || args.period === 'last_30_days'
      ? args.period
      : 'last_7_days'
    const startOfTodayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    let start: Date
    let end = now
    let days = 1
    if (period === 'today') start = startOfTodayUtc
    else if (period === 'yesterday') {
      end = new Date(startOfTodayUtc.getTime() - 1)
      start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1))
    } else if (period === 'last_30_days') {
      days = 30
      start = new Date(now.getTime() - days * 86_400_000)
    } else {
      const customDays = args.days !== undefined ? clampInt(args.days, 7, 1, 365) : 7
      days = customDays
      start = new Date(now.getTime() - days * 86_400_000)
    }
    return { period, start: start.toISOString(), end: end.toISOString(), days }
  }

export function getTrendingTopics(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const limit = clampInt(args.limit, 10, 1, 50)
    const category = typeof args.category === 'string' && TOPIC_CATEGORIES.has(args.category) ? args.category : undefined
    const hours = args.hours !== undefined ? clampInt(args.hours, 24, 1, 24 * 30) : undefined
    const sinceIso = hours ? new Date(host.nowMs() - hours * 3_600_000).toISOString() : undefined
    const where: string[] = []
    const params: Array<string | number> = []
    if (category) { where.push('category = ?'); params.push(category) }
    if (sinceIso) { where.push('updated_at >= ?'); params.push(sinceIso) }
    const sql = (current: string) => `SELECT id, headline, neutral_summary, category, heat_index, temperature_gap_score, temperature_gap_label, updated_at FROM topics WHERE ${[current, ...where].join(' AND ')} ORDER BY heat_index DESC, updated_at DESC LIMIT ?`
    params.push(limit)
    const rows = dbOrThrow(host.withDb((db) => host.rows(db, sql(withoutMergedTopics(db, 'id')), params), []))
    return {
      topics: rows.map((row) => ({
        id: asString(row.id),
        headline: asString(row.headline),
        summary: asString(row.neutral_summary),
        category: asString(row.category, 'hot'),
        heatIndex: asFiniteNumber(row.heat_index) ?? 0,
        temperatureGapScore: asFiniteNumber(row.temperature_gap_score) ?? 0,
        temperatureGapLabel: asString(row.temperature_gap_label),
        updatedAt: asString(row.updated_at),
      })),
      count: rows.length,
    }
  }

export function getTopicDetail(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const topicId = asString(args.topicId).trim()
    if (!topicId) throw new ToolFailure('INVALID_ARGUMENT', 'topicId 必填。')
    const detail = dbOrThrow(host.withDb((db) => {
      const topic = host.row(db, 'SELECT * FROM topics WHERE id = ?', [topicId])
      if (!topic) return null
      const sourceRows = host.rows(db,
        'SELECT s.* FROM topic_sources ts JOIN sources s ON s.id = ts.source_id WHERE ts.topic_id = ? ORDER BY s.published_at DESC LIMIT 60',
        [topicId])
      return {
        topic: {
          id: asString(topic.id),
          headline: asString(topic.headline),
          summary: asString(topic.neutral_summary),
          category: asString(topic.category, 'hot'),
          heatIndex: asFiniteNumber(topic.heat_index) ?? 0,
          temperatureGapScore: asFiniteNumber(topic.temperature_gap_score) ?? 0,
          temperatureGapLabel: asString(topic.temperature_gap_label),
          updatedAt: asString(topic.updated_at),
        },
        sources: sourceRows.map((source) => ({
          id: asString(source.id),
          platform: asString(source.platform),
          title: asString(source.title),
          excerpt: asString(source.excerpt),
          url: asString(source.url),
          sourceLabel: asString(source.source_label) || undefined,
          authorHandle: asString(source.author_handle) || undefined,
          publishedAt: asString(source.published_at),
          capturedAt: asString(source.captured_at),
          engagementScore: asFiniteNumber(source.engagement_score) ?? 0,
          sentiment: asString(source.sentiment),
          region: asString(source.region),
        })),
      }
    }, null))
    if (!detail) throw new ToolFailure('NOT_FOUND', `未找到议题：${topicId}`)
    return detail as unknown as Record<string, unknown>
  }

export function searchNews(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const query = asString(args.query).trim()
    if (!query) throw new ToolFailure('INVALID_ARGUMENT', 'query 必填。')
    const limit = clampInt(args.limit, 10, 1, 50)
    const like = `%${query.replace(/[%_]/g, '')}%`
    const results: Array<Record<string, unknown>> = []
    const seen = new Set<string>()
    dbOrThrow(host.withDb((db) => {
      for (const doc of host.rows(db,
        "SELECT doc_id, kind, entity_id, title, body, url, platform, source_label, published_at FROM search_index_docs WHERE title LIKE ? OR body LIKE ? ORDER BY published_at DESC LIMIT ?",
        [like, like, limit * 2])) {
        const url = asString(doc.url)
        const key = url || `${asString(doc.kind)}:${asString(doc.entity_id)}`
        if (seen.has(key)) continue
        seen.add(key)
        results.push({
          kind: asString(doc.kind),
          id: asString(doc.entity_id),
          title: asString(doc.title),
          snippet: asString(doc.body).slice(0, 260),
          url: url || undefined,
          platform: asString(doc.platform) || undefined,
          sourceLabel: asString(doc.source_label) || undefined,
          publishedAt: asString(doc.published_at) || undefined,
        })
      }
      for (const source of host.rows(db,
        'SELECT id, platform, title, excerpt, url, source_label, published_at FROM sources WHERE title LIKE ? OR excerpt LIKE ? ORDER BY published_at DESC LIMIT ?',
        [like, like, limit])) {
        const url = asString(source.url)
        if (url && seen.has(url)) continue
        if (url) seen.add(url)
        results.push({
          kind: 'source',
          id: asString(source.id),
          title: asString(source.title),
          snippet: asString(source.excerpt).slice(0, 260),
          url: url || undefined,
          platform: asString(source.platform) || undefined,
          sourceLabel: asString(source.source_label) || undefined,
          publishedAt: asString(source.published_at) || undefined,
        })
      }
      return null
    }, null))
    return { query, results: results.slice(0, limit), total: results.length }
  }

export function readArticle(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const url = asString(args.url).trim()
    if (!url) throw new ToolFailure('INVALID_ARGUMENT', 'url 必填。')
    const maxChars = clampInt(args.maxChars, 6000, 200, 20_000)
    const urlHash = createHash('sha256').update(url).digest('hex').slice(0, 20)
    const doc = dbOrThrow(host.withDb((db) => {
      return host.row(db, 'SELECT * FROM article_cache WHERE url = ? OR url_hash = ? LIMIT 1', [url, urlHash])
    }, undefined))
    if (!doc) {
      throw new ToolFailure('ARTICLE_NOT_CACHED', '该文章尚未在本地缓存干净正文；请在桌面端打开一次文章后再读取，或改用 topics/topic 工具查看公开摘要。')
    }
    const plainText = asString(doc.plain_text).trim()
    if (!plainText) {
      throw new ToolFailure('ARTICLE_NOT_CACHED', '本地正文缓存为空，请刷新文章后重试。')
    }
    return {
      url: asString(doc.url, url),
      title: asString(doc.title),
      byline: asString(doc.byline) || undefined,
      siteName: asString(doc.site_name) || undefined,
      publishedAt: asString(doc.published_at) || undefined,
      status: asString(doc.status),
      fetchedAt: asString(doc.fetched_at),
      excerpt: asString(doc.excerpt) || undefined,
      plainText: plainText.slice(0, maxChars),
      truncated: plainText.length > maxChars,
      length: plainText.length,
    }
  }

export async function translateText(host: HandlerHost, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const text = asString(args.text).trim()
    if (!text) throw new ToolFailure('INVALID_ARGUMENT', 'text 必填。')
    if (text.length > 4000) throw new ToolFailure('INVALID_ARGUMENT', 'text 最长 4000 字符。')
    const targetLang: TranslationTargetLang = isTranslationTargetLang(args.targetLang) ? args.targetLang : 'zh-CN'
    const request: FreeTranslationRequest = {
      targetLang,
      glossary: [],
      units: [{ unitId: 'text-1', text, fieldKind: 'paragraph' }],
    }
    const result: FreeTranslationRunResult = host.options.freeTranslate
      ? await host.options.freeTranslate(request)
      : await runFreeDirectTranslation(request, { fetchImpl: host.options.fetchImpl })
    if (!result.ok) throw new ToolFailure('TRANSLATION_FAILED', result.message || '免费直译通道暂不可用，请稍后重试。')
    const item = result.items[0]
    if (!item || !item.translatedText) throw new ToolFailure('TRANSLATION_FAILED', '免费直译未返回译文。')
    return {
      targetLang,
      translatedText: item.translatedText,
      engineLabel: result.engineLabel,
      engineTier: 'free',
    }
  }

export function getGithubTrending(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const limit = clampInt(args.limit, 10, 1, 50)
    const language = asString(args.language).trim().toLowerCase()
    const caches = dbOrThrow(host.withDb((db) => host.rows(db,
      "SELECT key, payload, fetched_at, source FROM github_list_cache WHERE key LIKE 'trending%' ORDER BY fetched_at DESC LIMIT 6",
    ), []))
    const items: Array<Record<string, unknown>> = []
    let cachedAt: string | undefined
    for (const cache of caches) {
      let parsed: unknown
      try {
        parsed = JSON.parse(asString(cache.payload, '[]'))
      } catch {
        continue
      }
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(asRecord(parsed).items)
          ? (asRecord(parsed).items as unknown[])
          : Array.isArray(asRecord(parsed).repos)
            ? (asRecord(parsed).repos as unknown[])
            : []
      for (const entry of list) {
        const repo = asRecord(entry)
        const repoLanguage = asString(repo.language)
        if (language && repoLanguage.toLowerCase() !== language) continue
        if (!cachedAt) {
          const fetched = asFiniteNumber(cache.fetched_at)
          cachedAt = fetched ? new Date(fetched).toISOString() : undefined
        }
        items.push({
          name: asString(repo.fullName) || asString(repo.full_name) || asString(repo.name) || asString(repo.repo),
          url: asString(repo.url) || asString(repo.html_url) || undefined,
          description: asString(repo.description) || undefined,
          language: repoLanguage || undefined,
          stars: asFiniteNumber(repo.stars) ?? asFiniteNumber(repo.stargazers_count),
          starsToday: asFiniteNumber(repo.starsToday) ?? asFiniteNumber(repo.stars_today),
        })
        if (items.length >= limit) break
      }
      if (items.length >= limit) break
    }
    return { items, count: items.length, cachedAt, note: items.length === 0 ? '本地尚无 GitHub 榜单缓存；可在桌面端「GitHub 开源」页刷新后重试。' : undefined }
  }

export function getDailyBriefing(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const date = asString(args.date).trim()
    const briefing = dbOrThrow(host.withDb((db) => {
      if (date) return host.row(db, 'SELECT * FROM daily_briefings WHERE date_key = ? LIMIT 1', [date])
      return host.row(db, 'SELECT * FROM daily_briefings ORDER BY date_key DESC LIMIT 1')
    }, undefined))
    if (!briefing) return { briefing: null, note: date ? `未找到 ${date} 的本地晨报。` : '本地尚未生成晨报，可在桌面端「关注与收藏」生成今日晨报。' }
    let payload: unknown = null
    try {
      payload = JSON.parse(asString(briefing.payload_json, 'null'))
    } catch {
      payload = null
    }
    return {
      dateKey: asString(briefing.date_key),
      generatedAt: asString(briefing.generated_at),
      sinceAt: asString(briefing.since_at) || undefined,
      aiLead: asString(briefing.ai_lead) || undefined,
      payload,
    }
  }

export function listHighlights(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const limit = clampInt(args.limit, 20, 1, 100)
    const url = asString(args.url).trim()
    const rows = dbOrThrow(host.withDb((db) => {
      if (url) {
        return host.rows(db,
          'SELECT * FROM article_highlights WHERE article_url = ? OR normalized_url = ? ORDER BY created_at DESC LIMIT ?',
          [url, url, limit])
      }
      return host.rows(db, 'SELECT * FROM article_highlights ORDER BY created_at DESC LIMIT ?', [limit])
    }, []))
    return {
      highlights: rows.map((row) => ({
        id: asString(row.id),
        articleUrl: asString(row.article_url),
        articleTitle: asString(row.article_title),
        platform: asString(row.platform) || undefined,
        sourceLabel: asString(row.source_label) || undefined,
        quoteText: asString(row.quote_text),
        note: asString(row.note) || undefined,
        color: asString(row.color) || undefined,
        createdAt: asString(row.created_at),
      })),
      count: rows.length,
    }
  }

export function listWatchlist(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const limit = clampInt(args.limit, 20, 1, 100)
    const payload = dbOrThrow(host.withDb((db) => {
      const row = host.row(db, 'SELECT payload FROM workspace_state LIMIT 1')
      return row ? asRecord(JSON.parse(asString(row.payload, '{}')) as unknown) : {}
    }, {}))
    const trackingRaw = Array.isArray(payload.topicTracking) ? payload.topicTracking : []
    const trackedTopics = trackingRaw
      .map((entry) => asRecord(entry))
      .filter((entry) => asString(entry.status) && asString(entry.status) !== 'untracked')
      .slice(0, limit)
      .map((entry) => ({
        topicId: asString(entry.topicId),
        status: asString(entry.status),
        pinned: entry.pinned === true,
        lastChangedAt: asString(entry.lastChangedAt) || undefined,
      }))
    const savedRaw = Array.isArray(payload.savedArticles) ? payload.savedArticles : []
    const savedArticles = savedRaw
      .map((entry) => asRecord(entry))
      .slice(0, limit)
      .map((entry) => ({
        id: asString(entry.id),
        url: asString(entry.url),
        title: asString(entry.title),
        platform: asString(entry.platform) || undefined,
        sourceLabel: asString(entry.sourceLabel) || undefined,
        savedAt: asString(entry.savedAt) || undefined,
        tags: asStringArray(entry.tags, 20),
        note: asString(entry.note) || undefined,
      }))
    return { trackedTopics, savedArticles, counts: { trackedTopics: trackedTopics.length, savedArticles: savedArticles.length } }
  }

export function getSourceHealth(host: HandlerHost): Record<string, unknown> {
    const { adapters, feeds } = dbOrThrow(host.withDb((db) => {
      const adapterRows = host.rows(db, 'SELECT * FROM source_adapters_state ORDER BY adapter_id')
      const feedRows = host.rows(db, 'SELECT * FROM feeds ORDER BY url')
      return { adapters: adapterRows, feeds: feedRows }
    }, { adapters: [], feeds: [] }))
    const mapHealth = (row: Row) => ({
      enabled: row.enabled === undefined ? undefined : Boolean(row.enabled),
      lastSyncedAt: asString(row.last_synced_at) || undefined,
      lastSuccessAt: asString(row.last_success_at) || undefined,
      lastError: asString(row.last_error) || undefined,
      lastLatencyMs: asFiniteNumber(row.last_latency_ms),
      avgLatencyMs: asFiniteNumber(row.avg_latency_ms),
      lastHttpStatus: asFiniteNumber(row.last_http_status),
      errorKind: asString(row.error_kind) || undefined,
      consecutiveFailures: asFiniteNumber(row.consecutive_failures) ?? 0,
      cooldownUntil: asString(row.cooldown_until) || undefined,
      itemCount: asFiniteNumber(row.item_count),
    })
    return {
      checkedAt: new Date(host.nowMs()).toISOString(),
      adapters: adapters.map((row) => ({
        adapterId: asString(row.adapter_id),
        ...mapHealth(row),
        networkTier: asString(row.network_tier) || undefined,
      })),
      feeds: feeds.map((row) => ({
        id: asString(row.id),
        url: asString(row.url),
        title: asString(row.title) || undefined,
        ...mapHealth(row),
      })),
    }
  }

export function listFeeds(host: HandlerHost): Record<string, unknown> {
    const rows = dbOrThrow(host.withDb((db) => host.rows(db,
      'SELECT id, url, title, enabled, last_synced_at, last_success_at, last_error, error_kind, consecutive_failures, cooldown_until FROM feeds ORDER BY url',
    ), []))
    return {
      feeds: rows.map((row) => ({
        id: asString(row.id),
        url: asString(row.url),
        title: asString(row.title) || undefined,
        enabled: row.enabled === undefined ? true : Boolean(row.enabled),
        lastSyncedAt: asString(row.last_synced_at) || undefined,
        lastSuccessAt: asString(row.last_success_at) || undefined,
        lastError: asString(row.last_error) || undefined,
        errorKind: asString(row.error_kind) || undefined,
        consecutiveFailures: asFiniteNumber(row.consecutive_failures) ?? 0,
        cooldownUntil: asString(row.cooldown_until) || undefined,
      })),
      count: rows.length,
    }
  }

export function getTopicTimeline(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const topicId = asString(args.topicId).trim()
    if (!topicId) throw new ToolFailure('INVALID_ARGUMENT', 'topicId 必填。')
    const limit = clampInt(args.limit, 12, 1, 50)
    const result = dbOrThrow(host.withDb((db) => {
      try {
        const timeline = getTopicSpreadTimeline(topicId, db, {
          includeRankSeries: true,
          exclude: Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'evidence_exclusions'").get()),
          domesticOnly: asRecord(host.getSettings().sources).networkMode === 'cn-direct',
        })
        if (!timeline) return buildBasicTopicTimeline(host, db, topicId)
        const hops = timeline.hops.slice(0, limit)
        const rankSeriesBySourceId: Record<string, unknown> = {}
        for (const [sourceId, series] of Object.entries(timeline.rankSeriesBySourceId)) {
          rankSeriesBySourceId[sourceId] = series.slice(-Math.max(1, Math.min(limit, 24)))
        }
        return { ...timeline, hops, rankSeriesBySourceId }
      } catch {
        return buildBasicTopicTimeline(host, db, topicId)
      }
    }, null))
    if (!result) throw new ToolFailure('NOT_FOUND', `未找到议题：${topicId}`)
    return result
  }

  /** v13 旧库缺少 lifecycle 列时的最小可用扩散时间线（按平台聚合首见时间）。 */
export function buildBasicTopicTimeline(host: HandlerHost, db: DatabaseSync, topicId: string): Record<string, unknown> | null {
    const rows = host.rows(
      db,
      `SELECT s.id, s.platform, s.source_label, s.region, s.detected_lang, s.title, s.url, s.published_at, s.captured_at
       FROM sources s JOIN topic_sources ts ON ts.source_id = s.id WHERE ts.topic_id = ?
       ORDER BY COALESCE(s.published_at, s.captured_at) ASC, s.id ASC`,
      [topicId],
    )
    if (rows.length === 0) return null
    const groups = new Map<string, Row[]>()
    for (const row of rows) {
      const platform = asString(row.platform, 'rss')
      const label = asString(row.source_label).trim()
      const key = platform === 'rss' ? `rss:${label || 'rss'}` : platform
      const list = groups.get(key) ?? []
      list.push(row)
      groups.set(key, list)
    }
    const hops = [...groups.entries()].map(([platformKey, group]) => {
      const lead = group[0]!
      const firstSeenAt = asString(lead.published_at) || asString(lead.captured_at) || new Date(host.nowMs()).toISOString()
      return {
        platformKey,
        platform: asString(lead.platform, 'rss'),
        label: asString(lead.source_label).trim() || asString(lead.platform, 'rss'),
        region: asString(lead.region, 'global'),
        firstSeenAt,
        offsetMinutes: 0,
        sourceId: asString(lead.id),
        url: asString(lead.url),
        title: asString(lead.title),
      }
    })
    hops.sort((a, b) => Date.parse(a.firstSeenAt) - Date.parse(b.firstSeenAt) || a.platformKey.localeCompare(b.platformKey))
    const originMs = Date.parse(hops[0]!.firstSeenAt)
    for (const hop of hops) {
      const ms = Date.parse(hop.firstSeenAt)
      hop.offsetMinutes = Number.isFinite(ms) && Number.isFinite(originMs)
        ? Math.max(0, Math.round((ms - originMs) / 60_000))
        : 0
    }
    let cnFirst: number | undefined
    let enFirst: number | undefined
    for (const row of rows) {
      const ms = Date.parse(asString(row.published_at) || asString(row.captured_at))
      if (!Number.isFinite(ms)) continue
      const side = asString(row.region)
      if (side === 'cn') cnFirst = cnFirst === undefined ? ms : Math.min(cnFirst, ms)
      else if (side === 'en' || side === 'global') enFirst = enFirst === undefined ? ms : Math.min(enFirst, ms)
    }
    let crossRegionLag: Record<string, unknown> | undefined
    if (cnFirst !== undefined && enFirst !== undefined) {
      const cnLeads = cnFirst <= enFirst
      crossRegionLag = {
        fromRegion: cnLeads ? 'cn' : 'en',
        toRegion: cnLeads ? 'en' : 'cn',
        lagMinutes: Math.max(0, Math.round(Math.abs(enFirst - cnFirst) / 60_000)),
        firstOriginAt: new Date(cnLeads ? cnFirst : enFirst).toISOString(),
        firstEchoAt: new Date(cnLeads ? enFirst : cnFirst).toISOString(),
      }
    }
    return {
      topicId,
      firstSeenAt: hops[0]!.firstSeenAt,
      originPlatform: hops[0]!.platformKey,
      originRegion: hops[0]!.region,
      hops,
      ...(crossRegionLag ? { crossRegionLag } : {}),
      rankSeriesBySourceId: {},
    }
  }

export function getBurstRadar(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const windowHours = clampInt(args.windowHours, 24, 1, 72)
    const category = typeof args.category === 'string' && TOPIC_CATEGORIES.has(args.category) ? args.category : undefined
    const limit = clampInt(args.limit, 10, 1, 20)
    const snapshot = dbOrThrow(host.withDb((db) => {
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'topic_observations'").get()) {
        return getObservedRadar(db, host.getSettings(), { windowHours, category: category as TopicCategory | undefined }, host.nowMs())
      }
      try {
        return getBurstRadarSnapshot(
          { windowHours, ...(category ? { category: category as Exclude<TopicCategory, 'all'> } : {}) },
          db,
          host.nowMs(),
        )
      } catch {
        return buildFallbackBurstRadar(host, db, windowHours, category, limit)
      }
    }, null)) as BurstRadarSnapshot | null
    if (!snapshot) throw new ToolFailure('INTERNAL_ERROR', '读取爆发热力榜失败。')
    return {
      ...snapshot,
      hourlyMatrix: snapshot.hourlyMatrix.slice(-windowHours),
      surgingTopics: snapshot.surgingTopics.slice(0, limit),
      newlyAppearedTopics: snapshot.newlyAppearedTopics.slice(0, limit),
      crossPlatformTopics: snapshot.crossPlatformTopics.slice(0, limit),
      crossRegionLagTopics: snapshot.crossRegionLagTopics.slice(0, limit),
    }
  }

  /** v13 旧库缺少 lifecycle 列时的降级热力榜（仅按更新时间与热度给出新上榜候选）。 */
export function buildFallbackBurstRadar(host: HandlerHost, 
    db: DatabaseSync,
    windowHours: number,
    category: string | undefined,
    limit: number,
  ): BurstRadarSnapshot {
    const nowMs = host.nowMs()
    const sinceIso = new Date(nowMs - windowHours * 3_600_000).toISOString()
    const topicRows = category
      ? host.rows(db, 'SELECT id, headline, category, heat_index, updated_at FROM topics WHERE updated_at >= ? AND category = ?', [sinceIso, category])
      : host.rows(db, 'SELECT id, headline, category, heat_index, updated_at FROM topics WHERE updated_at >= ?', [sinceIso])
    const items = topicRows
      .map((row) => ({
        topicId: asString(row.id),
        headline: asString(row.headline),
        ...(asString(row.category) ? { category: asString(row.category) as Exclude<TopicCategory, 'all'> } : {}),
        heatIndex: asFiniteNumber(row.heat_index) ?? 0,
        sourceCount: 0,
        platformCount: 0,
        firstSeenAt: asString(row.updated_at),
        updatedAt: asString(row.updated_at),
        lifecycleBadges: [] as BurstRadarSnapshot['newlyAppearedTopics'][number]['lifecycleBadges'],
        maxRankDelta: 0,
      }))
      .sort((a, b) => b.heatIndex - a.heatIndex)
    const currentHourMs = Math.floor(nowMs / 3_600_000) * 3_600_000
    const hourlyMatrix: BurstRadarSnapshot['hourlyMatrix'] = []
    for (let index = windowHours - 1; index >= 0; index -= 1) {
      const hourStart = currentHourMs - index * 3_600_000
      hourlyMatrix.push({
        hourIso: new Date(hourStart).toISOString(),
        hourLabel: `${new Date(hourStart).toISOString().slice(11, 13)}:00`,
        newCount: 0,
        surgingCount: 0,
        crossPlatformCount: 0,
        intensity: 0,
      })
    }
    return {
      generatedAt: new Date(nowMs).toISOString(),
      windowHours,
      hourlyMatrix,
      surgingTopics: [],
      newlyAppearedTopics: items.slice(0, limit),
      crossPlatformTopics: [],
      crossRegionLagTopics: [],
    }
  }


export function listRumors(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const validDomains = new Set<string>(['all', 'tech-ai', 'finance-biz', 'society', 'ent-gossip', 'sports', 'general'])
    const validStates = new Set<string>(['all', 'unverified', 'confirmed', 'debunked', 'disputed', 'market_signal'])
    const domain = typeof args.domain === 'string' && validDomains.has(args.domain)
      ? (args.domain as RumorDomain | 'all')
      : 'all'
    const status = typeof args.status === 'string' && validStates.has(args.status)
      ? (args.status as Exclude<RumorState, 'none'> | 'all')
      : 'all'
    const hours = clampInt(args.hours, 168, 1, 720)
    const limit = clampInt(args.limit, 30, 1, 100)
    const search = typeof args.search === 'string' && args.search.trim() ? args.search.trim().slice(0, 120) : undefined
    return dbOrThrow(host.withDb((db) => {
      const hasTable = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'topic_rumor_state'").get())
      if (!hasTable) {
        return {
          generatedAt: new Date(host.nowMs()).toISOString(),
          disclaimer: '公开线索汇总 · 未经本应用独立核实',
          total: 0,
          countsByStatus: { unverified: 0, confirmed: 0, debunked: 0, disputed: 0, market_signal: 0 },
          countsByDomain: { 'tech-ai': 0, 'finance-biz': 0, society: 0, 'ent-gossip': 0, sports: 0, general: 0 },
          items: [],
        }
      }
      return listRumorTopics(db, { domain, status, hours, limit, search }, new Date(host.nowMs())) as unknown as Record<string, unknown>
    }, {
      generatedAt: new Date(host.nowMs()).toISOString(),
      disclaimer: '公开线索汇总 · 未经本应用独立核实',
      total: 0,
      countsByStatus: { unverified: 0, confirmed: 0, debunked: 0, disputed: 0, market_signal: 0 },
      countsByDomain: { 'tech-ai': 0, 'finance-biz': 0, society: 0, 'ent-gossip': 0, sports: 0, general: 0 },
      items: [],
    }))
  }

export function getTopicProvenance(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const topicId = asString(args.topicId).trim()
    if (!topicId) throw new ToolFailure('INVALID_ARGUMENT', 'topicId 不能为空。')
    const packet = dbOrThrow(host.withDb((db) => buildTopicProvenancePacket(db, topicId), null))
    if (!packet) throw new ToolFailure('NOT_FOUND', `未找到议题：${topicId}`)
    return packet as unknown as Record<string, unknown>
  }

export function getSourceQuality(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const days = clampInt(args.days, 30, 1, 90)
    const settings = host.getSettings()
    return dbOrThrow(host.withDb(
      (db) => buildSourceQualityReport(db, settings, { days }, new Date(host.nowMs())) as unknown as Record<string, unknown>,
      {
        generatedAt: new Date(host.nowMs()).toISOString(),
        windowDays: days,
        sources: [],
        suggestedPrimaryDomains: [],
      },
    ))
  }


export async function executeReadTool(host: HandlerHost, name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case 'resolve_date_range':
      return resolveDateRange(host, args)
    case 'get_trending_topics':
      return getTrendingTopics(host, args)
    case 'get_topic_detail':
      return getTopicDetail(host, args)
    case 'search_news':
      return searchNews(host, args)
    case 'read_article':
      return readArticle(host, args)
    case 'translate_text':
      return translateText(host, args)
    case 'get_github_trending':
      return getGithubTrending(host, args)
    case 'get_daily_briefing':
      return getDailyBriefing(host, args)
    case 'list_highlights':
      return listHighlights(host, args)
    case 'list_watchlist':
      return listWatchlist(host, args)
    case 'get_source_health':
      return getSourceHealth(host)
    case 'list_feeds':
      return listFeeds(host)
    case 'get_topic_timeline':
      return getTopicTimeline(host, args)
    case 'get_burst_radar':
      return getBurstRadar(host, args)
    case 'list_rules':
      return listRules(host)
    case 'list_source_packs':
      return listSourcePacks(host)
    case 'list_webhook_channels':
      return listWebhookChannels(host)
    case 'list_rumors':
      return listRumors(host, args)
    case 'get_topic_provenance':
      return getTopicProvenance(host, args)
    case 'get_source_quality':
      return getSourceQuality(host, args)
    case 'list_dossiers':
      return listDossiersRead(host, args)
    case 'get_dossier_packet':
      return getDossierPacketRead(host, args)
    case 'build_creator_brief':
      return buildCreatorBriefRead(host, args)
    case 'ask_local_library':
      return askLocalLibraryRead(host, args)
    case 'get_topic_coverage':
      return getTopicCoverageRead(host, args)
    case 'list_web_watches':
      return listWebWatchesRead(host, args)
    case 'list_search_watches':
      return listSearchWatchesRead(host, args)
    case 'list_feed_sync_accounts':
      return listFeedSyncAccountsRead(host, args)
    case 'get_reading_stats':
      return getReadingStatsRead(host, args)
    case 'generate_weekly_review':
      return generateWeeklyReviewRead(host, args)
    case 'get_article_comments':
      return getArticleCommentsRead(host, args)
    case 'get_topic_discussions':
      return getTopicDiscussionsRead(host, args)
    case 'browse_source_directory':
      return browseSourceDirectoryRead(host, args)
    case 'get_entity_profile':
      return getEntityProfileRead(host, args)
    case 'list_reading_history':
      return listReadingHistoryRead(host, args)
    case 'list_saved_searches':
      return listSavedSearchesRead(host, args)
    case 'get_diagnostic_summary':
      return getDiagnosticSummaryRead(host, args)
    default:
      throw new ToolFailure('UNKNOWN_TOOL', `未知工具：${name}`)
  }
}

