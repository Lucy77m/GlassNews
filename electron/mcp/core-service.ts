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
import { createPeriodicExpirySweep } from '../stability/expiring-map'
import { AGENT_WEBHOOK_PUSH_COOLDOWN_MS } from '../../src/contracts/webhook-push'
import { MCP_RESOURCE_MAP, getMcpToolDefinition } from './tools-registry'
import {
  ToolFailure,
  asRecord,
  type DbOpenOptions,
  type DbResult,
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

/** 桌面端 SQLite 当前支持的最高 schema 版本（v25）；更高版本明确报错而非静默空列表。 */
export const SUPPORTED_SCHEMA_VERSION = 25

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
  /** SQLite busy_timeout（毫秒），默认 5000；测试可设为较小值验证 DB_BUSY。 */
  sqliteBusyTimeoutMs?: number
}

function isSqliteBusyError(error: unknown): boolean {
  const errcode = Number((error as { errcode?: number } | null)?.errcode ?? Number.NaN)
  if (errcode === 5 || errcode === 6) return true
  const message = error instanceof Error ? error.message : String(error)
  return /database (table )?is locked|database is busy|SQLITE_BUSY/i.test(message)
}

function isSqliteUnavailableError(error: unknown): boolean {
  const errcode = Number((error as { errcode?: number } | null)?.errcode ?? Number.NaN)
  if (errcode === 14 || errcode === 11 || errcode === 26) return true
  const message = error instanceof Error ? error.message : String(error)
  return /not a database|database disk image is malformed|unable to open database|SQLITE_CORRUPT|SQLITE_NOTADB|SQLITE_CANTOPEN/i.test(message)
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
  private readonly webhookPushTimes = new Map<string, number>()
  private readonly sweepWebhookPushTimes = createPeriodicExpirySweep(
    this.webhookPushTimes, (at) => at + AGENT_WEBHOOK_PUSH_COOLDOWN_MS, AGENT_WEBHOOK_PUSH_COOLDOWN_MS,
  )

  get webhookPushAt(): Map<string, number> {
    this.sweepWebhookPushTimes(this.nowMs())
    return this.webhookPushTimes
  }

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
    } catch (error) {
      console.warn('GlassNews MCP settings unreadable; falling back to defaults', error instanceof Error ? error.message : String(error))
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

  /**
   * 只读打开数据库并显式返回 Result（不再静默吞掉打开/锁定/版本过新错误）。
   * 读工具不设 journal_mode（避免抢 WAL 写锁）；写门控工具显式开启 foreign_keys 级联。
   */
  withDb<T>(handler: (db: DatabaseSync) => T, fallback?: T, options: DbOpenOptions = {}): DbResult<T> {
    const dbPath = this.getDbPath()
    if (!existsSync(dbPath)) {
      return {
        ok: false,
        error: { code: 'DB_UNAVAILABLE', message: '本机尚未找到 GlassNews 本地数据库；请先运行桌面端完成一次同步后重试。' },
      }
    }
    let db: DatabaseSync | null = null
    try {
      db = this.openDatabase(dbPath, options.write === true)
      const version = this.readSchemaVersion(db)
      if (version > SUPPORTED_SCHEMA_VERSION) {
        return {
          ok: false,
          error: {
            code: 'SCHEMA_NEWER_THAN_SUPPORTED',
            message: `本机数据库 schema 版本（${version}）高于当前支持的版本（${SUPPORTED_SCHEMA_VERSION}）；请升级 GlassNews 后再读取。`,
          },
        }
      }
      return { ok: true, value: handler(db) }
    } catch (error) {
      if (error instanceof ToolFailure) {
        return { ok: false, error: { code: error.code, message: error.message } }
      }
      if (isSqliteBusyError(error)) {
        return {
          ok: false,
          error: { code: 'DB_BUSY', message: '本机 GlassNews 数据库正被其他进程写入并处于锁定状态；请稍后重试，无需关闭桌面端。' },
        }
      }
      if (isSqliteUnavailableError(error)) {
        return {
          ok: false,
          error: { code: 'DB_UNAVAILABLE', message: '本机 GlassNews 数据库当前不可读取（文件损坏或无法打开）；请在桌面端运行存储体检或从备份恢复。' },
        }
      }
      // 旧版 schema 缺表/缺列等局部查询错误保持既有宽容降级，避免只读工具整体失效。
      return { ok: true, value: fallback as T }
    } finally {
      try {
        db?.close()
      } catch {
        // ignore close failures
      }
    }
  }

  private openDatabase(dbPath: string, write: boolean): DatabaseSync {
    const busyTimeoutMs = Math.max(1, Math.trunc(this.options.sqliteBusyTimeoutMs ?? 5000))
    const pragmas = `PRAGMA busy_timeout = ${busyTimeoutMs};`
    if (write) {
      const db = new DatabaseSync(dbPath)
      try {
        db.exec(`${pragmas} PRAGMA foreign_keys = ON;`)
        return db
      } catch (error) {
        try { db.close() } catch { /* ignore */ }
        throw error
      }
    }
    try {
      const db = new DatabaseSync(dbPath, { readOnly: true })
      try {
        db.exec(pragmas)
        return db
      } catch (error) {
        try { db.close() } catch { /* ignore */ }
        throw error
      }
    } catch (readonlyError) {
      if (isSqliteBusyError(readonlyError)) throw readonlyError
      // 只读介质或脏 WAL 无 -shm 等只读打开失败场景：回退为可写打开但不改 journal_mode。
      const db = new DatabaseSync(dbPath)
      try {
        db.exec(pragmas)
        return db
      } catch (error) {
        try { db.close() } catch { /* ignore */ }
        throw error
      }
    }
  }

  private readSchemaVersion(db: DatabaseSync): number {
    try {
      const row = db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value?: unknown } | undefined
      const found = String(row?.value ?? 0)
      if (!/^\d{1,9}$/.test(found)) {
        throw new ToolFailure('SCHEMA_NEWER_THAN_SUPPORTED', '本机数据库的 schema 版本标记无法识别；请在桌面端查看提示后再读取。')
      }
      return Number(found)
    } catch (error) {
      if (error instanceof ToolFailure || isSqliteBusyError(error) || isSqliteUnavailableError(error)) throw error
      // 旧库尚未创建 schema_meta：按版本 0 继续，由各工具按可用表降级。
      return 0
    }
  }

  rows(db: DatabaseSync, sql: string, params: Array<string | number | null> = []): Row[] {
    try {
      return db.prepare(sql).all(...params) as Row[]
    } catch (error) {
      if (isSqliteBusyError(error) || isSqliteUnavailableError(error)) throw error
      return []
    }
  }

  row(db: DatabaseSync, sql: string, params: Array<string | number | null> = []): Row | undefined {
    try {
      return db.prepare(sql).get(...params) as Row | undefined
    } catch (error) {
      if (isSqliteBusyError(error) || isSqliteUnavailableError(error)) throw error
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
          return this.fail('WRITE_DISABLED', '写操作未授权：请在桌面端「设置 → 效率与连接 → 高级自动化与外部集成」开启「允许工作台写操作」，并由用户明确确认后再执行。')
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
          return this.fail('WEBHOOK_DISABLED', 'Webhook 推送未授权：请在桌面端「设置 → 效率与连接 → 高级自动化与外部集成」开启「允许 Agent 向已配置的 Webhook 渠道推送摘要」，并由用户明确确认后再执行。')
        }
        if (name === 'send_webhook_digest') return await sendWebhookDigest(this, args)
        return this.fail('UNKNOWN_TOOL', `未知工具：${name}`)
      }
      if (definition.access === 'ai') {
        const agent = this.getAgentSettings()
        if (!agent.allowAiExecution) {
          return this.fail('AI_DISABLED', 'AI 执行未授权：请在桌面端「设置 → 效率与连接 → 高级自动化与外部集成」开启「允许触发 AI 工具」，并确认已配置 BYOK/Ollama 且已获用户同意。')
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
      '该操作需要 GlassNews 桌面端正在运行：请开启「设置 → 效率与连接 → 高级自动化与外部集成」本地回环端点，并使用设置页复制的带令牌 MCP / CLI 配置调用。',
    )
  }

  async getPrompt(name: string, rawArgs: unknown = {}): Promise<ToolEnvelope> {
    return handleGetPrompt(this, name, rawArgs)
  }

  /** CLI `glassnews status` 使用的本地诊断摘要（不含密钥与本机绝对路径）。 */
  describeCliStatus(): ToolEnvelope {
    try {
      return { ok: true, data: redactSensitivePayload(readStatus(this)) }
    } catch (error) {
      if (error instanceof ToolFailure) return this.fail(error.code, error.message)
      return this.fail('INTERNAL_ERROR', redactSensitiveText(error instanceof Error ? error.message : String(error)))
    }
  }
}

export function formatToolFailure(code: ToolErrorCode, message: string): ToolEnvelope {
  return { ok: false, error: { code, message } }
}
