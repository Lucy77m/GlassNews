import type { BackendDebateInput, BackendDebateResult, BackendDebateRun, BackendErrorCode } from '../../src/contracts/backend'
import { readDecryptedCredential } from '../settings-service'
import { type DbRow } from './database'
import { parseDebateOutput } from './debate-parser'
import { proxyImage } from './image-proxy'
import { readOfflineMediaDataUrl } from './offline-media'
import { getBackendFetch } from './net-client'
import { buildDebateProviderPayload, classifyProviderError, extractProviderText, readProviderErrorDetail } from './provider'
import { hash, db } from './source-utils'
import { getBackendTopicDetail } from './topic-store'
import type { PromptGuardrailOptions } from './prompt-guardrails'

/**
 * 从本地库汇总研判证据护栏：待证/已辟谣传闻计数，以及（显式勾选时）已缓存真实公开评论摘要。
 * 全部只读、绝不外发未脱敏内容；cachedComments 默认不附带。
 */
function readDebateGuardrails(clusterId: string, includeCachedComments: boolean): PromptGuardrailOptions {
  const database = db()
  let unverifiedCount = 0
  let debunkedCount = 0
  try {
    const row = database.prepare(
      `SELECT
         SUM(CASE WHEN COALESCE(user_override_state, auto_state) = 'unverified' THEN 1 ELSE 0 END) AS u,
         SUM(CASE WHEN COALESCE(user_override_state, auto_state) = 'debunked' THEN 1 ELSE 0 END) AS d
       FROM topic_rumor_state WHERE topic_id = ?`,
    ).get(clusterId) as DbRow | undefined
    unverifiedCount = Number(row?.u ?? 0) || 0
    debunkedCount = Number(row?.d ?? 0) || 0
  } catch {
    // 无传闻表时按 0 处理
  }
  const guardrails: PromptGuardrailOptions = { unverifiedCount, debunkedCount }
  if (includeCachedComments) {
    try {
      const rows = database
        .prepare('SELECT payload_json FROM external_comment_cache ORDER BY fetched_at DESC LIMIT 8')
        .all() as DbRow[]
      const digest: Array<{ author?: string; body?: string; likeCount?: number }> = []
      for (const row of rows) {
        let payload: unknown
        try {
          payload = JSON.parse(String(row.payload_json ?? '{}'))
        } catch {
          continue
        }
        const list = Array.isArray(payload)
          ? payload
          : (payload && typeof payload === 'object' && Array.isArray((payload as { comments?: unknown }).comments))
            ? (payload as { comments: unknown[] }).comments
            : []
        for (const item of list) {
          if (!item || typeof item !== 'object') continue
          const comment = item as Record<string, unknown>
          const body = typeof comment.body === 'string' ? comment.body : ''
          if (!body.trim()) continue
          digest.push({
            ...(typeof comment.author === 'string' ? { author: comment.author } : {}),
            body,
            ...(Number.isFinite(Number(comment.likeCount)) ? { likeCount: Number(comment.likeCount) } : {}),
          })
          if (digest.length >= 15) break
        }
        if (digest.length >= 15) break
      }
      if (digest.length > 0) guardrails.cachedComments = digest
    } catch {
      // 无评论缓存表时跳过
    }
  }
  return guardrails
}

function debateRunFromRow(row: DbRow): BackendDebateRun {
  return {
    id: String(row.id),
    topicId: String(row.topic_id),
    providerId: String(row.provider_id),
    providerKind: String(row.provider_kind) as BackendDebateInput['kind'],
    model: String(row.model),
    status: String(row.status) as BackendDebateRun['status'],
    startedAt: String(row.started_at),
    completedAt: row.completed_at ? String(row.completed_at) : undefined,
    durationMs: row.duration_ms == null ? undefined : Number(row.duration_ms),
    output: row.output_json ? (JSON.parse(String(row.output_json)) as BackendDebateRun['output']) : undefined,
    errorCode: row.error_code ? (String(row.error_code) as BackendErrorCode) : undefined,
    errorMessage: row.error_message ? String(row.error_message) : undefined,
  }
}

export function listBackendDebateRuns(topicId?: string): BackendDebateRun[] {
  const rows = topicId
    ? db().prepare('SELECT * FROM debate_runs WHERE topic_id = ? ORDER BY started_at DESC').all(topicId)
    : db().prepare('SELECT * FROM debate_runs ORDER BY started_at DESC').all()
  return (rows as DbRow[]).map(debateRunFromRow)
}

export function getBackendDebateRun(runId: string): BackendDebateRun | null {
  const row = db().prepare('SELECT * FROM debate_runs WHERE id = ?').get(runId) as DbRow | undefined
  return row ? debateRunFromRow(row) : null
}

const debates = new Map<string,Promise<BackendDebateResult>>()
export function runBackendDebate(input:BackendDebateInput) {
  const existing=debates.get(input.clusterId)
  if(existing) return existing
  const pending=executeDebate(input).finally(()=>debates.delete(input.clusterId))
  debates.set(input.clusterId,pending)
  return pending
}
async function executeDebate(input: BackendDebateInput): Promise<BackendDebateResult> {
  const detail = getBackendTopicDetail(input.clusterId)
  if (!detail) return { ok: false, status: 'failed', errorCode: 'topic_missing', error: '议题不存在' }
  const startedAt = new Date().toISOString()
  const runId = `debate_${hash(`${input.clusterId}|${input.providerId}|${input.model}|${startedAt}`)}`
  db()
    .prepare(
      'INSERT INTO debate_runs(id, topic_id, provider_id, provider_kind, model, status, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(runId, input.clusterId, input.providerId, input.kind, input.model, 'running', startedAt)

  const finish = (
    result: BackendDebateResult,
    status: Exclude<BackendDebateRun['status'], 'running'>,
    code?: BackendErrorCode,
  ): BackendDebateResult => {
    const completedAt = new Date().toISOString()
    const duration = Math.max(0, Date.parse(completedAt) - Date.parse(startedAt))
    db()
      .prepare(
        'UPDATE debate_runs SET status = ?, completed_at = ?, duration_ms = ?, output_json = ?, error_code = ?, error_message = ? WHERE id = ?',
      )
      .run(
        status,
        completedAt,
        duration,
        result.output ? JSON.stringify(result.output) : null,
        code ?? result.errorCode ?? null,
        result.error ?? null,
        runId,
      )
    if(status==='completed') db().prepare('UPDATE topics SET has_debate=1 WHERE id=?').run(input.clusterId)
    return { ...result, runId, status, durationMs: duration }
  }

  const secret = input.kind === 'ollama' ? null : readDecryptedCredential(input.providerId)
  if (input.kind !== 'ollama' && !secret) {
    return finish(
      { ok: false, errorCode: 'credential_missing', error: '未找到已加密保存的模型密钥' },
      'failed',
      'credential_missing',
    )
  }

  const request = buildDebateProviderPayload(
    input,
    detail.cluster,
    secret ?? undefined,
    readDebateGuardrails(input.clusterId, input.includeCachedComments === true),
  )
  const timeoutMs = input.kind === 'ollama' ? 120_000 : 90_000
  const send = (body: Record<string, unknown>) =>
    getBackendFetch(request.endpoint)(request.endpoint, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
  try {
    let response = await send(request.body)
    // 部分 OpenAI 兼容网关不认 response_format，返回 400 时自动去掉该字段重试一次。
    if (response.status === 400 && input.kind === 'openai-compatible' && 'response_format' in request.body) {
      // Explicit allowlist: never spread the request body into the retry payload.
      const retryBody: Record<string, unknown> = {}
      for (const key of ['model', 'messages', 'max_tokens', 'stream', 'format', 'temperature']) {
        if (key in request.body) retryBody[key] = request.body[key]
      }
      response = await send(retryBody)
    }
    if (!response.ok) {
      const detailText = await readProviderErrorDetail(response, secret)
      return finish(
        {
          ok: false,
          errorCode: 'provider_request',
          error: `模型服务返回状态 ${response.status}${detailText ? `：${detailText}` : ''}`,
        },
        'failed',
        'provider_request',
      )
    }
    const payload = await response.json()
    const raw = extractProviderText(input.kind, payload)
    let output: BackendDebateResult['output'] | null
    try {
      output = parseDebateOutput(raw, detail.cluster, input)
    } catch (error) {
      if (error instanceof Error && error.message === 'invalid_citation') {
        return finish(
          { ok: false, errorCode: 'invalid_citation', error: '模型引用了当前议题之外的信源' },
          'failed',
          'invalid_citation',
        )
      }
      throw error
    }
    if (!output) {
      return finish(
        { ok: false, errorCode: 'invalid_json', error: '模型输出未通过 JSON 或来源引用校验' },
        'failed',
        'invalid_json',
      )
    }
    return finish({ ok: true, modelUsed: input.model, clusterId: input.clusterId, output }, 'completed')
  } catch (error) {
    return finish(
      {
        ok: false,
        errorCode: classifyProviderError(error),
        error: error instanceof Error ? error.message : '多方研判请求失败',
      },
      'failed',
      classifyProviderError(error),
    )
  }
}

export async function proxyBackendImage(
  rawUrl: string,
): Promise<{ ok: boolean; dataUrl?: string; contentType?: string; error?: string }> {
  const localHit = readOfflineMediaDataUrl(rawUrl)
  if (localHit) {
    return localHit
  }
  return proxyImage(rawUrl, getBackendFetch(rawUrl))
}
