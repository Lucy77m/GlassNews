import type { DatabaseSync } from 'node:sqlite'
import type { AgentApiSettings } from '../../../src/contracts/agent'
import type { SourceProxyMode } from '../../../src/contracts/source-routing'
import type { FetchLike } from '../../backend/net-client'
import type { FreeTranslationRequest, FreeTranslationRunResult } from '../../free-translation'

export const TOPIC_CATEGORIES = new Set(['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'])

/**
 * MCP 核心服务与分域 handler 共享的宿主契约、错误类型与参数解析辅助。
 * 本模块零 Electron 依赖，供纯 Node CLI / Stdio MCP 复用。
 */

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
  | 'DB_BUSY'
  | 'DB_UNAVAILABLE'
  | 'SCHEMA_NEWER_THAN_SUPPORTED'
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

export type Row = Record<string, unknown>

export type DbResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: ToolErrorCode; message: string } }

export interface DbOpenOptions {
  /** 写门控工具需要可写连接并开启外键级联；默认只读打开。 */
  write?: boolean
}

export interface HandlerHost {
  options: {
    cooldownMs?: number
    fetchImpl?: FetchLike
    freeTranslate?: (request: FreeTranslationRequest) => Promise<FreeTranslationRunResult>
  }
  lastSyncAt: number
  readonly webhookPushAt: Map<string, number>
  getDataDir(): string
  getDbPath(): string
  getSettings(): Record<string, unknown>
  getAgentSettings(): Required<AgentApiSettings>
  getSourceProxyModes(): Record<string, SourceProxyMode>
  withDb<T>(handler: (db: DatabaseSync) => T, fallback?: T, options?: DbOpenOptions): DbResult<T>
  rows(db: DatabaseSync, sql: string, params?: Array<string | number | null>): Row[]
  row(db: DatabaseSync, sql: string, params?: Array<string | number | null>): Row | undefined
  nowMs(): number
  fail(code: ToolErrorCode, message: string): ToolEnvelope
  success(data: unknown): ToolEnvelope
  redactEnvelope(envelope: ToolEnvelope): ToolEnvelope
  dispatchDesktopAction(name: string, args: Record<string, unknown>): Promise<ToolEnvelope>
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

export function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function asStringArray(value: unknown, maxItems = 50): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, maxItems)
}

/** 把 DbResult 解包为值；数据库不可用/锁定/版本过新时抛出带明确错误码的 ToolFailure。 */
export function dbOrThrow<T>(result: DbResult<T>): T {
  if (result.ok) return result.value
  throw new ToolFailure(result.error.code, result.error.message)
}

export function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(numeric)))
}
