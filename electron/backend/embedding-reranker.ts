import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { EmbeddingRerankResult, EmbeddingRerankSettings } from '../../src/contracts/r21'
import { readResponseTextWithinBudget } from '../../src/core/response-byte-budget'
import { getBackendFetch, type FetchLike } from './net-client'
import { checkSafeSelfHostedUrl } from './url-safety'

/**
 * R21 可选语义向量重排（默认关闭，仅边界相似度对触发）。
 * 支持 Ollama `/api/embed` 与 OpenAI `/v1/embeddings`，沿用桌面网络分区及本机路由策略。
 * 向量结果按「模型 + 文本」哈希缓存到 `text_embeddings_cache`，超时/失败静默回退到词法分。
 */

export const EMBEDDING_BOUNDARY_MIN = 0.14
export const EMBEDDING_BOUNDARY_MAX = 0.36
export const EMBEDDING_DEFAULT_TIMEOUT_MS = 8000
export const EMBEDDING_MAX_INPUT_CHARS = 2000
const EMBEDDING_MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434'
const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1'
const DEFAULT_OLLAMA_MODEL = 'nomic-embed-text'
const DEFAULT_OPENAI_MODEL = 'text-embedding-3-small'

export interface EmbeddingRerankerOptions {
  settings?: EmbeddingRerankSettings
  /** 仅 OpenAI 兼容端点需要；由调用方从加密凭据库读取，绝不写入日志。 */
  apiKey?: string | null
  fetchImpl?: FetchLike
  db?: DatabaseSync
  now?: () => number
  /** 覆盖设置中的超时（毫秒），测试用。 */
  timeoutMs?: number
}

export interface EmbeddingRequestPayload {
  endpoint: string
  headers: Record<string, string>
  body: Record<string, unknown>
}

/** 边界触发区间：词法分处于 [0.14, 0.36) 的灰区样本才值得付出向量调用成本。 */
export function isEmbeddingRerankBoundary(lexicalScore: number): boolean {
  return Number.isFinite(lexicalScore) && lexicalScore >= EMBEDDING_BOUNDARY_MIN && lexicalScore < EMBEDDING_BOUNDARY_MAX
}

function normalizeOllamaBase(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '').replace(/\/v1$/i, '')
}

function resolveEmbeddingConfig(settings: EmbeddingRerankSettings): {
  provider: 'ollama' | 'openai'
  baseUrl: string
  model: string
} {
  const provider = settings.provider === 'openai' ? 'openai' : 'ollama'
  const fallbackBase = provider === 'openai' ? DEFAULT_OPENAI_BASE_URL : DEFAULT_OLLAMA_BASE_URL
  const fallbackModel = provider === 'openai' ? DEFAULT_OPENAI_MODEL : DEFAULT_OLLAMA_MODEL
  const baseUrl = (settings.baseUrl ?? '').trim() || fallbackBase
  const model = (settings.model ?? '').trim() || fallbackModel
  return { provider, baseUrl, model }
}

export function buildEmbeddingRequest(
  settings: EmbeddingRerankSettings,
  inputs: string[],
  apiKey?: string | null,
): EmbeddingRequestPayload {
  const { provider, baseUrl, model } = resolveEmbeddingConfig(settings)
  const clipped = inputs.map((text) => text.slice(0, EMBEDDING_MAX_INPUT_CHARS))
  if (provider === 'openai') {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (apiKey?.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`
    return {
      endpoint: `${baseUrl.trim().replace(/\/+$/, '')}/embeddings`,
      headers,
      body: { model, input: clipped },
    }
  }
  return {
    endpoint: `${normalizeOllamaBase(baseUrl)}/api/embed`,
    headers: { 'Content-Type': 'application/json' },
    body: { model, input: clipped },
  }
}

function parseEmbeddingVectors(payload: unknown): number[][] | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  if (Array.isArray(record.embeddings)) {
    const vectors = record.embeddings.filter((item): item is number[] => Array.isArray(item) && item.every((v) => typeof v === 'number'))
    if (vectors.length) return vectors
  }
  if (Array.isArray(record.data)) {
    const vectors = record.data
      .map((item) => (item && typeof item === 'object' ? (item as Record<string, unknown>).embedding : undefined))
      .filter((item): item is number[] => Array.isArray(item) && item.every((v) => typeof v === 'number'))
    if (vectors.length) return vectors
  }
  if (Array.isArray(record.embedding)) {
    const vector = record.embedding.filter((v): v is number => typeof v === 'number')
    if (vector.length) return [vector]
  }
  return null
}

export function cosineSimilarity(left: number[], right: number[]): number {
  if (!left.length || left.length !== right.length) return 0
  let dot = 0
  let leftNorm = 0
  let rightNorm = 0
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i]
    const b = right[i]
    dot += a * b
    leftNorm += a * a
    rightNorm += b * b
  }
  if (!leftNorm || !rightNorm) return 0
  return dot / Math.sqrt(leftNorm * rightNorm)
}

function cacheKey(model: string, text: string): string {
  return createHash('sha256').update(`${model}\n${text.slice(0, EMBEDDING_MAX_INPUT_CHARS)}`).digest('hex')
}

import { storage, reportFault } from '../stability/storage-fault'
function readCachedVector(db: DatabaseSync | undefined, hash: string, model: string, nowIso: string): number[] | null {
  if (!db || storage.fault) return null
  try {
    const row = db
      .prepare('SELECT model, vector_json FROM text_embeddings_cache WHERE text_hash = ?')
      .get(hash) as Record<string, unknown> | undefined
    if (!row || String(row.model) !== model) return null
    const parsed = JSON.parse(String(row.vector_json)) as unknown
    if (!Array.isArray(parsed) || !parsed.every((value) => typeof value === 'number')) return null
    db.prepare('UPDATE text_embeddings_cache SET last_used_at = ? WHERE text_hash = ?').run(nowIso, hash)
    return parsed as number[]
  } catch (error) {
    reportFault(error)
    return null
  }
}

function writeCachedVector(
  db: DatabaseSync | undefined,
  hash: string,
  model: string,
  vector: number[],
  nowIso: string,
): void {
  if (!db || storage.fault) return
  try {
    db.prepare(
      `INSERT INTO text_embeddings_cache (text_hash, model, vector_json, dimensions, created_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(text_hash) DO UPDATE SET
         model = excluded.model,
         vector_json = excluded.vector_json,
         dimensions = excluded.dimensions,
         last_used_at = excluded.last_used_at`,
    ).run(hash, model, JSON.stringify(vector), vector.length, nowIso, nowIso)
  } catch (error) {
    reportFault(error)
    // 缓存写入失败不影响主流程
  }
}

async function fetchWithTimeout(
  fetchImpl: FetchLike,
  request: EmbeddingRequestPayload,
  timeoutMs: number,
): Promise<{ ok: true; payload: unknown } | { ok: false; reason: 'timeout' | 'error' }> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(new Error('embedding-timeout'))
      }, timeoutMs)
    })
    const response = await Promise.race([
      fetchImpl(request.endpoint, {
        method: 'POST',
        headers: request.headers,
        body: JSON.stringify(request.body),
        redirect: 'error',
        signal: controller.signal,
      }),
      timeoutPromise,
    ])
    if (!response.ok) {
      void response.body?.cancel().catch(() => {})
      return { ok: false, reason: 'error' }
    }
    const text = await Promise.race([
      readResponseTextWithinBudget(response, EMBEDDING_MAX_RESPONSE_BYTES, controller.signal),
      timeoutPromise,
    ])
    return { ok: true, payload: JSON.parse(text) as unknown }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message === 'embedding-timeout' || message === 'This operation was aborted' || controller.signal.aborted) {
      return { ok: false, reason: 'timeout' }
    }
    return { ok: false, reason: 'error' }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * 对处于边界灰区的相似度对执行可选语义向量重排。
 * 未启用返回 disabled；不在边界返回 not_boundary；缺密钥返回 no_provider；
 * 超时/错误返回 timeout/error 且不抛出，由调用方回退词法分。
 */
export async function computeEmbeddingRerank(
  leftText: string,
  rightText: string,
  lexicalScore: number,
  options: EmbeddingRerankerOptions = {},
): Promise<EmbeddingRerankResult> {
  const settings = options.settings
  if (!settings?.enabled) return { applied: false, reason: 'disabled' }
  if (!isEmbeddingRerankBoundary(lexicalScore)) return { applied: false, reason: 'not_boundary' }

  const { provider, baseUrl, model } = resolveEmbeddingConfig(settings)
  const apiKey = options.apiKey?.trim() ?? ''
  if (provider === 'openai' && !apiKey) return { applied: false, reason: 'no_provider' }
  const urlCheck = checkSafeSelfHostedUrl(baseUrl, { allowLan: settings.allowLan === true })
  if (!urlCheck.ok) return { applied: false, reason: 'error' }

  const now = options.now ?? (() => Date.now())
  const timeoutMs = Math.min(30_000, Math.max(500, options.timeoutMs ?? settings.timeoutMs ?? EMBEDDING_DEFAULT_TIMEOUT_MS))

  const leftKey = cacheKey(model, leftText)
  const rightKey = cacheKey(model, rightText)
  const nowIso = new Date(now()).toISOString()
  let cacheHits = 0
  let leftVector = readCachedVector(options.db, leftKey, model, nowIso)
  let rightVector = readCachedVector(options.db, rightKey, model, nowIso)
  if (leftVector) cacheHits += 1
  if (rightVector) cacheHits += 1

  const missingTexts: string[] = []
  if (!leftVector) missingTexts.push(leftText)
  if (!rightVector) missingTexts.push(rightText)
  if (missingTexts.length) {
    const request = buildEmbeddingRequest({ ...settings, provider, baseUrl, model }, missingTexts, apiKey)
    const fetchImpl = options.fetchImpl ?? getBackendFetch(request.endpoint)
    const fetched = await fetchWithTimeout(fetchImpl, request, timeoutMs)
    if (!fetched.ok) return { applied: false, reason: fetched.reason }
    const vectors = parseEmbeddingVectors(fetched.payload)
    if (!vectors || vectors.length < missingTexts.length) return { applied: false, reason: 'error' }
    let cursor = 0
    if (!leftVector) {
      leftVector = vectors[cursor++]
      writeCachedVector(options.db, leftKey, model, leftVector, nowIso)
    }
    if (!rightVector) {
      rightVector = vectors[cursor++]
      writeCachedVector(options.db, rightKey, model, rightVector, nowIso)
    }
  }
  if (!leftVector || !rightVector) return { applied: false, reason: 'error' }

  const semantic = Math.max(0, Math.min(1, cosineSimilarity(leftVector, rightVector)))
  const blended = Math.max(0, Math.min(1, lexicalScore * 0.55 + semantic * 0.45))
  return { applied: true, score: Number(blended.toFixed(4)), cacheHits }
}
