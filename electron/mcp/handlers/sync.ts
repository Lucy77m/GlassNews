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
import { TOPIC_CATEGORIES, ToolFailure, asFiniteNumber, asRecord, asString, asStringArray, clampInt, dbOrThrow, type HandlerHost, type ToolEnvelope } from './shared'

/**
 * 同步与导出写门控工具：trigger_sync、save_search_watch、export_briefing_html、trigger_local_sync 与同步账号只读列表。
 */

export async function triggerSync(host: HandlerHost, args: Record<string, unknown>): Promise<ToolEnvelope> {
    const now = host.nowMs()
    const cooldownMs = host.options.cooldownMs ?? 15_000
    if (host.lastSyncAt > 0 && now - host.lastSyncAt < cooldownMs) {
      const waitSeconds = Math.max(1, Math.ceil((cooldownMs - (now - host.lastSyncAt)) / 1000))
      return host.fail('SYNC_COOLDOWN', `同步冷却中，请等待 ${waitSeconds} 秒后再触发刷新。`)
    }
    const mode = args.networkMode === 'global' ? 'global' : args.networkMode === 'cn-direct' ? 'cn-direct' : undefined
    host.lastSyncAt = now
    return host.dispatchDesktopAction('trigger_sync', mode ? { ...args, networkMode: mode } : args)
  }

  /**
   * 写门控工具 save_search_watch：在转发桌面端前先做本地硬校验——
   * 拒绝任何凭据字段与私网/回环/元数据模板地址，仅白名单透传安全参数。
   */
export async function saveSearchWatch(host: HandlerHost, rawArgs: Record<string, unknown>): Promise<ToolEnvelope> {
    for (const key of Object.keys(rawArgs)) {
      if (/(api[-_]?key|secret|token|password|credential|authorization)/i.test(key)) {
        return host.fail(
          'INVALID_ARGUMENT',
          'save_search_watch 不接受任何 API Key、令牌或凭据字段；BYOK 搜索源密钥请由用户在桌面端设置页通过系统密钥环保存。',
        )
      }
    }
    const name = asString(rawArgs.name).trim().slice(0, 80)
    const query = asString(rawArgs.query).trim().slice(0, 200)
    if (!name) return host.fail('INVALID_ARGUMENT', 'name 必填。')
    if (!query) return host.fail('INVALID_ARGUMENT', 'query 必填。')
    const payload: Record<string, unknown> = { name, query }
    const feedId = asString(rawArgs.feedId).trim().slice(0, 120)
    if (feedId) payload.feedId = feedId
    if (rawArgs.provider !== undefined) {
      if (!isSearchWatchProviderId(rawArgs.provider)) {
        return host.fail('INVALID_ARGUMENT', 'provider 不受支持。')
      }
      payload.provider = rawArgs.provider
    }
    if (rawArgs.customTemplateUrl !== undefined) {
      const template = asString(rawArgs.customTemplateUrl).trim().slice(0, 512)
      if (template) {
        if (!template.includes('{query}')) {
          return host.fail('INVALID_ARGUMENT', 'customTemplateUrl 必须包含 {query} 占位符。')
        }
        try {
          const parsed = new URL(template.replaceAll('{query}', 'test'))
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('unsafe protocol')
          if (parsed.username || parsed.password) throw new Error('credentials not allowed')
          if (!parsed.hostname || isPrivateOrReservedHost(parsed.hostname)) throw new Error('private host')
          const blockedPorts = new Set(['22', '23', '25', '3306', '5432', '6379', '11211', '27017'])
          if (parsed.port && blockedPorts.has(parsed.port)) throw new Error('blocked port')
        } catch {
          return host.fail('INVALID_ARGUMENT', 'customTemplateUrl 仅允许公网 http/https 地址，禁止回环、私网或云元数据地址。')
        }
        payload.customTemplateUrl = template
      } else {
        payload.customTemplateUrl = ''
      }
    }
    if (Array.isArray(rawArgs.excludeTerms)) {
      payload.excludeTerms = asStringArray(rawArgs.excludeTerms, 20).map((term) => term.slice(0, 40))
    }
    if (rawArgs.language !== undefined) {
      payload.language = asString(rawArgs.language).trim().slice(0, 16) || 'zh-CN'
    }
    if (rawArgs.freshnessDays !== undefined) {
      payload.freshnessDays = clampInt(rawArgs.freshnessDays, 7, 1, 30)
    }
    if (rawArgs.category !== undefined) {
      if (typeof rawArgs.category !== 'string' || !TOPIC_CATEGORIES.has(rawArgs.category)) {
        return host.fail('INVALID_ARGUMENT', 'category 不受支持。')
      }
      payload.category = rawArgs.category
    }
    if (rawArgs.region !== undefined) {
      if (rawArgs.region !== 'cn' && rawArgs.region !== 'global') {
        return host.fail('INVALID_ARGUMENT', 'region 仅支持 cn 或 global。')
      }
      payload.region = rawArgs.region
    }
    if (rawArgs.enabled !== undefined) payload.enabled = rawArgs.enabled === true
    if (rawArgs.dailyQuotaLimit !== undefined) {
      payload.dailyQuotaLimit = clampInt(rawArgs.dailyQuotaLimit, 20, 1, 200)
    }
    return host.dispatchDesktopAction('save_search_watch', payload)
  }

  /**
   * 写门控工具 export_briefing_html：本地硬校验白名单参数（拒绝任何路径/凭据字段），
   * 仅允许桌面端写入已绑定 Vault 的 Briefings 子目录。
   */
export async function exportBriefingHtml(host: HandlerHost, rawArgs: Record<string, unknown>): Promise<ToolEnvelope> {
    const allowed = new Set(['kind', 'dateKey', 'weekKey', 'topicId', 'articleUrl', 'paperTheme', 'language', 'filename'])
    for (const key of Object.keys(rawArgs)) {
      if (!allowed.has(key)) {
        return host.fail('INVALID_ARGUMENT', `export_briefing_html 不支持参数 ${key}；禁止传入任意文件系统路径、目录或凭据字段。`)
      }
    }
    const kind = rawArgs.kind
    if (kind !== 'daily' && kind !== 'weekly' && kind !== 'article') {
      return host.fail('INVALID_ARGUMENT', 'kind 必须为 daily、weekly 或 article。')
    }
    const payload: Record<string, unknown> = { kind }
    if (rawArgs.dateKey !== undefined) {
      if (typeof rawArgs.dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rawArgs.dateKey.trim())) {
        return host.fail('INVALID_ARGUMENT', 'dateKey 格式应为 YYYY-MM-DD。')
      }
      payload.dateKey = rawArgs.dateKey.trim()
    }
    if (rawArgs.weekKey !== undefined) {
      if (typeof rawArgs.weekKey !== 'string' || !/^\d{4}-W\d{2}$/.test(rawArgs.weekKey.trim())) {
        return host.fail('INVALID_ARGUMENT', 'weekKey 格式应为 YYYY-Www。')
      }
      payload.weekKey = rawArgs.weekKey.trim()
    }
    if (rawArgs.topicId !== undefined) {
      if (typeof rawArgs.topicId !== 'string' || !rawArgs.topicId.trim() || rawArgs.topicId.trim().length > 160) {
        return host.fail('INVALID_ARGUMENT', 'topicId 无效。')
      }
      payload.topicId = rawArgs.topicId.trim()
    }
    if (rawArgs.articleUrl !== undefined) {
      if (typeof rawArgs.articleUrl !== 'string') return host.fail('INVALID_ARGUMENT', 'articleUrl 无效。')
      let parsed: URL
      try {
        parsed = new URL(rawArgs.articleUrl.trim())
      } catch {
        return host.fail('INVALID_ARGUMENT', 'articleUrl 必须是合法的 http/https 地址。')
      }
      if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
        return host.fail('INVALID_ARGUMENT', 'articleUrl 仅支持不含内嵌凭据的 http/https 地址。')
      }
      payload.articleUrl = parsed.toString().slice(0, 1024)
    }
    if (rawArgs.paperTheme !== undefined) {
      const themes = ['studio-white', 'ivory-carbon', 'newsprint-burgundy', 'stone-pine', 'charcoal-ink']
      if (typeof rawArgs.paperTheme !== 'string' || !themes.includes(rawArgs.paperTheme)) {
        return host.fail('INVALID_ARGUMENT', 'paperTheme 不受支持。')
      }
      payload.paperTheme = rawArgs.paperTheme
    }
    if (rawArgs.language !== undefined) {
      const langs = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR']
      if (typeof rawArgs.language !== 'string' || !langs.includes(rawArgs.language)) {
        return host.fail('INVALID_ARGUMENT', 'language 仅支持 zh-CN / en-US / ja-JP / ko-KR。')
      }
      payload.language = rawArgs.language
    }
    if (rawArgs.filename !== undefined) {
      if (typeof rawArgs.filename !== 'string' || /[\\/]/.test(rawArgs.filename) || rawArgs.filename.includes('..')) {
        return host.fail('INVALID_ARGUMENT', 'filename 仅允许纯文件名，禁止包含路径分隔符或 ..。')
      }
      const clean = rawArgs.filename.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
      if (!clean) return host.fail('INVALID_ARGUMENT', 'filename 清洗后为空。')
      payload.filename = clean
    }
    return host.dispatchDesktopAction('export_briefing_html', payload)
  }

  /** 写门控工具 trigger_local_sync：仅触发已预配置同步，不接受任何参数（路径/URL/口令必须由桌面端预先配置）。 */
export async function triggerLocalSync(host: HandlerHost, rawArgs: Record<string, unknown>): Promise<ToolEnvelope> {
    if (Object.keys(rawArgs).length > 0) {
      return host.fail(
        'INVALID_ARGUMENT',
        'trigger_local_sync 不接受任何参数；同步文件夹、WebDAV 地址与端到端口令必须由用户在桌面端「设置 → 数据与维护 → 同步与传输」预先配置。',
      )
    }
    return host.dispatchDesktopAction('trigger_local_sync', {})
  }

export function listFeedSyncAccountsRead(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
    const enabledOnly = args.enabledOnly === true
    const limit = clampInt(args.limit, 50, 1, 100)
    const accounts = dbOrThrow(host.withDb((db) => {
      const rows = host.rows(
        db,
        `SELECT id, provider, name, base_url, username, enabled, allow_lan_self_hosted,
                last_synced_at, last_success_at, last_error, consecutive_failures, cooldown_until,
                item_count, created_at, updated_at
         FROM feed_sync_accounts${enabledOnly ? ' WHERE enabled = 1' : ''}
         ORDER BY updated_at DESC, id ASC LIMIT ?`,
        [limit],
      )
      return rows.map((row) => ({
        id: asString(row.id),
        provider: asString(row.provider),
        name: asString(row.name),
        baseUrl: asString(row.base_url),
        username: asString(row.username),
        enabled: Number(row.enabled ?? 0) === 1,
        allowLanSelfHosted: Number(row.allow_lan_self_hosted ?? 0) === 1,
        lastSyncedAt: asString(row.last_synced_at) || undefined,
        lastSuccessAt: asString(row.last_success_at) || undefined,
        lastError: asString(row.last_error) || undefined,
        consecutiveFailures: Number(row.consecutive_failures ?? 0),
        cooldownUntil: asString(row.cooldown_until) || undefined,
        itemCount: Number(row.item_count ?? 0),
        createdAt: asString(row.created_at),
        updatedAt: asString(row.updated_at),
      }))
    }, [] as Array<Record<string, unknown>>))
    return {
      accounts,
      count: accounts.length,
      ...(accounts.length === 0
        ? { note: '本机尚未配置 FreshRSS / Miniflux 同步账号；可在桌面端「设置 → 信源与质量 → 高级采集与同步」添加（未配置不影响免费阅读）。' }
        : {}),
    }
  }

