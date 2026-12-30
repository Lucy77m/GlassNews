import type { BackendDebateInput } from '../../../src/contracts/backend'
import type {
  CommentSynthesisCitation,
  CommentSynthesisErrorCode,
  CommentSynthesisRequest,
  CommentSynthesisResult,
  CommentSynthesisStance,
  CommentSynthesisViewpoint,
} from '../../../src/contracts/r22'
import { extractFirstJsonObject } from '../dossier-ai-runner'
import {
  callStructuredProvider,
  estimateTokensFromText,
  redactSecretText,
  type StructuredCallOptions,
  type StructuredCallResult,
} from '../provider'
import {
  MAX_COMMENT_CHARS,
  MAX_THREAD_COMMENTS,
  stripHtmlToPlainText,
} from './sanitize'

export const COMMENT_SYNTHESIS_DISCLAIMER = '基于真实公开评论提炼 · 非模拟推演'
export const DEFAULT_COMMENT_SYNTHESIS_BUDGET = 4000
const MIN_TOKEN_BUDGET = 1000
const MAX_TOKEN_BUDGET = 32_000
const MIN_OUTPUT_TOKENS = 256
const MAX_OUTPUT_TOKENS = 1600
const DEFAULT_TIMEOUT_MS = 60_000
const MAX_VIEWPOINTS = 8
const VALID_STANCES: readonly CommentSynthesisStance[] = ['support', 'oppose', 'neutral', 'question']

type Row = Record<string, unknown>

function record(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {}
}

export interface CommentSynthesisProviderConfig {
  providerId: string
  kind: BackendDebateInput['kind']
  baseUrl: string
  model: string
  secret?: string
  tokenBudget: number
}

export type CommentSynthesisProviderResolution =
  | { ok: true; provider: CommentSynthesisProviderConfig }
  | { ok: false; errorCode: 'no_provider' | 'no_api_key'; errorMessage: string }

export type StructuredProviderCaller = (
  input: Pick<BackendDebateInput, 'kind' | 'baseUrl' | 'model'>,
  prompt: string,
  secret?: string,
  options?: StructuredCallOptions,
) => Promise<StructuredCallResult>

/**
 * 解析可选评论观点提炼服务商：复用 BYOK / 本地 Ollama 与 `byok.commentSynthesisTokenBudget`。
 * 仅在用户显式配置并启用 BYOK 时可用；默认评论浏览完全 Zero-AI，无需任何模型配置。
 */
export function resolveCommentSynthesisProvider(
  rawSettings: unknown,
  secretLookup: (providerId: string) => string | null = () => null,
): CommentSynthesisProviderResolution {
  const noProvider: CommentSynthesisProviderResolution = {
    ok: false,
    errorCode: 'no_provider',
    errorMessage:
      '请先在设置 → AI 与模型中启用并配置 BYOK 或本地 Ollama，再发起可选评论观点提炼；默认评论浏览无需任何 AI 配置。',
  }
  const byok = record(record(rawSettings).byok)
  if (byok.enabled !== true) return noProvider
  const slots = record(byok.slots)
  const slotModel =
    String(slots.commentSynthesisModel ?? '').trim() ||
    String(slots.fastDebateModel ?? '').trim() ||
    String(slots.reportModel ?? '').trim()
  const providers = Array.isArray(byok.providers) ? byok.providers : []
  const enabledProviders = providers.filter(
    (p): p is Row => Boolean(p) && typeof p === 'object' && (p as Row).enabled === true,
  )
  if (enabledProviders.length === 0) return noProvider

  const activeProviderId = String(byok.activeProviderId ?? '').trim()
  let chosen = enabledProviders.find((p) => String(p.id ?? '') === activeProviderId) ?? enabledProviders[0]
  let model = slotModel
  if (slotModel.includes(':')) {
    const [slotPid, ...rest] = slotModel.split(':')
    const matched = enabledProviders.find((p) => String(p.id ?? '') === slotPid)
    if (matched) {
      chosen = matched
      model = rest.join(':').trim()
    }
  }

  const providerId = String(chosen.id ?? '').trim()
  const kind = String(chosen.kind ?? 'openai-compatible') as BackendDebateInput['kind']
  const baseUrl = String(chosen.baseUrl ?? '').trim()
  const finalModel = model || String(chosen.defaultModel ?? chosen.model ?? '').trim()
  if (!providerId || !baseUrl || !finalModel) return noProvider

  const rawBudget = Number(byok.commentSynthesisTokenBudget)
  const tokenBudget =
    Number.isFinite(rawBudget) && rawBudget >= MIN_TOKEN_BUDGET
      ? Math.min(MAX_TOKEN_BUDGET, Math.round(rawBudget))
      : DEFAULT_COMMENT_SYNTHESIS_BUDGET

  const secret = kind === 'ollama' ? undefined : secretLookup(providerId) ?? undefined
  if (kind !== 'ollama' && !secret?.trim()) {
    return {
      ok: false,
      errorCode: 'no_api_key',
      errorMessage: '当前模型服务商尚未配置 API Key，请先在设置 → AI 与模型中填入密钥后再重试。',
    }
  }
  return {
    ok: true,
    provider: { providerId, kind, baseUrl, model: finalModel, secret, tokenBudget },
  }
}

interface PreparedComment {
  id: string
  label: string
  platformLabel: string
  author: string
  body: string
  likeCount: number
}

function prepareComments(rawComments: unknown): PreparedComment[] {
  const source = Array.isArray(rawComments) ? rawComments : []
  const seen = new Set<string>()
  const prepared: PreparedComment[] = []
  for (const item of source) {
    if (prepared.length >= MAX_THREAD_COMMENTS) break
    const raw = record(item)
    const id = String(raw.id ?? '').trim().slice(0, 160)
    if (!id || seen.has(id)) continue
    const body = stripHtmlToPlainText(String(raw.body ?? '')).slice(0, MAX_COMMENT_CHARS)
    if (!body) continue
    seen.add(id)
    const likeRaw = Number(raw.likeCount)
    prepared.push({
      id,
      label: `C${prepared.length + 1}`,
      platformLabel: stripHtmlToPlainText(String(raw.platformLabel ?? '')).slice(0, 60),
      author: stripHtmlToPlainText(String(raw.author ?? '')).slice(0, 80),
      body,
      likeCount: Number.isFinite(likeRaw) && likeRaw > 0 ? Math.round(likeRaw) : 0,
    })
  }
  return prepared
}

function buildPrompt(title: string, comments: PreparedComment[], maxBodyChars: number): string {
  const lines = comments.map((comment) => {
    const header = `${comment.platformLabel ? `${comment.platformLabel} · ` : ''}${comment.author || '匿名网友'}`
    return `[${comment.label}] ${header}：${comment.body.slice(0, maxBodyChars)}`
  })
  return [
    '你是 GlassNews 的可选评论观点提炼助手。请只基于下方编号评论提炼观点，严禁编造评论或引用未列出的编号。',
    '',
    `内容标题：${title || '未命名内容'}`,
    '',
    '真实公开评论列表（每条形如 [C1] 平台 · 作者：正文）：',
    lines.join('\n'),
    '',
    '输出要求：',
    '1. 只输出一个 JSON 对象，不要输出 Markdown 代码块或其它说明文字：',
    '{"summary":"...","viewpoints":[{"label":"...","summary":"...","stance":"support|oppose|neutral|question","citedCommentIds":["C1"]}]}',
    '2. summary 用中文概括整体讨论不超过 300 字，viewpoints 最多 6 条；每条 label 不超过 20 字、summary 不超过 200 字。',
    '3. citedCommentIds 只能使用上方真实存在的评论编号（如 "C1"），每条观点至少引用 1 条真实评论；不得引用未出现的编号。',
    '4. 若评论信息不足、互相矛盾或存在待证传闻，请在 summary 中如实说明，不得编造事实。',
    '5. 这是对真实公开评论的归纳（基于真实公开评论提炼 · 非模拟推演），不是预测或模拟发言。',
  ].join('\n')
}

function enforceBudget(
  title: string,
  comments: PreparedComment[],
  tokenBudget: number,
): { prompt: string; maxOutputTokens: number } {
  const safeBudget = Math.min(MAX_TOKEN_BUDGET, Math.max(MIN_TOKEN_BUDGET, Math.floor(tokenBudget)))
  const reservedOutput = Math.min(
    MAX_OUTPUT_TOKENS,
    Math.max(MIN_OUTPUT_TOKENS, Math.floor(safeBudget * 0.35)),
  )
  const maxInputTokens = Math.max(512, safeBudget - reservedOutput)

  let maxBodyChars = MAX_COMMENT_CHARS
  let active = comments
  let prompt = buildPrompt(title, active, maxBodyChars)
  while (estimateTokensFromText(prompt) > maxInputTokens && maxBodyChars > 120) {
    maxBodyChars = Math.floor(maxBodyChars * 0.7)
    prompt = buildPrompt(title, active, maxBodyChars)
  }
  while (estimateTokensFromText(prompt) > maxInputTokens && active.length > 1) {
    active = active.slice(0, active.length - 1)
    prompt = buildPrompt(title, active, maxBodyChars)
  }
  if (estimateTokensFromText(prompt) > maxInputTokens) {
    const ratio = maxInputTokens / estimateTokensFromText(prompt)
    prompt = prompt.slice(0, Math.max(320, Math.floor(prompt.length * ratio * 0.9)))
  }
  const estimatedInput = estimateTokensFromText(prompt)
  const remainingForOutput = Math.max(MIN_OUTPUT_TOKENS, safeBudget - estimatedInput)
  const maxOutputTokens = Math.min(MAX_OUTPUT_TOKENS, remainingForOutput)
  return { prompt, maxOutputTokens }
}

interface SynthesisUsage {
  promptTokens: number
  completionTokens: number
  usageEstimated: boolean
}

function normalizeLabelToken(raw: unknown, labels: Set<string>): string | null {
  const value = String(raw ?? '')
    .trim()
    .replace(/^[\[【（(]+/, '')
    .replace(/[\]】）)]+$/, '')
    .trim()
    .toUpperCase()
  if (!/^C\d+$/.test(value)) return null
  return labels.has(value) ? value : null
}

function sanitizeSummaryText(
  raw: string,
  labels: Set<string>,
): { text: string; validLabels: string[]; unknownCount: number } {
  const plain = stripHtmlToPlainText(raw).slice(0, 1200)
  const validLabels: string[] = []
  let unknownCount = 0
  const text = plain.replace(/([\[【])\s*C(\d+)\s*([\]】])/gi, (_match, open: string, digits: string, close: string) => {
    const label = `C${digits}`
    if (labels.has(label)) {
      if (!validLabels.includes(label)) validLabels.push(label)
      return `${open}${label}${close}`
    }
    unknownCount += 1
    return ''
  })
  return { text: text.trim(), validLabels, unknownCount }
}

/**
 * 可选 AI 评论观点提炼：手动触发、仅已配置 BYOK/Ollama、强制 `[C1]..[Cn]` 真实评论白名单，
 * 输出恒带「基于真实公开评论提炼 · 非模拟推演」声明；绝不编造评论或调用真实付费模型（单测全程 Mock）。
 */
export async function synthesizeComments(
  rawRequest: CommentSynthesisRequest,
  provider: CommentSynthesisProviderConfig,
  options: {
    callProvider?: StructuredProviderCaller
    now?: () => number
    signal?: AbortSignal
    timeoutMs?: number
  } = {},
): Promise<CommentSynthesisResult> {
  const now = options.now ?? (() => Date.now())
  const startedAt = now()
  const finish = (
    partial: Omit<
      CommentSynthesisResult,
      'disclaimer' | 'model' | 'providerId' | 'durationMs'
    > & { citations?: CommentSynthesisCitation[]; citedCommentIds?: string[] },
  ): CommentSynthesisResult => ({
    ...partial,
    citations: partial.citations ?? [],
    citedCommentIds: partial.citedCommentIds ?? [],
    disclaimer: COMMENT_SYNTHESIS_DISCLAIMER,
    model: provider.model,
    providerId: provider.providerId,
    durationMs: Math.max(0, now() - startedAt),
  })
  const fail = (
    errorCode: CommentSynthesisErrorCode,
    errorMessage: string,
    usage?: SynthesisUsage,
  ): CommentSynthesisResult =>
    finish({
      ok: false,
      status: 'failed',
      errorCode,
      errorMessage: redactSecretText(errorMessage),
      summary: '',
      viewpoints: [],
      citations: [],
      citedCommentIds: [],
      promptTokens: usage?.promptTokens ?? 0,
      completionTokens: usage?.completionTokens ?? 0,
      usageEstimated: usage?.usageEstimated ?? true,
    })

  if (options.signal?.aborted) {
    return fail('aborted', '评论观点提炼已取消')
  }
  const request = record(rawRequest)
  const title = stripHtmlToPlainText(String(request.title ?? '')).slice(0, 240)
  const comments = prepareComments(request.comments)
  if (comments.length === 0) {
    return fail('no_comments', '暂无可提炼的真实公开评论')
  }

  const { prompt, maxOutputTokens } = enforceBudget(title, comments, provider.tokenBudget)
  const callProvider = options.callProvider ?? callStructuredProvider

  let callResult: StructuredCallResult
  try {
    callResult = await callProvider(
      { kind: provider.kind, baseUrl: provider.baseUrl, model: provider.model },
      prompt,
      provider.secret,
      {
        maxOutputTokens,
        ...(options.signal ? { signal: options.signal } : {}),
        timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      },
    )
  } catch {
    if (options.signal?.aborted) return fail('aborted', '评论观点提炼已取消')
    return fail('provider_request', '评论观点提炼请求失败，请稍后重试')
  }
  if (options.signal?.aborted) {
    return fail('aborted', '评论观点提炼已取消')
  }
  if (!callResult.ok) {
    if (callResult.aborted) {
      const aborted = Boolean(options.signal?.aborted)
      return fail(
        aborted ? 'aborted' : 'provider_timeout',
        aborted ? '评论观点提炼已取消' : '评论观点提炼超时，请稍后重试',
      )
    }
    const code: CommentSynthesisErrorCode =
      callResult.errorCode === 'provider_timeout' ? 'provider_timeout' : 'provider_request'
    return fail(code, callResult.error || '评论观点提炼请求失败，请稍后重试')
  }

  const usage: SynthesisUsage = {
    promptTokens: callResult.usage.promptTokens || estimateTokensFromText(prompt),
    completionTokens: callResult.usage.completionTokens || estimateTokensFromText(callResult.text),
    usageEstimated: callResult.usage.estimated,
  }

  const parsed = extractFirstJsonObject(callResult.text)
  if (!parsed) {
    return fail('parse_failed', '模型输出未能解析为 JSON，已拒绝采信，请重试', usage)
  }

  const labelToId = new Map(comments.map((comment) => [comment.label, comment.id] as const))
  const labels = new Set(labelToId.keys())
  const rawSummary = typeof parsed.summary === 'string' ? parsed.summary : ''
  const summaryInfo = sanitizeSummaryText(rawSummary, labels)
  let unknownCitations = summaryInfo.unknownCount
  let validCitations = 0
  const orderedLabels: string[] = []
  const orderedSeen = new Set<string>()
  const registerLabels = (found: string[]): void => {
    for (const label of found) {
      if (!orderedSeen.has(label)) {
        orderedSeen.add(label)
        orderedLabels.push(label)
      }
    }
  }
  registerLabels(summaryInfo.validLabels)

  const rawViewpoints = Array.isArray(parsed.viewpoints) ? parsed.viewpoints : []
  const viewpoints: CommentSynthesisViewpoint[] = []
  for (const item of rawViewpoints) {
    if (viewpoints.length >= MAX_VIEWPOINTS) break
    const row = record(item)
    const label = stripHtmlToPlainText(String(row.label ?? '')).slice(0, 60) || `观点 ${viewpoints.length + 1}`
    const summaryText = stripHtmlToPlainText(String(row.summary ?? row.text ?? '')).slice(0, 600)
    if (!summaryText) continue
    const stanceRaw = String(row.stance ?? '').trim().toLowerCase() as CommentSynthesisStance
    const stance: CommentSynthesisStance = VALID_STANCES.includes(stanceRaw) ? stanceRaw : 'neutral'
    const citedRaw = Array.isArray(row.citedCommentIds)
      ? row.citedCommentIds
      : Array.isArray(row.citations)
        ? row.citations
        : []
    const citedLabels: string[] = []
    const citedSeen = new Set<string>()
    for (const citation of citedRaw) {
      const token = normalizeLabelToken(citation, labels)
      if (token) {
        if (!citedSeen.has(token)) {
          citedSeen.add(token)
          citedLabels.push(token)
        }
      } else {
        unknownCitations += 1
      }
    }
    if (citedLabels.length === 0) continue
    validCitations += citedLabels.length
    registerLabels(citedLabels)
    viewpoints.push({
      label,
      summary: summaryText,
      stance,
      citedCommentIds: citedLabels.map((token) => labelToId.get(token) as string),
    })
  }
  validCitations += summaryInfo.validLabels.length

  const citationLabels = [...new Set(orderedLabels)]
  const citations: CommentSynthesisCitation[] = citationLabels.map((label) => ({
    commentId: labelToId.get(label) as string,
    label,
  }))
  const citedCommentIds = [...new Set(citations.map((citation) => citation.commentId))]

  if (validCitations === 0 && unknownCitations === 0) {
    return fail('invalid_citation', '模型输出未引用任何真实评论编号，已拒绝采信，请重试', usage)
  }
  if (validCitations === 0 && unknownCitations > 0) {
    return fail('invalid_citation', '模型引用了评论白名单之外的编号，已拒绝采信，请重试', usage)
  }
  if (!summaryInfo.text && viewpoints.length === 0) {
    return fail('parse_failed', '模型输出未包含可采信的观点或摘要，请重试', usage)
  }

  return finish({
    ok: true,
    status: 'completed',
    summary: summaryInfo.text,
    viewpoints,
    citations,
    citedCommentIds,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    usageEstimated: usage.usageEstimated,
  })
}
