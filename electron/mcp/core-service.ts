import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { SourceProxyMode } from '../../src/contracts/source-routing'
import type { AgentApiSettings } from '../../src/contracts/agent'
import { AGENT_MCP_SERVER_VERSION, DEFAULT_AGENT_PORT } from '../../src/contracts/agent'
import type { FetchLike } from '../backend/net-client'
import type { FreeTranslationRequest, FreeTranslationRunResult } from '../free-translation'
import { redactSensitivePayload, redactSensitiveText } from './redaction'
import { MCP_RESOURCE_MAP, getMcpToolDefinition } from './tools-registry'
import {
  ToolFailure,
  asRecord,
  type DesktopToolAction,
  type HandlerHost,
  type Row,
  type ToolEnvelope,
  type ToolError,
  type ToolErrorCode,
} from './handlers/shared'
import { executeReadTool } from './handlers/topics'
import { readWatchesOverview } from './handlers/watches'
import { readFilters, readStatus, sendWebhookDigest } from './handlers/automation'
import { exportBriefingHtml, saveSearchWatch, triggerLocalSync, triggerSync } from './handlers/sync'
import { handleGetPrompt } from './handlers/dossiers'
import { curateTopicCluster, readEntityIndex } from './handlers/r23-curation'

export { ToolFailure } from './handlers/shared'
export type { DesktopToolAction, ToolEnvelope, ToolError, ToolErrorCode } from './handlers/shared'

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

/**
 * 纯 Node 本地数据服务门面（≤400 行）：持有数据库/设置访问原语并路由到分域 handler。
 * 只读查询、正文清洗读取与免费直译不依赖桌面窗口；写 / 同步 / AI 动作受设置门控并桥接桌面端回环服务。
 */
export class GlassNewsCoreService implements HandlerHost {
  readonly options: CoreServiceOptions
  private readonly dataDir: string
  lastSyncAt = 0
  readonly webhookPushAt = new Map<string, number>()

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

  withDb<T>(handler: (db: DatabaseSync) => T, fallback: T): T {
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

  rows(db: DatabaseSync, sql: string, params: Array<string | number | null> = []): Row[] {
    try {
      return db.prepare(sql).all(...params) as Row[]
    } catch {
      return []
    }
  }

  row(db: DatabaseSync, sql: string, params: Array<string | number | null> = []): Row | undefined {
    try {
      return db.prepare(sql).get(...params) as Row | undefined
    } catch {
      return undefined
    }
  }

  nowMs(): number {
    return this.options.now ? this.options.now() : Date.now()
  }

  fail(code: ToolErrorCode, message: string): ToolEnvelope {
    return { ok: false, error: { code, message } }
  }

  success(data: unknown): ToolEnvelope {
    return { ok: true, data: redactSensitivePayload(data) }
  }

  redactEnvelope(envelope: ToolEnvelope): ToolEnvelope {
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
        if (name === 'trigger_sync') return await triggerSync(this, args)
        if (name === 'save_search_watch') return await saveSearchWatch(this, args)
        if (name === 'export_briefing_html') return await exportBriefingHtml(this, args)
        if (name === 'trigger_local_sync') return await triggerLocalSync(this, args)
        if (name === 'curate_topic_cluster') return this.success(await curateTopicCluster(this, args))
        return await this.dispatchDesktopAction(name, args)
      }
      if (definition.access === 'webhook') {
        const agent = this.getAgentSettings()
        if (!agent.allowWebhookPush) {
          return this.fail('WEBHOOK_DISABLED', 'Webhook 推送未授权：请在桌面端「设置 → Agent 与 MCP」开启「允许 Agent 向已配置的 Webhook 渠道推送摘要」，并由用户明确确认后再执行。')
        }
        if (name === 'send_webhook_digest') return await sendWebhookDigest(this, args)
        return this.fail('UNKNOWN_TOOL', `未知工具：${name}`)
      }
      if (definition.access === 'ai') {
        const agent = this.getAgentSettings()
        if (!agent.allowAiExecution) {
          return this.fail('AI_DISABLED', 'AI 执行未授权：请在桌面端「设置 → Agent 与 MCP」开启「允许触发 AI 工具」，并确认已配置 BYOK/Ollama 且已获用户同意。')
        }
        return await this.dispatchDesktopAction(name, args)
      }
      const data = await executeReadTool(this, name, args)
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
      if (uri === 'glassnews://status') data = readStatus(this)
      else if (uri === 'glassnews://sources') data = await executeReadTool(this, 'get_source_health', {})
      else if (uri === 'glassnews://briefing/today') data = await executeReadTool(this, 'get_daily_briefing', {})
      else if (uri === 'glassnews://filters') data = readFilters(this)
      else if (uri === 'glassnews://dossiers') data = await executeReadTool(this, 'list_dossiers', { limit: 50 })
      else if (uri === 'glassnews://watches') data = readWatchesOverview(this)
      else if (uri === 'glassnews://reading-stats') data = await executeReadTool(this, 'get_reading_stats', { days: 7 })
      else if (uri === 'glassnews://source-directory') data = await executeReadTool(this, 'browse_source_directory', {})
      else if (uri === 'glassnews://entities') data = readEntityIndex()
      return { ok: true, data: redactSensitivePayload(data) }
    } catch (error) {
      if (error instanceof ToolFailure) return this.fail(error.code, error.message)
      return this.fail('INTERNAL_ERROR', redactSensitiveText(error instanceof Error ? error.message : String(error)))
    }
  }

  async dispatchDesktopAction(name: string, args: Record<string, unknown>): Promise<ToolEnvelope> {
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

  async getPrompt(name: string, rawArgs: unknown = {}): Promise<ToolEnvelope> {
    return handleGetPrompt(this, name, rawArgs)
  }

  /** CLI `glassnews status` 使用的本地诊断摘要（不含密钥）。 */
  describeCliStatus(): ToolEnvelope {
    return { ok: true, data: redactSensitivePayload({ ...readStatus(this), dataDir: this.dataDir }) }
  }
}

export function formatToolFailure(code: ToolErrorCode, message: string): ToolEnvelope {
  return { ok: false, error: { code, message } }
}
