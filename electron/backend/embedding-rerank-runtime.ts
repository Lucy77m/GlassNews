import type { DatabaseSync } from 'node:sqlite'
import type { EmbeddingRerankResult, EmbeddingRerankSettings } from '../../src/contracts/r21'
import type { FetchLike } from './net-client'
import { computeEmbeddingRerank } from './embedding-reranker'
import * as settingsService from '../settings-service'

/**
 * R26 运行时装配：把 R21 的边界灰区 Embedding 重排接入同步/重算路径。
 * 默认关闭（`byok.embeddingRerank.enabled === false`），仅用户显式启用且词法分落在
 * [0.14, 0.36) 灰区时按配额触发；超时/异常静默回退词法结果，凭据仅经 safeStorage 读取。
 */

export const EMBEDDING_DEFAULT_MAX_CALLS_PER_SYNC = 8
export const EMBEDDING_GRAY_LOW = 0.14
export const EMBEDDING_GRAY_HIGH = 0.36

/** 单次同步/重算共享的调用配额，防止灰区候选过多导致外部调用放大。 */
export class EmbeddingRerankQuota {
  private used = 0
  readonly limit: number

  constructor(limit = EMBEDDING_DEFAULT_MAX_CALLS_PER_SYNC) {
    this.limit = Number.isFinite(limit) ? Math.max(0, Math.min(128, Math.floor(limit))) : EMBEDDING_DEFAULT_MAX_CALLS_PER_SYNC
  }

  remaining(): number {
    return Math.max(0, this.limit - this.used)
  }

  tryConsume(): boolean {
    if (this.used >= this.limit) return false
    this.used += 1
    return true
  }

  get calls(): number {
    return this.used
  }
}

export interface EmbeddingRerankRuntimeOptions {
  settings?: EmbeddingRerankSettings | null
  apiKey?: string | null
  fetchImpl?: FetchLike
  db?: DatabaseSync
  now?: () => number
  timeoutMs?: number
  maxCallsPerSync?: number
  quota?: EmbeddingRerankQuota
}

export interface ResolvedEmbeddingRerankRuntime {
  settings: EmbeddingRerankSettings | null
  apiKey: string | null
  quota: EmbeddingRerankQuota
}

/** 清洗从 `settings.json` 读到的可选重排配置（默认关闭、非法值回退默认）。 */
export function sanitizeRuntimeEmbeddingRerankSettings(raw: unknown): EmbeddingRerankSettings | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  const timeout = Number(rec.timeoutMs)
  return {
    enabled: rec.enabled === true,
    provider: rec.provider === 'openai' ? 'openai' : 'ollama',
    baseUrl: typeof rec.baseUrl === 'string' ? rec.baseUrl.trim().slice(0, 512) : '',
    model: typeof rec.model === 'string' ? rec.model.trim().slice(0, 120) : '',
    allowLan: rec.allowLan === true,
    timeoutMs: Number.isFinite(timeout) ? Math.min(30000, Math.max(1000, Math.round(timeout))) : 8000,
  }
}

export function extractRuntimeEmbeddingRerankSettings(stored: unknown): EmbeddingRerankSettings | null {
  if (!stored || typeof stored !== 'object') return null
  const byok = (stored as { byok?: unknown }).byok
  if (!byok || typeof byok !== 'object') return null
  return sanitizeRuntimeEmbeddingRerankSettings((byok as { embeddingRerank?: unknown }).embeddingRerank)
}

/**
 * 解析运行时配置：测试/调用方可直接注入 settings/apiKey；未注入时延迟读取本地设置与
 * safeStorage 凭据（仅在启用时读取，绝不写入日志/设置/SQLite 明文）。
 */
export async function resolveEmbeddingRerankRuntime(
  options: EmbeddingRerankRuntimeOptions = {},
): Promise<ResolvedEmbeddingRerankRuntime> {
  const quota = options.quota ?? new EmbeddingRerankQuota(options.maxCallsPerSync)
  if (options.settings !== undefined) {
    const settings = options.settings ? sanitizeRuntimeEmbeddingRerankSettings(options.settings) : null
    return { settings, apiKey: options.apiKey ?? null, quota }
  }
  const settings = extractRuntimeEmbeddingRerankSettings(settingsService.readStoredSettings())
  if (!settings?.enabled) return { settings, apiKey: null, quota }
  const apiKey = options.apiKey !== undefined ? options.apiKey : settingsService.readEmbeddingRerankApiKey()
  return { settings, apiKey, quota }
}

/** 单对灰区重排：强制灰区门槛，未启用/不在灰区/缺凭据/超时均返回静默回退结果。 */
export async function rerankGrayZonePair(
  leftText: string,
  rightText: string,
  lexicalScore: number,
  options: EmbeddingRerankRuntimeOptions,
): Promise<EmbeddingRerankResult> {
  if (!(lexicalScore >= EMBEDDING_GRAY_LOW && lexicalScore < EMBEDDING_GRAY_HIGH)) {
    return { applied: false, reason: 'not_boundary' }
  }
  const runtime = await resolveEmbeddingRerankRuntime(options)
  if (!runtime.settings?.enabled) return { applied: false, reason: 'disabled' }
  try {
    return await computeEmbeddingRerank(leftText, rightText, lexicalScore, {
      settings: runtime.settings,
      apiKey: runtime.apiKey,
      fetchImpl: options.fetchImpl,
      db: options.db,
      now: options.now,
      timeoutMs: options.timeoutMs ?? runtime.settings.timeoutMs,
    })
  } catch {
    return { applied: false, reason: 'error' }
  }
}
