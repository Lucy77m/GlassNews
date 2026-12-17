import { getObservedRadar } from '../backend/observed-radar'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { SourceProxyMode } from '../../src/contracts/source-routing'
import type { TopicCategory } from '../../src/contracts/glassnews'
import type { AgentApiSettings } from '../../src/contracts/agent'
import { AGENT_MCP_SERVER_VERSION, DEFAULT_AGENT_PORT } from '../../src/contracts/agent'
import type { TranslationTargetLang } from '../../src/contracts/translation'
import { isTranslationTargetLang } from '../../src/contracts/translation'
import type { FreeTranslationRequest, FreeTranslationRunResult } from '../free-translation'
import { runFreeDirectTranslation } from '../free-translation'
import type { FetchLike } from '../backend/net-client'
import { getBurstRadarSnapshot, getTopicSpreadTimeline } from '../backend/lifecycle'
import type { BurstRadarSnapshot } from '../../src/contracts/lifecycle'
import { sanitizeAutomationSettings } from '../../src/contracts/automation-settings'
import { SOURCE_PACKS, isPackSourceDisabled, listPackSourceIds } from '../../src/contracts/source-packs'
import { AGENT_WEBHOOK_PUSH_COOLDOWN_MS, validateAgentWebhookDigestArgs } from '../../src/contracts/webhook-push'
import { redactSensitivePayload, redactSensitiveText } from './redaction'
import { MCP_RESOURCE_MAP, getMcpPromptDefinition, getMcpToolDefinition, type McpPromptDefinition } from './tools-registry'
import { buildTopicProvenancePacket, RUMOR_NEUTRAL_DISCLAIMER } from '../backend/provenance'
import { listRumorTopics } from '../backend/rumor-engine'
import { buildSourceQualityReport } from '../backend/source-quality'
import { buildDossierPacket, buildDossierPacketForTopic, listDossiers } from '../backend/dossier-store'
import { buildCreatorBrief, buildResearchBrief } from '../../src/lib/creator-briefs'
import { buildCitationExport } from '../../src/lib/citation-export'
import type { CitationFormat, DossierEvidencePacket, DossierPlatform, DossierStatus } from '../../src/contracts/dossier'
import type { RumorDomain, RumorState } from '../../src/contracts/provenance'
import { askLocalLibrary, getTopicCoverage, type LibraryQaInput } from '../backend/library-qa'
import {
  SEARCH_PROVIDER_META,
  providerRequiresApiKey,
  searchWatchRowToFeed,
  webWatchRowToSource,
} from '../backend/r20-watch-rows'
import { isPrivateOrReservedHost } from '../backend/url-safety'
import { computeLocalReadingStats } from '../backend/reading-stats'
import { generateWeeklyReview } from '../backend/weekly-review'
import type { CopilotScopeKind, LibraryQaResult, SearchWatchProviderId } from '../../src/contracts/r20'
import { isSearchWatchProviderId } from '../../src/contracts/r20'

export type ToolErrorCode =
  | 'INVALID_ARGUMENT'
  | 'UNKNOWN_TOOL'
  | 'UNKNOWN_RESOURCE'
  | 'NOT_FOUND'
  | 'WRITE_DISABLED'
  | 'WEBHOOK_DISABLED'
  | 'WEBHOOK_RATE_LIMITED'
  | 'WEBHOOK_DELIVERY_FAILED'
  | 'AI_DISABLED'
  | 'DESKTOP_REQUIRED'
  | 'DESKTOP_AUTH_FAILED'
  | 'DESKTOP_ACTION_FAILED'
  | 'SYNC_COOLDOWN'
  | 'ARTICLE_NOT_CACHED'
  | 'TRANSLATION_FAILED'
  | 'MODEL_REQUIRED'
  | 'INTERNAL_ERROR'

export interface ToolError {
  code: ToolErrorCode | string
  message: string
}

export type ToolEnvelope<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: ToolError }

export class ToolFailure extends Error {
  readonly code: ToolErrorCode
  constructor(code: ToolErrorCode, message: string) {
    super(message)
    this.name = 'ToolFailure'
    this.code = code
  }
}

export type DesktopToolAction = (args: Record<string, unknown>) => Promise<unknown>

export interface CoreServiceOptions {
  dataDir?: string
  dbPath?: string
  settings?: unknown
  fetchImpl?: FetchLike
  freeTranslate?: (request: FreeTranslationRequest) => Promise<FreeTranslationRunResult>
  desktopActions?: Partial<Record<string, DesktopToolAction>>
  agentToken?: string
  desktopBaseUrl?: string
  cooldownMs?: number
  now?: () => number
}

type Row = Record<string, unknown>

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function asStringArray(value: unknown, maxItems = 50): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, maxItems)
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(numeric)))
}

export function resolveGlassNewsDataDir(explicit?: string): string {
  if (explicit && explicit.trim()) return resolve(explicit.trim())
  const fromEnv = process.env.GLASSNEWS_DATA_DIR?.trim()
  if (fromEnv) return resolve(fromEnv)
  const home = homedir()
  const candidates: string[] = []
  if (process.platform === 'win32') {
    const base = process.env.APPDATA?.trim() || join(home, 'AppData', 'Roaming')
    candidates.push(join(base, 'GlassNews'), join(base, 'glassnews'))
  } else if (process.platform === 'darwin') {
    const base = join(home, 'Library', 'Application Support')
    candidates.push(join(base, 'GlassNews'), join(base, 'glassnews'))
  } else {
    const base = process.env.XDG_CONFIG_HOME?.trim() || join(home, '.config')
    candidates.push(join(base, 'GlassNews'), join(base, 'glassnews'))
  }
  return candidates.find((dir) => existsSync(join(dir, 'glassnews.db')) || existsSync(join(dir, 'settings.json'))) ?? candidates[0]
}

const TOPIC_CATEGORIES = new Set(['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'])

/**
 * 纯 Node 本地数据服务：直接读取本机 SQLite（WAL + busy_timeout=5000）与 settings.json，
 * 为 Stdio MCP / CLI / 桌面回环 HTTP 提供只读查询、正文清洗读取与免费直译；
 * 写 / 同步 / AI 动作受设置门控并桥接桌面端回环服务，出口统一经过硬脱敏。
 */
export class GlassNewsCoreService {
  private readonly options: CoreServiceOptions
  private readonly dataDir: string
  private lastSyncAt = 0
  private readonly webhookPushAt = new Map<string, number>()

  constructor(options: CoreServiceOptions = {}) {
    this.options = options
    this.dataDir = resolveGlassNewsDataDir(options.dataDir)
  }

  getDataDir(): string {
    return this.dataDir
  }

  getDbPath(): string {
    return this.options.dbPath ?? join(this.dataDir, 'glassnews.db')
  }

  getSettings(): Record<string, unknown> {
    if (this.options.settings !== undefined) return asRecord(this.options.settings)
    const path = join(this.dataDir, 'settings.json')
    if (!existsSync(path)) return {}
    try {
      return asRecord(JSON.parse(readFileSync(path, 'utf8')))
    } catch {
      return {}
    }
  }

  getAgentSettings(): Required<AgentApiSettings> {
    const raw = asRecord(this.getSettings().agentApi)
    return {
      enabled: raw.enabled === true,
      port: Number.isInteger(Number(raw.port)) && Number(raw.port) >= 1024 && Number(raw.port) <= 65535
        ? Number(raw.port)
        : DEFAULT_AGENT_PORT,
      allowWrites: raw.allowWrites === true,
      allowAiExecution: raw.allowAiExecution === true,
      allowWebhookPush: raw.allowWebhookPush === true,
    }
  }

  getSourceProxyModes(): Record<string, SourceProxyMode> {
    const modes = asRecord(asRecord(this.getSettings().sources).sourceProxyModes)
    const out: Record<string, SourceProxyMode> = {}
    for (const [key, value] of Object.entries(modes)) {
      if (value === 'auto' || value === 'direct' || value === 'proxy') out[key] = value
    }
    return out
  }

  private withDb<T>(handler: (db: DatabaseSync) => T, fallback: T): T {
    const dbPath = this.getDbPath()
    if (!existsSync(dbPath)) return fallback
    let db: DatabaseSync | null = null
    try {
      db = new DatabaseSync(dbPath)
      db.exec('PRAGMA busy_timeout = 5000;')
      try {
        db.exec('PRAGMA journal_mode = WAL;')
      } catch {
        // read-only media or busy writer — reads still work under WAL.
      }
      return handler(db)
    } catch {
      return fallback
    } finally {
      try {
        db?.close()
      } catch {
        // ignore close failures
      }
    }
  }

  private rows(db: DatabaseSync, sql: string, params: Array<string | number | null> = []): Row[] {
    try {
      return db.prepare(sql).all(...params) as Row[]
    } catch {
      return []
    }
  }

  private row(db: DatabaseSync, sql: string, params: Array<string | number | null> = []): Row | undefined {
    try {
      return db.prepare(sql).get(...params) as Row | undefined
    } catch {
      return undefined
    }
  }

  private nowMs(): number {
    return this.options.now ? this.options.now() : Date.now()
  }

  private fail(code: ToolErrorCode, message: string): ToolEnvelope {
    return { ok: false, error: { code, message } }
  }

  private success(data: unknown): ToolEnvelope {
    return { ok: true, data: redactSensitivePayload(data) }
  }

  private redactEnvelope(envelope: ToolEnvelope): ToolEnvelope {
    if (envelope.ok) return { ok: true, data: redactSensitivePayload(envelope.data) }
    return { ok: false, error: { code: envelope.error.code, message: redactSensitiveText(envelope.error.message) } }
  }

  async callTool(name: string, rawArgs: unknown = {}): Promise<ToolEnvelope> {
    const definition = getMcpToolDefinition(name)
    if (!definition) return this.fail('UNKNOWN_TOOL', `未知工具：${name}`)
    const args = asRecord(rawArgs)
    try {
      if (definition.access === 'write') {
        const agent = this.getAgentSettings()
        if (!agent.allowWrites) {
          return this.fail('WRITE_DISABLED', '写操作未授权：请在桌面端「设置 → Agent 与 MCP」开启「允许工作台写操作」，并由用户明确确认后再执行。')
        }
        if (name === 'trigger_sync') return await this.triggerSync(args)
        if (name === 'save_search_watch') return await this.saveSearchWatch(args)
        if (name === 'export_briefing_html') return await this.exportBriefingHtml(args)
        if (name === 'trigger_local_sync') return await this.triggerLocalSync(args)
        return await this.dispatchDesktopAction(name, args)
      }
      if (definition.access === 'webhook') {
        const agent = this.getAgentSettings()
        if (!agent.allowWebhookPush) {
          return this.fail('WEBHOOK_DISABLED', 'Webhook 推送未授权：请在桌面端「设置 → Agent 与 MCP」开启「允许 Agent 向已配置的 Webhook 渠道推送摘要」，并由用户明确确认后再执行。')
        }
        if (name === 'send_webhook_digest') return await this.sendWebhookDigest(args)
        return this.fail('UNKNOWN_TOOL', `未知工具：${name}`)
      }
      if (definition.access === 'ai') {
        const agent = this.getAgentSettings()
        if (!agent.allowAiExecution) {
          return this.fail('AI_DISABLED', 'AI 执行未授权：请在桌面端「设置 → Agent 与 MCP」开启「允许触发 AI 工具」，并确认已配置 BYOK/Ollama 且已获用户同意。')
        }
        return await this.dispatchDesktopAction(name, args)
      }
      const data = await this.executeReadTool(name, args)
      return this.success(data)
    } catch (error) {
      if (error instanceof ToolFailure) return this.fail(error.code, error.message)
      return this.fail('INTERNAL_ERROR', redactSensitiveText(error instanceof Error ? error.message : String(error)))
    }
  }

  async readResource(uri: string): Promise<ToolEnvelope> {
    if (!MCP_RESOURCE_MAP.has(uri)) return this.fail('UNKNOWN_RESOURCE', `未知资源：${uri}`)
    try {
      let data: unknown
      if (uri === 'glassnews://status') data = this.readStatus()
      else if (uri === 'glassnews://sources') data = await this.executeReadTool('get_source_health', {})
      else if (uri === 'glassnews://briefing/today') data = await this.executeReadTool('get_daily_briefing', {})
      else if (uri === 'glassnews://filters') data = this.readFilters()
      else if (uri === 'glassnews://dossiers') data = await this.executeReadTool('list_dossiers', { limit: 50 })
      else if (uri === 'glassnews://watches') data = this.readWatchesOverview()
      else if (uri === 'glassnews://reading-stats') data = await this.executeReadTool('get_reading_stats', { days: 7 })
      return { ok: true, data: redactSensitivePayload(data) }
    } catch (error) {
      if (error instanceof ToolFailure) return this.fail(error.code, error.message)
      return this.fail('INTERNAL_ERROR', redactSensitiveText(error instanceof Error ? error.message : String(error)))
    }
  }

  private readStatus(): Record<string, unknown> {
    const dbInfo = this.withDb((db) => {
      const versionRow = this.row(db, "SELECT value FROM schema_meta WHERE key = 'version'")
      const topics = this.row(db, 'SELECT COUNT(*) AS n FROM topics')
      const sources = this.row(db, 'SELECT COUNT(*) AS n FROM sources')
      const feeds = this.row(db, 'SELECT COUNT(*) AS n FROM feeds')
      return {
        schemaVersion: Number(versionRow?.value ?? 0) || undefined,
        topics: Number(topics?.n ?? 0),
        sources: Number(sources?.n ?? 0),
        feeds: Number(feeds?.n ?? 0),
      }
    }, { schemaVersion: undefined as number | undefined, topics: 0, sources: 0, feeds: 0 })
    const agent = this.getAgentSettings()
    return {
      app: 'GlassNews',
      version: AGENT_MCP_SERVER_VERSION,
      dbReady: existsSync(this.getDbPath()),
      schemaVersion: dbInfo.schemaVersion,
      counts: { topics: dbInfo.topics, sources: dbInfo.sources, feeds: dbInfo.feeds },
      permissions: {
        allowWrites: agent.allowWrites,
        allowAiExecution: agent.allowAiExecution,
        allowWebhookPush: agent.allowWebhookPush,
      },
      mcpEndpointEnabled: agent.enabled,
      mcpPort: agent.port,
    }
  }

  private readFilters(): Record<string, unknown> {
    const settings = this.getSettings()
    const sources = asRecord(settings.sources)
    const navigation = asRecord(settings.navigation)
    return {
      mutedKeywords: asStringArray(sources.mutedKeywords, 100),
      boostKeywords: asStringArray(sources.boostKeywords, 100),
      customTopics: Array.isArray(navigation.customTopics) ? navigation.customTopics.slice(0, 50) : [],
    }
  }

  private async dispatchDesktopAction(name: string, args: Record<string, unknown>): Promise<ToolEnvelope> {
    const action = this.options.desktopActions?.[name]
    if (action) {
      try {
        const result = await action(args)
        if (result && typeof result === 'object' && 'ok' in (result as Record<string, unknown>)) {
          return this.redactEnvelope(result as ToolEnvelope)
        }
        return this.success(result)
      } catch (error) {
        if (error instanceof ToolFailure) return this.fail(error.code, error.message)
        return this.fail('DESKTOP_ACTION_FAILED', redactSensitiveText(error instanceof Error ? error.message : String(error)))
      }
    }
    const token = this.options.agentToken ?? process.env.GLASSNEWS_AGENT_TOKEN?.trim()
    const port = this.getAgentSettings().port || DEFAULT_AGENT_PORT
    const baseUrl = (this.options.desktopBaseUrl ?? `http://127.0.0.1:${port}`).replace(/\/+$/, '')
    if (token) {
      try {
        const fetcher: FetchLike = this.options.fetchImpl ?? (globalThis.fetch as FetchLike)
        const response = await fetcher(`${baseUrl}/api/v1/${encodeURIComponent(name)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(args),
          signal: AbortSignal.timeout(8000),
        })
        if (response.ok) {
          const payload = (await response.json()) as ToolEnvelope
          if (payload && typeof payload === 'object' && 'ok' in payload) return this.redactEnvelope(payload)
        }
        if (response.status === 401 || response.status === 403) {
          return this.fail('DESKTOP_AUTH_FAILED', '桌面端 Agent 令牌校验失败，请在设置页轮换令牌并重新复制带令牌配置。')
        }
      } catch {
        // fall through to DESKTOP_REQUIRED
      }
    }
    return this.fail(
      'DESKTOP_REQUIRED',
      '该操作需要 GlassNews 桌面端正在运行：请开启「设置 → Agent 与 MCP」本地回环端点，并使用设置页复制的带令牌 MCP / CLI 配置调用。',
    )
  }

  private async triggerSync(args: Record<string, unknown>): Promise<ToolEnvelope> {
    const now = this.nowMs()
    const cooldownMs = this.options.cooldownMs ?? 15_000
    if (this.lastSyncAt > 0 && now - this.lastSyncAt < cooldownMs) {
      const waitSeconds = Math.max(1, Math.ceil((cooldownMs - (now - this.lastSyncAt)) / 1000))
      return this.fail('SYNC_COOLDOWN', `同步冷却中，请等待 ${waitSeconds} 秒后再触发刷新。`)
    }
    const mode = args.networkMode === 'global' ? 'global' : args.networkMode === 'cn-direct' ? 'cn-direct' : undefined
    this.lastSyncAt = now
    return this.dispatchDesktopAction('trigger_sync', mode ? { ...args, networkMode: mode } : args)
  }

  /**
   * 写门控工具 save_search_watch：在转发桌面端前先做本地硬校验——
   * 拒绝任何凭据字段与私网/回环/元数据模板地址，仅白名单透传安全参数。
   */
  private async saveSearchWatch(rawArgs: Record<string, unknown>): Promise<ToolEnvelope> {
    for (const key of Object.keys(rawArgs)) {
      if (/(api[-_]?key|secret|token|password|credential|authorization)/i.test(key)) {
        return this.fail(
          'INVALID_ARGUMENT',
          'save_search_watch 不接受任何 API Key、令牌或凭据字段；BYOK 搜索源密钥请由用户在桌面端设置页通过系统密钥环保存。',
        )
      }
    }
    const name = asString(rawArgs.name).trim().slice(0, 80)
    const query = asString(rawArgs.query).trim().slice(0, 200)
    if (!name) return this.fail('INVALID_ARGUMENT', 'name 必填。')
    if (!query) return this.fail('INVALID_ARGUMENT', 'query 必填。')
    const payload: Record<string, unknown> = { name, query }
    const feedId = asString(rawArgs.feedId).trim().slice(0, 120)
    if (feedId) payload.feedId = feedId
    if (rawArgs.provider !== undefined) {
      if (!isSearchWatchProviderId(rawArgs.provider)) {
        return this.fail('INVALID_ARGUMENT', 'provider 不受支持。')
      }
      payload.provider = rawArgs.provider
    }
    if (rawArgs.customTemplateUrl !== undefined) {
      const template = asString(rawArgs.customTemplateUrl).trim().slice(0, 512)
      if (template) {
        if (!template.includes('{query}')) {
          return this.fail('INVALID_ARGUMENT', 'customTemplateUrl 必须包含 {query} 占位符。')
        }
        try {
          const parsed = new URL(template.replaceAll('{query}', 'test'))
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('unsafe protocol')
          if (parsed.username || parsed.password) throw new Error('credentials not allowed')
          if (!parsed.hostname || isPrivateOrReservedHost(parsed.hostname)) throw new Error('private host')
          const blockedPorts = new Set(['22', '23', '25', '3306', '5432', '6379', '11211', '27017'])
          if (parsed.port && blockedPorts.has(parsed.port)) throw new Error('blocked port')
        } catch {
          return this.fail('INVALID_ARGUMENT', 'customTemplateUrl 仅允许公网 http/https 地址，禁止回环、私网或云元数据地址。')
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
        return this.fail('INVALID_ARGUMENT', 'category 不受支持。')
      }
      payload.category = rawArgs.category
    }
    if (rawArgs.region !== undefined) {
      if (rawArgs.region !== 'cn' && rawArgs.region !== 'global') {
        return this.fail('INVALID_ARGUMENT', 'region 仅支持 cn 或 global。')
      }
      payload.region = rawArgs.region
    }
    if (rawArgs.enabled !== undefined) payload.enabled = rawArgs.enabled === true
    if (rawArgs.dailyQuotaLimit !== undefined) {
      payload.dailyQuotaLimit = clampInt(rawArgs.dailyQuotaLimit, 20, 1, 200)
    }
    return this.dispatchDesktopAction('save_search_watch', payload)
  }

  /**
   * 写门控工具 export_briefing_html：本地硬校验白名单参数（拒绝任何路径/凭据字段），
   * 仅允许桌面端写入已绑定 Vault 的 Briefings 子目录。
   */
  private async exportBriefingHtml(rawArgs: Record<string, unknown>): Promise<ToolEnvelope> {
    const allowed = new Set(['kind', 'dateKey', 'weekKey', 'topicId', 'articleUrl', 'paperTheme', 'language', 'filename'])
    for (const key of Object.keys(rawArgs)) {
      if (!allowed.has(key)) {
        return this.fail('INVALID_ARGUMENT', `export_briefing_html 不支持参数 ${key}；禁止传入任意文件系统路径、目录或凭据字段。`)
      }
    }
    const kind = rawArgs.kind
    if (kind !== 'daily' && kind !== 'weekly' && kind !== 'article') {
      return this.fail('INVALID_ARGUMENT', 'kind 必须为 daily、weekly 或 article。')
    }
    const payload: Record<string, unknown> = { kind }
    if (rawArgs.dateKey !== undefined) {
      if (typeof rawArgs.dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rawArgs.dateKey.trim())) {
        return this.fail('INVALID_ARGUMENT', 'dateKey 格式应为 YYYY-MM-DD。')
      }
      payload.dateKey = rawArgs.dateKey.trim()
    }
    if (rawArgs.weekKey !== undefined) {
      if (typeof rawArgs.weekKey !== 'string' || !/^\d{4}-W\d{2}$/.test(rawArgs.weekKey.trim())) {
        return this.fail('INVALID_ARGUMENT', 'weekKey 格式应为 YYYY-Www。')
      }
      payload.weekKey = rawArgs.weekKey.trim()
    }
    if (rawArgs.topicId !== undefined) {
      if (typeof rawArgs.topicId !== 'string' || !rawArgs.topicId.trim() || rawArgs.topicId.trim().length > 160) {
        return this.fail('INVALID_ARGUMENT', 'topicId 无效。')
      }
      payload.topicId = rawArgs.topicId.trim()
    }
    if (rawArgs.articleUrl !== undefined) {
      if (typeof rawArgs.articleUrl !== 'string') return this.fail('INVALID_ARGUMENT', 'articleUrl 无效。')
      let parsed: URL
      try {
        parsed = new URL(rawArgs.articleUrl.trim())
      } catch {
        return this.fail('INVALID_ARGUMENT', 'articleUrl 必须是合法的 http/https 地址。')
      }
      if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
        return this.fail('INVALID_ARGUMENT', 'articleUrl 仅支持不含内嵌凭据的 http/https 地址。')
      }
      payload.articleUrl = parsed.toString().slice(0, 1024)
    }
    if (rawArgs.paperTheme !== undefined) {
      const themes = ['studio-white', 'ivory-carbon', 'newsprint-burgundy', 'stone-pine', 'charcoal-ink']
      if (typeof rawArgs.paperTheme !== 'string' || !themes.includes(rawArgs.paperTheme)) {
        return this.fail('INVALID_ARGUMENT', 'paperTheme 不受支持。')
      }
      payload.paperTheme = rawArgs.paperTheme
    }
    if (rawArgs.language !== undefined) {
      const langs = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR']
      if (typeof rawArgs.language !== 'string' || !langs.includes(rawArgs.language)) {
        return this.fail('INVALID_ARGUMENT', 'language 仅支持 zh-CN / en-US / ja-JP / ko-KR。')
      }
      payload.language = rawArgs.language
    }
    if (rawArgs.filename !== undefined) {
      if (typeof rawArgs.filename !== 'string' || /[\\/]/.test(rawArgs.filename) || rawArgs.filename.includes('..')) {
        return this.fail('INVALID_ARGUMENT', 'filename 仅允许纯文件名，禁止包含路径分隔符或 ..。')
      }
      const clean = rawArgs.filename.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
      if (!clean) return this.fail('INVALID_ARGUMENT', 'filename 清洗后为空。')
      payload.filename = clean
    }
    return this.dispatchDesktopAction('export_briefing_html', payload)
  }

  /** 写门控工具 trigger_local_sync：仅触发已预配置同步，不接受任何参数（路径/URL/口令必须由桌面端预先配置）。 */
  private async triggerLocalSync(rawArgs: Record<string, unknown>): Promise<ToolEnvelope> {
    if (Object.keys(rawArgs).length > 0) {
      return this.fail(
        'INVALID_ARGUMENT',
        'trigger_local_sync 不接受任何参数；同步文件夹、WebDAV 地址与端到端口令必须由用户在桌面端「设置 → 诊断与维护」预先配置。',
      )
    }
    return this.dispatchDesktopAction('trigger_local_sync', {})
  }

  private listFeedSyncAccountsRead(args: Record<string, unknown>): Record<string, unknown> {
    const enabledOnly = args.enabledOnly === true
    const limit = clampInt(args.limit, 50, 1, 100)
    const accounts = this.withDb((db) => {
      const rows = this.rows(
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
    }, [] as Array<Record<string, unknown>>)
    return {
      accounts,
      count: accounts.length,
      ...(accounts.length === 0
        ? { note: '本机尚未配置 FreshRSS / Miniflux 同步账号；可在桌面端「设置 → 信源与网络」添加（未配置不影响免费阅读）。' }
        : {}),
    }
  }

  private getReadingStatsRead(args: Record<string, unknown>): Record<string, unknown> {
    const days = args.days === 30 ? 30 : 7
    const stats = this.withDb(
      (db) => computeLocalReadingStats(db, { days, now: new Date(this.nowMs()), dbInfo: db }),
      null,
    )
    if (!stats) {
      return { stats: null, note: '本机尚未初始化 GlassNews 本地数据库；请先运行桌面端完成一次同步。' }
    }
    return { stats }
  }

  private generateWeeklyReviewRead(args: Record<string, unknown>): Record<string, unknown> {
    const weekKeyRaw = asString(args.weekKey).trim()
    if (weekKeyRaw && !/^\d{4}-W\d{2}$/.test(weekKeyRaw)) {
      throw new ToolFailure('INVALID_ARGUMENT', 'weekKey 格式应为 YYYY-Www（如 2026-W51）。')
    }
    const maxTopics = clampInt(args.maxTopics, 10, 3, 20)
    const review = this.withDb(
      (db) => generateWeeklyReview(db, {
        ...(weekKeyRaw ? { weekKey: weekKeyRaw } : {}),
        now: new Date(this.nowMs()),
        persist: false,
        maxTopics,
      }),
      null,
    )
    if (!review) {
      return { review: null, note: '本机尚未初始化 GlassNews 本地数据库；请先运行桌面端完成一次同步。' }
    }
    return { review, persisted: false, note: '只读生成：未写入 weekly_reviews 表。' }
  }

  private askLocalLibraryRead(args: Record<string, unknown>): Record<string, unknown> {
    const selectionText = asString(args.selectionText).trim().slice(0, 2000)
    const query = asString(args.query).trim() || selectionText.slice(0, 120)
    if (!query) throw new ToolFailure('INVALID_ARGUMENT', 'query 必填。')
    const scopeEntityId = asString(args.scopeEntityId).trim().slice(0, 200)
    const scopeUrl = asString(args.scopeUrl).trim().slice(0, 1000)
    const rawScope = asString(args.scopeKind)
    const scopeKind: CopilotScopeKind =
      rawScope === 'query' || rawScope === 'selection' || rawScope === 'topic' || rawScope === 'article'
        ? rawScope
        : scopeEntityId
          ? 'topic'
          : scopeUrl
            ? 'article'
            : selectionText
              ? 'selection'
              : 'query'
    const nowIso = new Date(this.nowMs()).toISOString()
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
    return this.withDb((db) => askLocalLibrary(db, input, nowIso), fallback) as unknown as Record<string, unknown>
  }

  private getTopicCoverageRead(args: Record<string, unknown>): Record<string, unknown> {
    const topicId = asString(args.topicId).trim()
    if (!topicId) throw new ToolFailure('INVALID_ARGUMENT', 'topicId 必填。')
    const coverage = this.withDb((db) => getTopicCoverage(db, topicId), null)
    if (!coverage) throw new ToolFailure('NOT_FOUND', `未找到议题：${topicId}`)
    return coverage as unknown as Record<string, unknown>
  }

  private listWebWatchesRead(args: Record<string, unknown>): Record<string, unknown> {
    const enabledOnly = args.enabledOnly === true
    const limit = clampInt(args.limit, 50, 1, 100)
    const rows = this.withDb((db) => this.rows(db, 'SELECT * FROM web_watch_sources ORDER BY updated_at DESC'), [])
    const all = rows.map((row) => webWatchRowToSource(row))
    const webWatches = (enabledOnly ? all.filter((item) => item.enabled) : all).slice(0, limit)
    return {
      total: webWatches.length,
      webWatches,
      ...(webWatches.length === 0
        ? { note: '本机尚未配置无脚本网页监测源；可在桌面端「设置 → 信源」用可视化点选向导创建。' }
        : {}),
    }
  }

  private listSearchWatchesRead(args: Record<string, unknown>): Record<string, unknown> {
    const enabledOnly = args.enabledOnly === true
    const provider = isSearchWatchProviderId(args.provider) ? (args.provider as SearchWatchProviderId) : undefined
    const limit = clampInt(args.limit, 50, 1, 100)
    const rows = this.withDb((db) => this.rows(db, 'SELECT * FROM search_watch_feeds ORDER BY updated_at DESC'), [])
    const all = rows.map((row) => searchWatchRowToFeed(row))
    const searchWatches = all
      .filter((feed) => (!enabledOnly || feed.enabled) && (!provider || feed.provider === provider))
      .slice(0, limit)
      .map((feed) => ({ ...feed, requiresUserKey: providerRequiresApiKey(feed.provider) }))
    return {
      total: searchWatches.length,
      searchWatches,
      providers: SEARCH_PROVIDER_META.map((meta) => ({ id: meta.id, kind: meta.kind, requiresUserKey: meta.requiresApiKey })),
      ...(searchWatches.length === 0
        ? { note: '本机尚未配置主题搜索追踪源；可在桌面端「设置 → 信源」创建（默认 bing-news-rss 零 Key 可用）。' }
        : {}),
    }
  }

  private readWatchesOverview(): Record<string, unknown> {
    const web = this.listWebWatchesRead({ limit: 100 })
    const search = this.listSearchWatchesRead({ limit: 100 })
    const webWatches = Array.isArray(web.webWatches) ? (web.webWatches as unknown[]) : []
    const searchWatches = Array.isArray(search.searchWatches) ? (search.searchWatches as unknown[]) : []
    return {
      webWatches,
      searchWatches,
      providers: Array.isArray(search.providers) ? search.providers : [],
      counts: { webWatches: webWatches.length, searchWatches: searchWatches.length },
    }
  }

  private async executeReadTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    switch (name) {
      case 'resolve_date_range':
        return this.resolveDateRange(args)
      case 'get_trending_topics':
        return this.getTrendingTopics(args)
      case 'get_topic_detail':
        return this.getTopicDetail(args)
      case 'search_news':
        return this.searchNews(args)
      case 'read_article':
        return this.readArticle(args)
      case 'translate_text':
        return this.translateText(args)
      case 'get_github_trending':
        return this.getGithubTrending(args)
      case 'get_daily_briefing':
        return this.getDailyBriefing(args)
      case 'list_highlights':
        return this.listHighlights(args)
      case 'list_watchlist':
        return this.listWatchlist(args)
      case 'get_source_health':
        return this.getSourceHealth()
      case 'list_feeds':
        return this.listFeeds()
      case 'get_topic_timeline':
        return this.getTopicTimeline(args)
      case 'get_burst_radar':
        return this.getBurstRadar(args)
      case 'list_rules':
        return this.listRules()
      case 'list_source_packs':
        return this.listSourcePacks()
      case 'list_webhook_channels':
        return this.listWebhookChannels()
      case 'list_rumors':
        return this.listRumors(args)
      case 'get_topic_provenance':
        return this.getTopicProvenance(args)
      case 'get_source_quality':
        return this.getSourceQuality(args)
      case 'list_dossiers':
        return this.listDossiersRead(args)
      case 'get_dossier_packet':
        return this.getDossierPacketRead(args)
      case 'build_creator_brief':
        return this.buildCreatorBriefRead(args)
      case 'ask_local_library':
        return this.askLocalLibraryRead(args)
      case 'get_topic_coverage':
        return this.getTopicCoverageRead(args)
      case 'list_web_watches':
        return this.listWebWatchesRead(args)
      case 'list_search_watches':
        return this.listSearchWatchesRead(args)
      case 'list_feed_sync_accounts':
        return this.listFeedSyncAccountsRead(args)
      case 'get_reading_stats':
        return this.getReadingStatsRead(args)
      case 'generate_weekly_review':
        return this.generateWeeklyReviewRead(args)
      default:
        throw new ToolFailure('UNKNOWN_TOOL', `未知工具：${name}`)
    }
  }

  private resolveDateRange(args: Record<string, unknown>): Record<string, unknown> {
    const now = new Date(this.nowMs())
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

  private getTrendingTopics(args: Record<string, unknown>): Record<string, unknown> {
    const limit = clampInt(args.limit, 10, 1, 50)
    const category = typeof args.category === 'string' && TOPIC_CATEGORIES.has(args.category) ? args.category : undefined
    const hours = args.hours !== undefined ? clampInt(args.hours, 24, 1, 24 * 30) : undefined
    const sinceIso = hours ? new Date(this.nowMs() - hours * 3_600_000).toISOString() : undefined
    const where: string[] = []
    const params: Array<string | number> = []
    if (category) { where.push('category = ?'); params.push(category) }
    if (sinceIso) { where.push('updated_at >= ?'); params.push(sinceIso) }
    const sql = `SELECT id, headline, neutral_summary, category, heat_index, temperature_gap_score, temperature_gap_label, updated_at FROM topics${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY heat_index DESC, updated_at DESC LIMIT ?`
    params.push(limit)
    const rows = this.withDb((db) => this.rows(db, sql, params), [])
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

  private getTopicDetail(args: Record<string, unknown>): Record<string, unknown> {
    const topicId = asString(args.topicId).trim()
    if (!topicId) throw new ToolFailure('INVALID_ARGUMENT', 'topicId 必填。')
    const detail = this.withDb((db) => {
      const topic = this.row(db, 'SELECT * FROM topics WHERE id = ?', [topicId])
      if (!topic) return null
      const sourceRows = this.rows(db,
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
    }, null)
    if (!detail) throw new ToolFailure('NOT_FOUND', `未找到议题：${topicId}`)
    return detail as unknown as Record<string, unknown>
  }

  private searchNews(args: Record<string, unknown>): Record<string, unknown> {
    const query = asString(args.query).trim()
    if (!query) throw new ToolFailure('INVALID_ARGUMENT', 'query 必填。')
    const limit = clampInt(args.limit, 10, 1, 50)
    const like = `%${query.replace(/[%_]/g, '')}%`
    const results: Array<Record<string, unknown>> = []
    const seen = new Set<string>()
    this.withDb((db) => {
      for (const doc of this.rows(db,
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
      for (const source of this.rows(db,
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
    }, null)
    return { query, results: results.slice(0, limit), total: results.length }
  }

  private readArticle(args: Record<string, unknown>): Record<string, unknown> {
    const url = asString(args.url).trim()
    if (!url) throw new ToolFailure('INVALID_ARGUMENT', 'url 必填。')
    const maxChars = clampInt(args.maxChars, 6000, 200, 20_000)
    const urlHash = createHash('sha256').update(url).digest('hex').slice(0, 20)
    const doc = this.withDb((db) => {
      return this.row(db, 'SELECT * FROM article_cache WHERE url = ? OR url_hash = ? LIMIT 1', [url, urlHash])
    }, undefined)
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

  private async translateText(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const text = asString(args.text).trim()
    if (!text) throw new ToolFailure('INVALID_ARGUMENT', 'text 必填。')
    if (text.length > 4000) throw new ToolFailure('INVALID_ARGUMENT', 'text 最长 4000 字符。')
    const targetLang: TranslationTargetLang = isTranslationTargetLang(args.targetLang) ? args.targetLang : 'zh-CN'
    const request: FreeTranslationRequest = {
      targetLang,
      glossary: [],
      units: [{ unitId: 'text-1', text, fieldKind: 'paragraph' }],
    }
    const result: FreeTranslationRunResult = this.options.freeTranslate
      ? await this.options.freeTranslate(request)
      : await runFreeDirectTranslation(request, { fetchImpl: this.options.fetchImpl })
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

  private getGithubTrending(args: Record<string, unknown>): Record<string, unknown> {
    const limit = clampInt(args.limit, 10, 1, 50)
    const language = asString(args.language).trim().toLowerCase()
    const caches = this.withDb((db) => this.rows(db,
      "SELECT key, payload, fetched_at, source FROM github_list_cache WHERE key LIKE 'trending%' ORDER BY fetched_at DESC LIMIT 6",
    ), [])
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

  private getDailyBriefing(args: Record<string, unknown>): Record<string, unknown> {
    const date = asString(args.date).trim()
    const briefing = this.withDb((db) => {
      if (date) return this.row(db, 'SELECT * FROM daily_briefings WHERE date_key = ? LIMIT 1', [date])
      return this.row(db, 'SELECT * FROM daily_briefings ORDER BY date_key DESC LIMIT 1')
    }, undefined)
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

  private listHighlights(args: Record<string, unknown>): Record<string, unknown> {
    const limit = clampInt(args.limit, 20, 1, 100)
    const url = asString(args.url).trim()
    const rows = this.withDb((db) => {
      if (url) {
        return this.rows(db,
          'SELECT * FROM article_highlights WHERE article_url = ? OR normalized_url = ? ORDER BY created_at DESC LIMIT ?',
          [url, url, limit])
      }
      return this.rows(db, 'SELECT * FROM article_highlights ORDER BY created_at DESC LIMIT ?', [limit])
    }, [])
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

  private listWatchlist(args: Record<string, unknown>): Record<string, unknown> {
    const limit = clampInt(args.limit, 20, 1, 100)
    const payload = this.withDb((db) => {
      const row = this.row(db, 'SELECT payload FROM workspace_state LIMIT 1')
      return row ? asRecord(JSON.parse(asString(row.payload, '{}')) as unknown) : {}
    }, {})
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

  private getSourceHealth(): Record<string, unknown> {
    const { adapters, feeds } = this.withDb((db) => {
      const adapterRows = this.rows(db, 'SELECT * FROM source_adapters_state ORDER BY adapter_id')
      const feedRows = this.rows(db, 'SELECT * FROM feeds ORDER BY url')
      return { adapters: adapterRows, feeds: feedRows }
    }, { adapters: [], feeds: [] })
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
      checkedAt: new Date(this.nowMs()).toISOString(),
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

  private listFeeds(): Record<string, unknown> {
    const rows = this.withDb((db) => this.rows(db,
      'SELECT id, url, title, enabled, last_synced_at, last_success_at, last_error, error_kind, consecutive_failures, cooldown_until FROM feeds ORDER BY url',
    ), [])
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

  private getTopicTimeline(args: Record<string, unknown>): Record<string, unknown> {
    const topicId = asString(args.topicId).trim()
    if (!topicId) throw new ToolFailure('INVALID_ARGUMENT', 'topicId 必填。')
    const limit = clampInt(args.limit, 12, 1, 50)
    const result = this.withDb((db) => {
      try {
        const timeline = getTopicSpreadTimeline(topicId, db, {
          includeRankSeries: true,
          exclude: Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'evidence_exclusions'").get()),
          domesticOnly: asRecord(this.getSettings().sources).networkMode === 'cn-direct',
        })
        if (!timeline) return this.buildBasicTopicTimeline(db, topicId)
        const hops = timeline.hops.slice(0, limit)
        const rankSeriesBySourceId: Record<string, unknown> = {}
        for (const [sourceId, series] of Object.entries(timeline.rankSeriesBySourceId)) {
          rankSeriesBySourceId[sourceId] = series.slice(-Math.max(1, Math.min(limit, 24)))
        }
        return { ...timeline, hops, rankSeriesBySourceId }
      } catch {
        return this.buildBasicTopicTimeline(db, topicId)
      }
    }, null)
    if (!result) throw new ToolFailure('NOT_FOUND', `未找到议题：${topicId}`)
    return result
  }

  /** v13 旧库缺少 lifecycle 列时的最小可用扩散时间线（按平台聚合首见时间）。 */
  private buildBasicTopicTimeline(db: DatabaseSync, topicId: string): Record<string, unknown> | null {
    const rows = this.rows(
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
      const firstSeenAt = asString(lead.published_at) || asString(lead.captured_at) || new Date(this.nowMs()).toISOString()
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

  private getBurstRadar(args: Record<string, unknown>): Record<string, unknown> {
    const windowHours = clampInt(args.windowHours, 24, 1, 72)
    const category = typeof args.category === 'string' && TOPIC_CATEGORIES.has(args.category) ? args.category : undefined
    const limit = clampInt(args.limit, 10, 1, 20)
    const snapshot = this.withDb((db) => {
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'topic_observations'").get()) {
        return getObservedRadar(db, this.getSettings(), { windowHours, category: category as TopicCategory | undefined }, this.nowMs())
      }
      try {
        return getBurstRadarSnapshot(
          { windowHours, ...(category ? { category: category as Exclude<TopicCategory, 'all'> } : {}) },
          db,
          this.nowMs(),
        )
      } catch {
        return this.buildFallbackBurstRadar(db, windowHours, category, limit)
      }
    }, null) as BurstRadarSnapshot | null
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
  private buildFallbackBurstRadar(
    db: DatabaseSync,
    windowHours: number,
    category: string | undefined,
    limit: number,
  ): BurstRadarSnapshot {
    const nowMs = this.nowMs()
    const sinceIso = new Date(nowMs - windowHours * 3_600_000).toISOString()
    const topicRows = category
      ? this.rows(db, 'SELECT id, headline, category, heat_index, updated_at FROM topics WHERE updated_at >= ? AND category = ?', [sinceIso, category])
      : this.rows(db, 'SELECT id, headline, category, heat_index, updated_at FROM topics WHERE updated_at >= ?', [sinceIso])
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

  private listRules(): Record<string, unknown> {
    const automation = sanitizeAutomationSettings(asRecord(this.getSettings().automation))
    const matchRows = this.withDb(
      (db) => this.rows(db, 'SELECT rule_id, COUNT(*) AS matches, MAX(matched_at) AS last_matched FROM rule_matches GROUP BY rule_id'),
      [],
    )
    const stats = new Map<string, { matches: number; lastMatchedAt?: string }>()
    for (const row of matchRows) {
      const ruleId = asString(row.rule_id)
      if (!ruleId) continue
      stats.set(ruleId, {
        matches: Number(row.matches ?? 0),
        ...(asString(row.last_matched) ? { lastMatchedAt: asString(row.last_matched) } : {}),
      })
    }
    return {
      rules: automation.rules.map((rule) => ({
        id: rule.id,
        name: rule.name,
        enabled: rule.enabled,
        ...(rule.templateId ? { templateId: rule.templateId } : {}),
        conditions: rule.conditions,
        actions: rule.actions,
        matchesCount: stats.get(rule.id)?.matches ?? 0,
        ...(stats.get(rule.id)?.lastMatchedAt ? { lastMatchedAt: stats.get(rule.id)!.lastMatchedAt } : {}),
        createdAt: rule.createdAt,
        updatedAt: rule.updatedAt,
      })),
      count: automation.rules.length,
    }
  }

  private listSourcePacks(): Record<string, unknown> {
    const settings = this.getSettings()
    const sources = asRecord(settings.sources)
    const networkMode = sources.networkMode === 'global' ? 'global' : 'cn-direct'
    const enabledPacks = asRecord(sources.enabledSourcePacks)
    const disabledPackSources = asStringArray(sources.disabledPackSources, 200)
    const packs = SOURCE_PACKS.map((pack) => ({
      id: pack.id,
      name: pack.name,
      description: pack.description,
      networkMode: pack.networkMode,
      enabled: enabledPacks[pack.id] === true,
      adapters: pack.adapters.map((adapter) => ({
        id: adapter.id,
        label: adapter.label,
        category: adapter.category,
        hasFullText: adapter.hasFullText,
      })),
      feeds: pack.feeds.map((feed) => ({
        id: feed.id,
        label: feed.label,
        url: feed.url,
        category: feed.category,
        disabled: isPackSourceDisabled(disabledPackSources, feed.id),
      })),
      sourceCount: listPackSourceIds(pack).length,
    }))
    return {
      currentNetworkMode: networkMode,
      availableInCurrentNetworkMode: networkMode === 'global',
      packs,
      count: packs.length,
      ...(networkMode === 'global' ? {} : { note: '专业源包仅在「全球全源」网络模式下加入同步；当前为纯国内直连。' }),
    }
  }

  private listWebhookChannels(): Record<string, unknown> {
    const automation = sanitizeAutomationSettings(asRecord(this.getSettings().automation))
    const statRows = this.withDb(
      (db) => this.rows(db, 'SELECT channel_id, status, COUNT(*) AS n, MAX(delivered_at) AS last_at FROM webhook_deliveries GROUP BY channel_id, status'),
      [],
    )
    const statsByChannel = new Map<string, { sent: number; failed: number; skipped: number; blocked: number; lastDeliveryAt?: string }>()
    for (const row of statRows) {
      const channelId = asString(row.channel_id)
      if (!channelId) continue
      const current = statsByChannel.get(channelId) ?? { sent: 0, failed: 0, skipped: 0, blocked: 0 }
      const count = Number(row.n ?? 0)
      const status = asString(row.status)
      if (status === 'sent') current.sent += count
      else if (status === 'failed') current.failed += count
      else if (status === 'skipped') current.skipped += count
      else if (status === 'blocked') current.blocked += count
      const lastAt = asString(row.last_at)
      if (lastAt && (!current.lastDeliveryAt || lastAt > current.lastDeliveryAt)) current.lastDeliveryAt = lastAt
      statsByChannel.set(channelId, current)
    }
    return {
      channels: automation.webhooks.map((channel) => ({
        id: channel.id,
        name: channel.name,
        type: channel.type,
        enabled: channel.enabled,
        hasSecretConfigured: channel.hasSecretConfigured === true || Boolean(channel.maskedEndpoint),
        ...(channel.maskedEndpoint ? { maskedEndpoint: channel.maskedEndpoint } : {}),
        triggers: channel.triggers,
        quietHoursMode: channel.quietHoursMode,
        ...(channel.customQuietStart ? { customQuietStart: channel.customQuietStart } : {}),
        ...(channel.customQuietEnd ? { customQuietEnd: channel.customQuietEnd } : {}),
        safeOptions: {
          ...(channel.options?.barkLevel ? { barkLevel: channel.options.barkLevel } : {}),
          ...(channel.options?.ntfyPriority !== undefined ? { ntfyPriority: channel.options.ntfyPriority } : {}),
          ...(channel.options?.useProxy !== undefined ? { useProxy: channel.options.useProxy } : {}),
        },
        deliveryStats: statsByChannel.get(channel.id) ?? { sent: 0, failed: 0, skipped: 0, blocked: 0 },
        createdAt: channel.createdAt,
        updatedAt: channel.updatedAt,
      })),
      count: automation.webhooks.length,
    }
  }

  private listRumors(args: Record<string, unknown>): Record<string, unknown> {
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
    return this.withDb((db) => {
      const hasTable = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'topic_rumor_state'").get())
      if (!hasTable) {
        return {
          generatedAt: new Date(this.nowMs()).toISOString(),
          disclaimer: '公开线索汇总 · 未经本应用独立核实',
          total: 0,
          countsByStatus: { unverified: 0, confirmed: 0, debunked: 0, disputed: 0, market_signal: 0 },
          countsByDomain: { 'tech-ai': 0, 'finance-biz': 0, society: 0, 'ent-gossip': 0, sports: 0, general: 0 },
          items: [],
        }
      }
      return listRumorTopics(db, { domain, status, hours, limit, search }, new Date(this.nowMs())) as unknown as Record<string, unknown>
    }, {
      generatedAt: new Date(this.nowMs()).toISOString(),
      disclaimer: '公开线索汇总 · 未经本应用独立核实',
      total: 0,
      countsByStatus: { unverified: 0, confirmed: 0, debunked: 0, disputed: 0, market_signal: 0 },
      countsByDomain: { 'tech-ai': 0, 'finance-biz': 0, society: 0, 'ent-gossip': 0, sports: 0, general: 0 },
      items: [],
    })
  }

  private getTopicProvenance(args: Record<string, unknown>): Record<string, unknown> {
    const topicId = asString(args.topicId).trim()
    if (!topicId) throw new ToolFailure('INVALID_ARGUMENT', 'topicId 不能为空。')
    const packet = this.withDb((db) => buildTopicProvenancePacket(db, topicId), null)
    if (!packet) throw new ToolFailure('NOT_FOUND', `未找到议题：${topicId}`)
    return packet as unknown as Record<string, unknown>
  }

  private getSourceQuality(args: Record<string, unknown>): Record<string, unknown> {
    const days = clampInt(args.days, 30, 1, 90)
    const settings = this.getSettings()
    return this.withDb(
      (db) => buildSourceQualityReport(db, settings, { days }, new Date(this.nowMs())) as unknown as Record<string, unknown>,
      {
        generatedAt: new Date(this.nowMs()).toISOString(),
        windowDays: days,
        sources: [],
        suggestedPrimaryDomains: [],
      },
    )
  }

  private async sendWebhookDigest(args: Record<string, unknown>): Promise<ToolEnvelope> {
    const validation = validateAgentWebhookDigestArgs(args)
    if (!validation.ok) return this.fail('INVALID_ARGUMENT', validation.message)
    const value = validation.value
    const now = this.nowMs()
    const last = this.webhookPushAt.get(value.channelId)
    if (last !== undefined && now - last < AGENT_WEBHOOK_PUSH_COOLDOWN_MS) {
      const waitSeconds = Math.max(1, Math.ceil((AGENT_WEBHOOK_PUSH_COOLDOWN_MS - (now - last)) / 1000))
      return this.fail('WEBHOOK_RATE_LIMITED', `Webhook 推送冷却中，请等待 ${waitSeconds} 秒后再试。`)
    }
    const result = await this.dispatchDesktopAction('send_webhook_digest', {
      channelId: value.channelId,
      title: value.title,
      ...(value.summary ? { summary: value.summary } : {}),
      items: value.items,
    })
    if (result.ok) this.webhookPushAt.set(value.channelId, now)
    return result
  }

  private resolvePacketForMcp(args: Record<string, unknown>): DossierEvidencePacket {
    const dossierId = typeof args.dossierId === 'string' ? args.dossierId.trim() : ''
    const topicId = typeof args.topicId === 'string' ? args.topicId.trim() : ''
    if (!dossierId && !topicId) {
      throw new ToolFailure('INVALID_ARGUMENT', 'dossierId 与 topicId 至少提供一个。')
    }
    const packet = this.withDb((db) => {
      if (dossierId) return buildDossierPacket(db, dossierId)
      return buildDossierPacketForTopic(db, topicId, 'research')
    }, null)
    if (!packet) {
      throw new ToolFailure('NOT_FOUND', dossierId ? `未找到选题单：${dossierId}` : `未找到议题：${topicId}`)
    }
    return packet
  }

  private listDossiersRead(args: Record<string, unknown>): Record<string, unknown> {
    const status = typeof args.status === 'string' ? args.status : 'all'
    const targetPlatform = typeof args.targetPlatform === 'string' ? args.targetPlatform : 'all'
    const query = typeof args.query === 'string' ? args.query.trim() : undefined
    const limit = typeof args.limit === 'number' && Number.isFinite(args.limit)
      ? Math.min(100, Math.max(1, Math.round(args.limit)))
      : 30
    const dossiers = this.withDb(
      (db) => listDossiers(db, {
        status: status as DossierStatus | 'all',
        targetPlatform: targetPlatform as DossierPlatform | 'all',
        query,
        limit,
      }),
      [],
    )
    return { total: dossiers.length, dossiers }
  }

  private getDossierPacketRead(args: Record<string, unknown>): DossierEvidencePacket {
    return this.resolvePacketForMcp(args)
  }

  private buildCreatorBriefRead(args: Record<string, unknown>): Record<string, unknown> {
    const packet = this.resolvePacketForMcp(args)
    const rawPlatform = typeof args.platform === 'string' ? args.platform : packet.dossier.targetPlatform || 'research'
    const platform: DossierPlatform = rawPlatform === 'wechat' || rawPlatform === 'bilibili' || rawPlatform === 'xiaohongshu' || rawPlatform === 'research'
      ? rawPlatform
      : 'research'
    const rawFormat = typeof args.format === 'string' ? args.format : 'markdown'
    if (rawFormat === 'csl-json' || rawFormat === 'bibtex' || rawFormat === 'ris' || rawFormat === 'gbt7714' || rawFormat === 'apa7') {
      const citation = buildCitationExport(packet, rawFormat as CitationFormat)
      return {
        dossierId: packet.dossier.id,
        title: packet.dossier.title,
        platform,
        format: rawFormat,
        content: citation.content,
        filename: citation.filename,
        hasUnverifiedOrDebunked: packet.hasUnverifiedOrDebunked,
        disclaimer: packet.disclaimer,
      }
    }
    if (platform === 'research') {
      return {
        dossierId: packet.dossier.id,
        title: packet.dossier.title,
        platform,
        format: 'markdown',
        content: buildResearchBrief(packet),
        hasUnverifiedOrDebunked: packet.hasUnverifiedOrDebunked,
        disclaimer: packet.disclaimer,
      }
    }
    const briefFormat = rawFormat === 'wechat-html' && platform === 'wechat' ? 'wechat-html' : 'markdown'
    const brief = buildCreatorBrief(packet, platform, briefFormat)
    return {
      dossierId: packet.dossier.id,
      title: packet.dossier.title,
      platform: brief.platform,
      format: brief.format,
      content: brief.content,
      ...(brief.safeHtml ? { safeHtml: brief.safeHtml } : {}),
      hasUnverifiedOrDebunked: packet.hasUnverifiedOrDebunked,
      disclaimer: packet.disclaimer,
    }
  }

  private buildBlindspotPrompt(definition: McpPromptDefinition, args: Record<string, unknown>): Record<string, unknown> {
    const topicId = typeof args.topicId === 'string' ? args.topicId.trim() : ''
    if (!topicId) throw new ToolFailure('INVALID_ARGUMENT', 'blindspot_analysis 需要 topicId。')
    const coverage = this.withDb((db) => getTopicCoverage(db, topicId), null)
    if (!coverage) throw new ToolFailure('NOT_FOUND', `未找到议题：${topicId}`)
    const detail = this.withDb((db) => {
      const topic = this.row(db, 'SELECT id, headline, neutral_summary FROM topics WHERE id = ?', [topicId])
      return topic ? { headline: asString(topic.headline), summary: asString(topic.neutral_summary) } : null
    }, null)
    const bucketLines = coverage.buckets.map(
      (bucket) =>
        `- ${bucket.dimension}（${bucket.label}）：${bucket.count} 个独立来源，占比 ${(bucket.share * 100).toFixed(0)}%${bucket.outlets.length ? `；代表来源：${bucket.outlets.join('、')}` : ''}`,
    )
    const blindspotLines = coverage.blindspots.length > 0
      ? coverage.blindspots.map((hint) => `- ${hint}`).join('\n')
      : '- 五维均有独立来源覆盖；仍请核对一手原文与可核验时间戳。'
    const instruction = `请基于以下 GlassNews 本地确定性计算的信源覆盖结构，做一次「信源覆盖盲点分析」：
- 仅基于覆盖结构给出中性的补源、交叉核对与查阅建议，不得评价任何立场、倾向或真实性结论。
- 严禁编造未在覆盖结构中出现的来源、数字或发布时间；未知发布时间只能标注本机观测时间。
- 如议题涉及未证实或已辟谣线索，请保留中性风险提示。
- 不要调用任何付费工具；本提示词仅用于文本分析。

### 议题
${detail?.headline ?? topicId}
${detail?.summary ?? ''}

### 五维覆盖（独立来源 ${coverage.independentSourceCount} 个，已折叠相似转载 ${coverage.collapsedReprintCount} 条）
${bucketLines.join('\n')}

已覆盖维度：${coverage.coveredDimensions.join(', ') || '（暂无）'}
缺失维度：${coverage.missingDimensions.join(', ') || '（无）'}

### 中性盲点提示
${blindspotLines}

### 中性声明
${coverage.neutralityNote}`
    return {
      description: definition.description,
      messages: [
        {
          role: 'user',
          content: { type: 'text', text: redactSensitiveText(instruction) },
        },
      ],
    }
  }

  private buildWeeklyIntelligencePrompt(
    def: McpPromptDefinition,
    args: Record<string, unknown>,
  ): { description: string; messages: Array<{ role: string; content: { type: string; text: string } }> } {
    const weekKeyRaw = asString(args.weekKey).trim()
    if (weekKeyRaw && !/^\d{4}-W\d{2}$/.test(weekKeyRaw)) {
      throw new ToolFailure('INVALID_ARGUMENT', 'weekKey 格式应为 YYYY-Www（如 2026-W51）。')
    }
    const review = this.withDb(
      (db) => generateWeeklyReview(db, {
        ...(weekKeyRaw ? { weekKey: weekKeyRaw } : {}),
        now: new Date(this.nowMs()),
        persist: false,
        maxTopics: 10,
      }),
      null,
    )
    const dataText = review
      ? JSON.stringify(review.payload, null, 2).slice(0, 14_000)
      : '（本机尚未生成周报数据：请先运行 GlassNews 桌面端完成一次同步后重试。）'
    const instruction = [
      '请基于以下 GlassNews 本地周报数据撰写「一周情报复盘与下周选题规划」：',
      '- 严格只使用周报中的真实议题、来源计数、阅读统计、变化记录与信源健康数据，不得编造任何数据、日期或来源。',
      '- 结构：1) 本周三条主线（引用周报中的 topicId 与标题）；2) 值得继续追踪的重要变化；3) 阅读行为与信源健康观察；4) 下周 3-5 个可执行选题建议（说明切入角度与所需补源）。',
      '- 如包含未证实或已辟谣议题，必须保留中性风险提示，不得把传闻写成事实。',
      '',
      '### 本地周报数据',
      dataText,
    ].join('\n')
    return {
      description: def.description,
      messages: [
        {
          role: 'user',
          content: { type: 'text', text: redactSensitiveText(instruction) },
        },
      ],
    }
  }

  async getPrompt(name: string, rawArgs: unknown = {}): Promise<ToolEnvelope> {
    const def = getMcpPromptDefinition(name)
    if (!def) return this.fail('UNKNOWN_TOOL', `未知提示词：${name}`)
    try {
      const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
        ? (rawArgs as Record<string, unknown>)
        : {}
      if (name === 'blindspot_analysis') {
        return { ok: true, data: this.buildBlindspotPrompt(def, args) }
      }
      if (name === 'weekly_intelligence_review') {
        return { ok: true, data: this.buildWeeklyIntelligencePrompt(def, args) }
      }
      const hasTarget = Boolean(
        (typeof args.dossierId === 'string' && args.dossierId.trim())
        || (typeof args.topicId === 'string' && args.topicId.trim()),
      )
      const packet = hasTarget ? this.resolvePacketForMcp(args) : null
      const briefContext = packet ? buildResearchBrief(packet) : '（未传入 dossierId/topicId：请先调用 list_dossiers 或 get_dossier_packet 获取真实证据包后再开始写作。）'
      const rumorRule = packet?.hasUnverifiedOrDebunked
        ? `\n- 强制风险声明：本选题包含未证实或已辟谣线索，必须在正文显著位置保留中性提示：「${packet.disclaimer || RUMOR_NEUTRAL_DISCLAIMER}」。`
        : ''
      let instruction = ''
      if (name === 'wechat_article') {
        instruction = `请基于以下 GlassNews 真实证据包撰写微信公众号深度长文：\n- 严禁编造任何数据、日期或原话；所有事实引用必须使用 [n] 编号并与文末参考来源一一对应。\n- 正文不得包含外链 <a> 标签（仅允许纯文本与 [n] 上标尾注）。\n- 严守时间诚实原则：未知发布时间的来源仅可标注“收录/观察时间”，不得推断或声称其原始发布时间。${rumorRule}\n\n${briefContext}`
      } else if (name === 'bilibili_script') {
        instruction = `请基于以下 GlassNews 真实证据包撰写 B 站视频脚本：\n- 包含 15 秒开场 Hook、两栏口播/画面分镜表、00:00 章节时间戳与置顶评论出处清单。\n- 所有数据与原句必须可回溯到证据包中的 [n] 编号，不得编造来源或未知发布时间。${rumorRule}\n\n${briefContext}`
      } else if (name === 'xiaohongshu_cards') {
        instruction = `请基于以下 GlassNews 真实证据包撰写小红书图文与 3:4 信息图卡文案：\n- 提供 3 个备选标题、短段正文（适合移动端扫读）、话题标签与透明来源尾注。\n- 严禁夸大未证实消息；如涉及未知发布时间，仅标注观察/收录时间。${rumorRule}\n\n${briefContext}`
      } else {
        const savedDraft = packet?.dossier.draftMarkdown?.trim()
        const draftSection = savedDraft
          ? `\n\n### 待核查草稿\n\n${savedDraft}`
          : '\n\n### 待核查草稿\n\n（当前选题单尚未保存草稿正文，请先向用户索取待核查文本，或基于下方证据包指出关键核查点。）'
        instruction = `请作为审稿编辑，逐条核查以下 GlassNews 选题单草稿与真实证据包：\n1. 检查所有 [n] 引用编号是否在证据包来源范围内；\n2. 检查数字、金额、百分比与日期是否有对应来源支撑；\n3. 检查未知发布时间的来源是否被误写成具体发布时间；\n4. 检查未证实/已辟谣议题是否已附带显著中性风险提示。${rumorRule}${draftSection}\n\n### 证据包参考\n\n${briefContext}`
      }
      return {
        ok: true,
        data: {
          description: def.description,
          messages: [
            {
              role: 'user',
              content: { type: 'text', text: redactSensitiveText(instruction) },
            },
          ],
        },
      }
    } catch (error) {
      if (error instanceof ToolFailure) return this.fail(error.code, error.message)
      return this.fail('INTERNAL_ERROR', redactSensitiveText(error instanceof Error ? error.message : String(error)))
    }
  }

  /** CLI `glassnews status` 使用的本地诊断摘要（不含密钥）。 */
  describeCliStatus(): ToolEnvelope {
    return { ok: true, data: redactSensitivePayload({ ...this.readStatus(), dataDir: this.dataDir }) }
  }
}

export function formatToolFailure(code: ToolErrorCode, message: string): ToolEnvelope {
  return { ok: false, error: { code, message } }
}
