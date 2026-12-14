import type { BackendDebateInput, BackendDebateResult } from '../../src/contracts/backend'
import type { TopicCluster } from '../../src/contracts/glassnews'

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

export function buildDebatePrompt(cluster: TopicCluster, maxRounds: number): string {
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

export function classifyProviderError(error: unknown): BackendDebateResult['errorCode'] {
  const message = error instanceof Error ? error.message : ''
  if (/timeout|timed out|aborted|请求超时/i.test(message)) return 'provider_timeout'
  return 'provider_request'
}
