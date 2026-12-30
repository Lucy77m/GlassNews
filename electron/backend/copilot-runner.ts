import type { DatabaseSync } from 'node:sqlite'
import type {
  CopilotAskInput,
  CopilotAskResult,
  CopilotCitation,
  CopilotLocalAskResult,
  CopilotMessage,
  CopilotSession,
  LibraryQaResult,
} from '../../src/contracts/r20'
import type { BackendDebateInput } from '../../src/contracts/backend'
import {
  callStructuredProvider,
  estimateTokensFromText,
  redactSecretText,
  type StructuredCallOptions,
  type StructuredCallResult,
} from './provider'
import { resolveModelSlotReadiness, type ModelSlotByokLike } from '../../src/core/model-slot-pure'
import { redactSensitiveText } from '../mcp/redaction'
import { askLocalLibrary } from './library-qa'
import { planLibraryEvidence } from './library-evidence'
import { searchLibraryInSlices, type LibraryPage } from './library-search'
import {
  createCopilotSession,
  getCopilotSession,
  insertCopilotMessage,
  touchCopilotSession,
  updateCopilotMessage,
} from './copilot-store'

const DEFAULT_COPILOT_BUDGET = 6000
const MIN_OUTPUT_TOKENS = 256
const MAX_OUTPUT_TOKENS = 4096
const GROUNDING_NOTICE = '证据提示：包含待证传闻或已辟谣内容，请以官方或当事方公开信息为准。'

export interface CopilotProviderConfig {
  providerId: string
  kind: BackendDebateInput['kind']
  baseUrl: string
  model: string
  secret?: string
  tokenBudget: number
}

export type CopilotProviderResolution =
  | { ok: true; provider: CopilotProviderConfig }
  | { ok: false; errorCode: 'no_provider' | 'no_api_key'; errorMessage: string }

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

const NO_PROVIDER: CopilotProviderResolution = {
  ok: false,
  errorCode: 'no_provider',
  errorMessage: '当前追问槽位没有可用模型，请先在设置 → AI 与模型中检查；免费本地问答不用配置。',
}
const NO_API_KEY: CopilotProviderResolution = {
  ok: false,
  errorCode: 'no_api_key',
  errorMessage: '当前模型服务商尚未配置 API Key，请先在设置 → AI 与模型中填入密钥。',
}

function trimmed(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

/** Only the configured report slot can run; a caller's ID is a check, never an override. */
export function resolveCopilotProvider(
  rawSettings: unknown,
  secretLookup: (providerId: string) => string | null = () => null,
  expectedProviderId?: string,
): CopilotProviderResolution {
  const byok = asRecord(asRecord(rawSettings).byok)
  const report = asRecord(asRecord(byok.slots).reportModel)
  const providerId = trimmed(report.providerId)
  const model = trimmed(report.model)
  if (!providerId || !model || (expectedProviderId !== undefined && expectedProviderId !== providerId)) return NO_PROVIDER
  const providers: unknown[] = Array.isArray(byok.providers) ? byok.providers : []
  const configured = providers.map(asRecord).find((item) => item.id === providerId)
  if (!configured) return NO_PROVIDER
  const { kind } = configured
  if (kind !== 'openai-compatible' && kind !== 'anthropic' && kind !== 'ollama') return NO_PROVIDER
  const baseUrl = trimmed(configured.baseUrl)
  if (!baseUrl) return NO_PROVIDER

  const reportOnly: ModelSlotByokLike = {
    slots: { reportModel: { providerId, model } },
    providers: [{ id: providerId, enabled: configured.enabled === true, kind }],
  }
  const precheck = resolveModelSlotReadiness(reportOnly, {}, 'reportModel')
  if (!precheck.ready && precheck.reason !== 'credential_missing') return NO_PROVIDER
  // Ollama is always considered ready once configured; never look up a secret or probe a port.
  const secret = precheck.requiresCredential ? trimmed(secretLookup(providerId)) : undefined
  if (precheck.requiresCredential && !secret) return NO_API_KEY

  const rawBudget = Number(byok.copilotTokenBudget)
  const tokenBudget = Number.isFinite(rawBudget) && rawBudget >= 1000
    ? Math.min(32_000, Math.round(rawBudget))
    : DEFAULT_COPILOT_BUDGET
  return { ok: true, provider: { providerId, kind, baseUrl, model, secret, tokenBudget } }
}

export type StructuredProviderCaller = (
  input: Pick<BackendDebateInput, 'kind' | 'baseUrl' | 'model'>,
  prompt: string,
  secret?: string,
  options?: StructuredCallOptions,
) => Promise<StructuredCallResult>

const activeRuns = new Map<string, AbortController>()

export function abortCopilotRun(sessionId?: string): boolean {
  if (sessionId) {
    const controller = activeRuns.get(sessionId)
    if (!controller) return false
    controller.abort()
    return true
  }
  let aborted = false
  for (const controller of activeRuns.values()) {
    controller.abort()
    aborted = true
  }
  return aborted
}

function resolveScope(input: CopilotAskInput): { scopeKind: CopilotSession['scopeKind']; scopeEntityId?: string; scopeUrl?: string } {
  const scopeKind =
    input.scopeKind ?? (input.scopeEntityId ? 'topic' : input.scopeUrl ? 'article' : 'query')
  return {
    scopeKind,
    ...(input.scopeEntityId ? { scopeEntityId: input.scopeEntityId } : {}),
    ...(input.scopeUrl ? { scopeUrl: input.scopeUrl } : {}),
  }
}

function ensureSession(db: DatabaseSync, input: CopilotAskInput, nowIso: string): CopilotSession {
  if (input.sessionId) {
    const existing = getCopilotSession(db, input.sessionId)
    if (existing) {
      touchCopilotSession(db, existing.id, undefined, nowIso)
      return existing
    }
  }
  const scope = resolveScope(input)
  const titleSeed = (input.query || input.selectionText || '本地情报问答').trim().slice(0, 60)
  return createCopilotSession(
    db,
    {
      title: titleSeed || '本地情报问答',
      scopeKind: scope.scopeKind,
      scopeEntityId: scope.scopeEntityId,
      scopeUrl: scope.scopeUrl,
    },
    nowIso,
  )
}

/** Precompute private evidence in slices before touching a session. Only
 * the main process supplies this page, never the renderer or the provider. */
export async function askLocalCopilotInSlices(
  db: DatabaseSync, input: CopilotAskInput, cancelled: () => boolean, now = new Date().toISOString(),
) {
  const libraryPage = input.scopeKind === 'library'
    ? await searchLibraryInSlices(db, planLibraryEvidence(input.query.trim() || input.selectionText || ''), cancelled)
    : undefined
  if (cancelled()) throw new Error('Local search cancelled')
  return askLocalCopilot(db, input, { now, libraryPage })
}

export function askLocalCopilot(
  db: DatabaseSync,
  input: CopilotAskInput,
  options: { now?: string; libraryPage?: LibraryPage } = {},
): CopilotLocalAskResult {
  const nowIso = options.now ?? new Date().toISOString()
  const session = ensureSession(db, input, nowIso)
  const local = askLocalLibrary(
    db,
    {
      query: input.query,
      scopeKind: input.scopeKind,
      scopeEntityId: input.scopeEntityId,
      scopeUrl: input.scopeUrl,
      selectionText: input.selectionText,
    },
    nowIso,
    options.libraryPage,
  )
  const userContent = (input.query || (input.selectionText ? '请解释当前选中文本' : '')).trim().slice(0, 4000)
  insertCopilotMessage(
    db,
    {
      sessionId: session.id,
      role: 'user',
      mode: 'local_evidence',
      content: userContent,
      status: 'completed',
    },
    nowIso,
  )
  const message = insertCopilotMessage(
    db,
    {
      sessionId: session.id,
      role: 'assistant',
      mode: 'local_evidence',
      content: local.answer,
      citations: local.citations,
      status: 'completed',
      tokenBudget: 0,
      tokensUsed: 0,
      usageEstimated: false,
    },
    nowIso,
  )
  return { ok: true, session, message, result: local }
}

function buildGroundedPrompt(local: LibraryQaResult, query: string, selection: string, budget: number): {
  prompt: string
  maxOutputTokens: number
  estimatedInputTokens: number
} {
  const safeBudget = Math.max(1000, Math.floor(budget))
  const maxOutputTokens = Math.min(MAX_OUTPUT_TOKENS, Math.max(MIN_OUTPUT_TOKENS, Math.floor(safeBudget * 0.35)))
  const maxInputTokens = Math.max(512, safeBudget - maxOutputTokens)

  const header = [
    '你是 GlassNews 本地情报副驾驶。只能依据下方带编号的本地证据回答用户问题。',
    '硬性规则：',
    '1. 每条事实论断必须使用证据编号引用，格式为 [S1]、[S2]；禁止编造未列出的编号、来源、数字或日期。',
    '2. 若证据不足，必须明确说明“本地证据不足”，不得自行补全事实。',
    '3. 来源未提供可核验发布时间时，不得写成发布日期，只能表述为本机观测时间。',
    '4. 涉及待证传闻（unverified）或已辟谣（debunked）时，必须保留风险或辟谣提示。',
    '5. 不得输出任何 API Key、令牌或内部路径。',
    '',
    `用户问题：${query || '请基于当前证据说明要点'}`,
    selection ? `当前选中文本：${selection.slice(0, 1200)}` : '',
    '',
    '本地证据：',
  ].filter(Boolean).join('\n')

  const limit = Math.min(local.citations.length, 10)
  const evidenceLines: string[] = []
  for (let i = 0; i < limit; i += 1) {
    const c = local.citations[i]
    if (!c) continue
    const source = c.sourceLabel ? ` | ${c.sourceLabel}` : ''
    const time = c.publishedAt ? ` | 来源时间 ${c.publishedAt}` : ` | 发布时间未知（本机观测 ${c.observedAt ?? '未知'}）`
    const url = c.url ? ` | ${c.url}` : ''
    const state = c.rumorState ? ` | 状态 ${c.rumorState}` : ''
    evidenceLines.push(`[${c.id}] ${c.title}${source}${time}${state}${url}\n摘要：${c.excerpt.slice(0, 220)}`)
  }
  let prompt = `${header}\n${evidenceLines.join('\n')}\n\n请用简洁中文回答，并保留 [S#] 引用。`
  if (estimateTokensFromText(prompt) > maxInputTokens) {
    const notice = '\n\n[注：证据已按 copilotTokenBudget 硬上限截断，请仅基于上方保留内容回答。]'
    const ratio = maxInputTokens / Math.max(1, estimateTokensFromText(prompt))
    const targetChars = Math.max(400, Math.floor((prompt.length - notice.length) * ratio * 0.92))
    prompt = `${prompt.slice(0, targetChars)}${notice}`
  }
  return { prompt, maxOutputTokens, estimatedInputTokens: estimateTokensFromText(prompt) }
}

function validateGroundedCitations(
  rawText: string,
  local: LibraryQaResult,
): { content: string; citations: CopilotCitation[]; strippedCount: number; referencedIds: string[] } {
  const allowed = new Map(local.citations.map((c) => [c.id, c]))
  const referenced: string[] = []
  let strippedCount = 0
  let content = String(rawText ?? '').replace(/\[(S\d+)\]/g, (match, id: string) => {
    if (!allowed.has(id)) {
      strippedCount += 1
      return '[未收录引用]'
    }
    if (!referenced.includes(id)) referenced.push(id)
    return match
  })
  if (local.hasRumorRisk && !/传闻|辟谣|unverified|debunked|风险/i.test(content)) {
    content = `${content.trim()}\n\n${GROUNDING_NOTICE}`
  }
  const citations = referenced
    .map((id) => allowed.get(id))
    .filter((c): c is CopilotCitation => Boolean(c))
  return { content: content.trim(), citations, strippedCount, referencedIds: referenced }
}

export interface AskGroundedOptions {
  now?: string
  settings?: unknown
  /** Allows existing unit fixtures only when a synthetic caller is also injected. */
  provider?: CopilotProviderConfig
  secretLookup?: (providerId: string) => string | null
  callProvider?: StructuredProviderCaller
  signal?: AbortSignal
}

/**
 * 可选 BYOK / Ollama 证据绑定追问：严格锚定 `library-qa.ts` 证据，
 * 强制 Token 预算、引用白名单校验、风险/辟谣提示与终态落库（completed/failed/aborted）。
 */
export async function askGroundedCopilot(
  db: DatabaseSync,
  input: CopilotAskInput,
  options: AskGroundedOptions = {},
): Promise<CopilotAskResult> {
  const fixtureProvider = options.callProvider ? options.provider : undefined
  const resolution = fixtureProvider
    ? fixtureProvider.kind === 'ollama' || fixtureProvider.secret?.trim()
      ? { ok: true as const, provider: fixtureProvider }
      : NO_API_KEY
    : resolveCopilotProvider(options.settings, options.secretLookup, input.providerId)
  if (!resolution.ok) return resolution
  if (options.signal?.aborted) return { ok: false, errorCode: 'aborted' }

  const nowIso = options.now ?? new Date().toISOString()
  const session = ensureSession(db, input, nowIso)
  const local = askLocalLibrary(
    db,
    {
      query: input.query,
      scopeKind: input.scopeKind,
      scopeEntityId: input.scopeEntityId,
      scopeUrl: input.scopeUrl,
      selectionText: input.selectionText,
    },
    nowIso,
    'provider',
  )
  const userContent = (input.query || (input.selectionText ? '请解释当前选中文本' : '')).trim().slice(0, 4000)
  const userMessage = insertCopilotMessage(
    db,
    {
      sessionId: session.id,
      role: 'user',
      mode: 'byok_grounded',
      content: userContent,
      status: 'completed',
    },
    nowIso,
  )

  const provider = resolution.provider
  const budget = Math.max(1000, Math.min(32_000, Math.floor(provider.tokenBudget || DEFAULT_COPILOT_BUDGET)))
  const running = insertCopilotMessage(
    db,
    {
      sessionId: session.id,
      role: 'assistant',
      mode: 'byok_grounded',
      content: '',
      citations: [],
      providerId: provider.providerId,
      model: provider.model,
      status: 'running',
      tokenBudget: budget,
      tokensUsed: 0,
      usageEstimated: false,
    },
    nowIso,
  )

  const controller = new AbortController()
  activeRuns.set(session.id, controller)
  const forwardAbort = () => controller.abort()
  options.signal?.addEventListener('abort', forwardAbort)
  if (options.signal?.aborted) controller.abort()

  const { prompt, maxOutputTokens } = buildGroundedPrompt(local, input.query, String(input.selectionText ?? ''), budget)
  const callProvider = options.callProvider ?? callStructuredProvider

  try {
    const result = await callProvider(
      { kind: provider.kind, baseUrl: provider.baseUrl, model: provider.model },
      prompt,
      provider.secret,
      { maxOutputTokens, signal: controller.signal, timeoutMs: 90_000 },
    )
    if (result.ok && !controller.signal.aborted) {
      const validated = validateGroundedCitations(result.text, local)
      const updated = updateCopilotMessage(
        db,
        running.id,
        {
          content: validated.content,
          citations: validated.citations,
          status: 'completed',
          tokensUsed: result.usage.totalTokens,
          usageEstimated: result.usage.estimated,
          providerId: provider.providerId,
          model: provider.model,
          errorCode: null,
          errorMessage: null,
        },
        nowIso,
      )
      return {
        ok: true,
        session,
        userMessage,
        assistantMessage: updated ?? running,
        localResult: local,
      }
    }
    const failure = result.ok ? undefined : result
    const aborted = controller.signal.aborted || failure?.aborted === true
    const status = aborted ? 'aborted' : 'failed'
    const errorCode = aborted ? 'aborted' : failure?.errorCode || 'provider_request'
    const errorMessage = redactSensitiveText(redactSecretText(
      aborted ? '已中止' : failure?.error || '模型请求失败',
      provider.secret,
    )).slice(0, 500)
    const updated = updateCopilotMessage(
      db,
      running.id,
      {
        status,
        errorCode,
        errorMessage,
        tokensUsed: 0,
        usageEstimated: false,
      },
      nowIso,
    )
    return {
      ok: false,
      session,
      userMessage,
      assistantMessage: updated ?? running,
      localResult: local,
      errorCode,
      errorMessage,
    }
  } catch (error) {
    const aborted = controller.signal.aborted
    const status = aborted ? 'aborted' : 'failed'
    const errorMessage = redactSensitiveText(redactSecretText(
      aborted ? '已中止' : error instanceof Error ? error.message : String(error),
      provider.secret,
    )).slice(0, 500)
    const updated = updateCopilotMessage(
      db,
      running.id,
      {
        status,
        errorCode: aborted ? 'aborted' : 'internal_error',
        errorMessage,
      },
      nowIso,
    )
    return {
      ok: false,
      session,
      userMessage,
      assistantMessage: updated ?? running,
      localResult: local,
      errorCode: aborted ? 'aborted' : 'internal_error',
      errorMessage,
    }
  } finally {
    options.signal?.removeEventListener('abort', forwardAbort)
    if (activeRuns.get(session.id) === controller) activeRuns.delete(session.id)
  }
}

export type { CopilotMessage }
