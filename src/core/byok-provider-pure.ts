/**
 * Pure TS shared core: structured LLM protocol layer (OpenAI-compatible / Anthropic /
 * Ollama) + debate prompt + grounded-copilot prompt/validation + secret redaction +
 * usage estimation. Fetch is injected (`options.fetchImpl`), so zero Node/Electron deps.
 */
import type { BackendDebateInput, BackendDebateResult } from '../../src/contracts/backend'
import type { TopicCluster } from '../../src/contracts/glassnews'
import type { LibraryQaResult, CopilotCitation } from '../../src/contracts/r20'
import type { FetchLike } from './http-fetch'
import { checkSafeSelfHostedUrl } from './url-safety'

export type DebateProviderPayload = {
  endpoint: string
  headers: Record<string, string>
  body: Record<string, unknown>
}

/** 允许的观察员视角：必须与 `DebateMessage.observerRole` 白名单严格一致。 */
export const DEBATE_OBSERVER_ROLES = [
  'insider',
  'public',
  'skeptic',
  'historian',
  'viral_analyst',
] as const

const INPUT_SCHEMA = `{
  "messages": [
    { "observerRole": "insider|public|skeptic|historian|viral_analyst", "observerName": "视角名称", "stanceTag": "立场标签", "content": "发言正文", "citedSourceIds": ["src-1"], "round": 1 }
  ],
  "consensus": ["已达成的基本共识"],
  "coreDivergences": ["核心分歧或风险"],
  "branches72h": [
    { "title": "分支标题", "probabilityRange": "40%-55%", "triggerSignal": "可观测的触发信号", "outcomeSummary": "该分支的走向概述" }
  ]
}`

/** Desktop may inject its evidence section; mobile keeps the same prompt it already used. */
export function buildDebatePrompt(cluster: TopicCluster, maxRounds: number, evidenceSection?: string): string {
  const sources = cluster.sources
    .map((source) => `[${source.id}] ${source.title}\n${source.excerpt}\n${source.url}`)
    .join('\n\n')
  return [
    '你是 GlassNews 的多方研判引擎。只使用下列议题和信源，事实性陈述必须引用对应 sourceId；无法引用的推断必须显式写成推演假设。',
    '',
    '## 输出要求',
    '- 只输出单个 JSON 对象，不要 Markdown、不要代码块围栏、不要任何解释性前缀。',
    '- 顶层字段必须且只能为 messages、consensus、coreDivergences、branches72h。',
    '',
    '## JSON Schema',
    INPUT_SCHEMA,
    '',
    '## 字段约束',
    `- messages 至少 3 条，覆盖不同视角；每条必须含 observerRole、observerName、stanceTag、content、citedSourceIds、round。`,
    `- observerRole 只允许这 5 个值：${DEBATE_OBSERVER_ROLES.join(' / ')}。`,
    `- round 为整数，取值范围 1..${maxRounds}，第一轮为各自观点，后续轮为补充与质疑。`,
    '- branches72h 至少 2 条，每条必须含 title、probabilityRange、triggerSignal、outcomeSummary 四个键。',
    '- citedSourceIds 必须填原始信源 ID 字符串本身（例如 "src-1"），不要加方括号、不要加引号外的修饰、不要编造议题之外的新 ID。',
    '- consensus / coreDivergences 为字符串数组。',
    '',
    ...(evidenceSection === undefined ? [] : [evidenceSection]),
    `## 议题\n${cluster.headline}`,
    cluster.neutralSummary,
    '## 信源',
    sources,
  ].join('\n')
}

/** Ollama 原生接口挂在根路径，`/v1` 只属于 OpenAI 兼容层，需先归一化。 */
export function normalizeOllamaBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  return trimmed.replace(/\/v1$/i, '')
}

function resolveDebateEndpoint(input: Pick<BackendDebateInput, 'kind' | 'baseUrl'>): string {
  if (input.kind === 'ollama') return `${normalizeOllamaBaseUrl(input.baseUrl)}/api/chat`
  const root = input.baseUrl.trim().replace(/\/+$/, '')
  return `${root}${input.kind === 'anthropic' ? '/messages' : '/chat/completions'}`
}

/** 按 kind 严格隔离鉴权头：Anthropic 只认 x-api-key，OpenAI 兼容只认 Bearer，Ollama 完全不带。 */
function buildDebateHeaders(kind: BackendDebateInput['kind'], secret?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (kind === 'ollama') return headers
  if (kind === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01'
    if (secret) headers['x-api-key'] = secret
    return headers
  }
  if (secret) headers.Authorization = `Bearer ${secret}`
  return headers
}

export function buildDebateProviderPayload(
  input: BackendDebateInput,
  cluster: TopicCluster,
  secret?: string,
): DebateProviderPayload {
  return buildStructuredProviderPayload(input, buildDebatePrompt(cluster, input.maxRounds), secret)
}

export function buildStructuredProviderPayload(
  input: Pick<BackendDebateInput, 'kind' | 'baseUrl' | 'model'>,
  prompt: string,
  secret?: string,
): DebateProviderPayload {
  const endpoint = resolveDebateEndpoint(input)
  const messages = [{ role: 'user', content: prompt }]
  const body =
    input.kind === 'anthropic'
      ? { model: input.model, max_tokens: 5000, messages }
      : input.kind === 'ollama'
        ? { model: input.model, messages, stream: false, format: 'json' }
        : { model: input.model, messages, response_format: { type: 'json_object' } }
  return { endpoint, headers: buildDebateHeaders(input.kind, secret), body }
}

/** 脱敏任意错误文本：抹掉已保存密钥原文与常见密钥前缀。 */
export function redactSecretText(text: string, secret?: string | null): string {
  let out = String(text ?? '')
  if (secret && secret.trim().length >= 4) {
    out = out.split(secret.trim()).join('••••')
  }
  return out
    .replace(/Bearer\s+[A-Za-z0-9._\-*/+=]+/gi, 'Bearer ••••')
    .replace(/\b(?:sk|pk|rk|ak|gsk|xai|api|key)[-_][A-Za-z0-9_\-]{6,}/gi, '••••')
    .replace(/[A-Za-z0-9_-]{32,}/g, '••••')
}

/** 从非 2xx 响应体提取简短脱敏错误摘要（绝不回传密钥）。 */
export async function readProviderErrorDetail(
  response: Response,
  secret?: string | null,
): Promise<string> {
  let raw = ''
  try {
    raw = await response.text()
  } catch {
    return ''
  }
  if (!raw) return ''

  let detail = raw
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object') {
      const rec = parsed as Record<string, unknown>
      const error = rec.error
      if (typeof error === 'string') {
        detail = error
      } else if (error && typeof error === 'object') {
        const message = (error as Record<string, unknown>).message
        detail = typeof message === 'string' ? message : JSON.stringify(error)
      } else if (typeof rec.message === 'string') {
        detail = rec.message
      }
    }
  } catch {
    // 非 JSON 响应体保留原文，交由下游截断
  }

  const cleaned = redactSecretText(detail, secret).replace(/\s+/g, ' ').trim()
  return cleaned.slice(0, 160)
}

export function extractProviderText(kind: BackendDebateInput['kind'], payload: unknown): string {
  const record = payload as { choices?: Array<{ message?: { content?: string } }>; content?: Array<{ text?: string }>; message?: { content?: string } }
  if (kind === 'anthropic') return record.content?.map((item) => item.text ?? '').join('\n') ?? ''
  if (kind === 'ollama') return record.message?.content ?? ''
  return record.choices?.[0]?.message?.content ?? ''
}

export interface ProviderUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  /** 服务端未回传原生 usage 时为 true，表示按字符确定性估算。 */
  estimated: boolean
}

/**
 * 优先读取 provider 原生 usage（OpenAI `usage`、Anthropic `usage`、
 * Ollama `prompt_eval_count` / `eval_count`）；缺失时返回 null，由调用方估算并标记。
 */
export function extractProviderUsage(
  kind: BackendDebateInput['kind'],
  payload: unknown,
): ProviderUsage | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  const pick = (value: unknown): number => {
    const num = Number(value)
    return Number.isFinite(num) && num > 0 ? Math.round(num) : 0
  }
  if (kind === 'ollama') {
    const promptTokens = pick(record.prompt_eval_count)
    const completionTokens = pick(record.eval_count)
    if (!promptTokens && !completionTokens) return null
    return {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      estimated: false,
    }
  }
  const usage = record.usage
  if (!usage || typeof usage !== 'object') return null
  const bag = usage as Record<string, unknown>
  const promptTokens = pick(bag.prompt_tokens ?? bag.input_tokens)
  const completionTokens = pick(bag.completion_tokens ?? bag.output_tokens)
  const totalTokens = pick(bag.total_tokens) || promptTokens + completionTokens
  if (!totalTokens) return null
  return { promptTokens, completionTokens, totalTokens, estimated: false }
}

/** 确定性 Token 估算：中日韩字符按 1 token/字，其余按 ~4 字符/token。 */
export function estimateTokensFromText(text: string): number {
  let cjk = 0
  let other = 0
  for (const char of text) {
    if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(char)) cjk += 1
    else other += 1
  }
  return Math.max(1, Math.ceil(cjk + other / 4))
}

export interface StructuredCallOptions {
  maxOutputTokens?:number
  signal?: AbortSignal
  timeoutMs?: number
  /** 单次响应体上限，避免异常网关返回巨量内容。 */
  maxResponseChars?: number
  /** 注入式 fetch（移动端走原生 http-bridge，桌面端注入了 net-client 路由）。缺省回退 globalThis.fetch。 */
  fetchImpl?: FetchLike
}

export type StructuredCallResult =
  | { ok: true; text: string; usage: ProviderUsage }
  | { ok: false; errorCode: BackendDebateResult['errorCode']; error: string; aborted: boolean }

/**
 * 统一的结构化模型调用：支持 AbortSignal（真实中止）、超时、原生 usage 读取
 * 与确定性估算回退。绝不回传密钥。
 */
export async function callStructuredProvider(
  input: Pick<BackendDebateInput, 'kind' | 'baseUrl' | 'model'>,
  prompt: string,
  secret: string | undefined,
  options: StructuredCallOptions = {},
): Promise<StructuredCallResult> {
  const request = buildStructuredProviderPayload(input, prompt, secret)
  const endpointCheck = checkSafeSelfHostedUrl(request.endpoint)
  if (!endpointCheck.ok) {
    return {
      ok: false,
      errorCode: 'provider_request',
      error: `模型服务地址不被允许：${endpointCheck.error}`,
      aborted: false,
    }
  }
  if (options.maxOutputTokens) {
    if (input.kind === 'ollama') request.body.options = { num_predict: options.maxOutputTokens }
    else request.body.max_tokens = options.maxOutputTokens
  }
  if (options.signal?.aborted) {
    return { ok: false, errorCode: 'provider_timeout', error: '推演已中止', aborted: true }
  }
  const timeoutMs = options.timeoutMs ?? (input.kind === 'ollama' ? 180_000 : 120_000)
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const forwardAbort = () => controller.abort()
  options.signal?.addEventListener('abort', forwardAbort)

  const fetchImpl: FetchLike = options.fetchImpl ?? globalThis.fetch
  const send = (body: Record<string, unknown>) =>
    fetchImpl(request.endpoint, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(body),
      redirect: 'error',
      signal: controller.signal,
    })

  try {
    let response = await send(request.body)
    if (
      response.status === 400 &&
      input.kind === 'openai-compatible' &&
      'response_format' in request.body
    ) {
      // Explicit allowlist: never spread the request body into the retry payload.
      const retryBody: Record<string, unknown> = {}
      for (const key of ['model', 'messages', 'max_tokens', 'stream', 'format', 'temperature']) {
        if (key in request.body) retryBody[key] = request.body[key]
      }
      response = await send(retryBody)
    }
    if (!response.ok) {
      const detailText = await readProviderErrorDetail(response, secret)
      return {
        ok: false,
        errorCode: 'provider_request',
        error: `模型服务返回状态 ${response.status}${detailText ? `：${detailText}` : ''}`,
        aborted: false,
      }
    }
    const payload = (await response.json()) as unknown
    const raw = extractProviderText(input.kind, payload)
    const limit = options.maxResponseChars ?? 120_000
    const text = raw.length > limit ? raw.slice(0, limit) : raw
    const usage =
      extractProviderUsage(input.kind, payload) ?? {
        promptTokens: estimateTokensFromText(prompt),
        completionTokens: estimateTokensFromText(text),
        totalTokens: estimateTokensFromText(prompt) + estimateTokensFromText(text),
        estimated: true,
      }
    return { ok: true, text, usage }
  } catch (error) {
    const userAborted = options.signal?.aborted === true
    const aborted = userAborted
    return {
      ok: false,
      errorCode: userAborted || timedOut ? 'provider_timeout' : classifyProviderError(error),
      error: timedOut
        ? '模型请求超时'
        : userAborted
          ? '推演已中止'
          : error instanceof Error
            ? error.message
            : '模型请求失败',
      aborted,
    }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', forwardAbort)
  }
}

export function classifyProviderError(error: unknown): BackendDebateResult['errorCode'] {
  const message = error instanceof Error ? error.message : ''
  if (/timeout|timed out|aborted|请求超时/i.test(message)) return 'provider_timeout'
  return 'provider_request'
}

/* ------------------------------------------------------------------ */
/* Grounded copilot prompt + citation whitelist (moved from runner)    */
/* ------------------------------------------------------------------ */

const COPILOT_MIN_OUTPUT_TOKENS = 256
const COPILOT_MAX_OUTPUT_TOKENS = 4096

export const GROUNDING_NOTICE = '证据提示：包含待证传闻或已辟谣内容，请以官方或当事方公开信息为准。'

/** 构建证据绑定副驾驶 Prompt（`[S1]..[Sn]` 白名单 + tokenBudget 硬截断）。 */
export function buildGroundedPrompt(local: LibraryQaResult, query: string, selection: string, budget: number): {
  prompt: string
  maxOutputTokens: number
  estimatedInputTokens: number
} {
  const safeBudget = Math.max(1000, Math.floor(budget))
  const maxOutputTokens = Math.min(COPILOT_MAX_OUTPUT_TOKENS, Math.max(COPILOT_MIN_OUTPUT_TOKENS, Math.floor(safeBudget * 0.35)))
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

/** 白名单校验 `[S1]..[Sn]` 引用，剔除未收录编号并补风险提示。 */
export function validateGroundedCitations(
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

/** R22 评论观点提炼强制免责声明（非模拟推演）。 */
export const COMMENT_SYNTHESIS_DISCLAIMER = '基于真实公开评论提炼 · 非模拟推演'
