import type { DatabaseSync } from 'node:sqlite'
import type {
  FramingBriefCitation, FramingBriefInput, FramingBriefItem, FramingBriefResult, FramingLensResult,
} from '../../src/contracts/r34'
import { redactSensitiveText } from '../mcp/redaction'
import { resolveCopilotProvider, type StructuredProviderCaller } from './copilot-runner'
import { buildTopicFramingLens } from './framing-lens'
import { callStructuredProvider, estimateTokensFromText, redactSecretText } from './provider'

const MAX_BRIEF_CITATIONS = 12
const MAX_OUTPUT_TOKENS = 1024
const MIN_OUTPUT_TOKENS = 256
const activeBriefRuns = new Map<string, AbortController>()

export function abortFramingBrief(topicId?: string): boolean {
  if (topicId) {
    const controller = activeBriefRuns.get(topicId)
    if (!controller) return false
    controller.abort()
    return true
  }
  let aborted = false
  for (const controller of activeBriefRuns.values()) { controller.abort(); aborted = true }
  return aborted
}

function collectBriefCitations(lens: FramingLensResult): FramingBriefCitation[] {
  const picked: FramingBriefCitation[] = []
  let idx = 1
  const maxPerCamp = Math.max(1, ...lens.camps.map((c) => c.headlines.length))
  for (let round = 0; round < maxPerCamp && picked.length < MAX_BRIEF_CITATIONS; round += 1) {
    for (const camp of lens.camps) {
      const item = camp.headlines[round]
      if (!item || picked.length >= MAX_BRIEF_CITATIONS) continue
      picked.push({
        id: `S${idx++}`, sourceId: item.sourceId, dimension: camp.dimension, sourceLabel: item.sourceLabel,
        title: item.title, url: item.url, ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}),
        observedAt: item.observedAt, timeBasis: item.timeBasis,
      })
    }
  }
  return picked
}

function buildFramingPrompt(lens: FramingLensResult, citations: FramingBriefCitation[], tokenBudget: number) {
  const safeBudget = Math.max(1000, Math.min(32_000, Math.floor(tokenBudget)))
  const maxOutputTokens = Math.min(MAX_OUTPUT_TOKENS, Math.max(MIN_OUTPUT_TOKENS, Math.floor(safeBudget * 0.25)))
  const maxInputTokens = Math.max(512, safeBudget - maxOutputTokens)
  const header = [
    '你是 GlassNews 中立新闻多视角对照助手。请只基于下方编号来源，总结不同信息阵营的报道侧重分歧与覆盖盲区。',
    '硬性规则：1. 严格输出 JSON：{"divergences": string[], "blindspots": string[]}，每数组 1-4 条简洁中文句子。',
    '2. 每条句子必须带至少一个真实来源编号如 [S1]、[S2]；禁止编造编号、数字、日期或首发时间。',
    '3. 严禁使用政治立场标签，仅陈述各方关注维度、数据指标与信息缺口；“发布时间未知”不可写成首发时间。',
    `话题：${lens.headline} | 已覆盖：${lens.coveredDimensions.join(', ')} | 盲区：${lens.blindspotDimensions.join(', ') || '无'}`,
    '编号来源列表：',
  ].join('\n')
  const lines = citations.map((c) => {
    const timeNote = c.publishedAt ? `来源时间 ${c.publishedAt}` : `发布时间未知（观测 ${c.observedAt}）`
    return `[${c.id}] (${c.dimension} | ${c.sourceLabel} | ${timeNote}) ${c.title}`
  })
  let prompt = `${header}\n${lines.join('\n')}`
  if (estimateTokensFromText(prompt) > maxInputTokens) {
    const ratio = maxInputTokens / Math.max(1, estimateTokensFromText(prompt))
    prompt = prompt.slice(0, Math.max(360, Math.floor(prompt.length * ratio * 0.92)))
  }
  // 截断后只保留完整出现的来源行；模型没见过的编号不能算有效引用。
  const visible = citations.filter((_, index) => prompt.includes(lines[index]!))
  return { prompt, maxOutputTokens, visible }
}

function parseRawBriefLists(rawText: string): { divergences: string[]; blindspots: string[] } {
  const cleaned = String(rawText ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>
      const toList = (v: unknown) =>
        Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string').map((s) => s.trim()).filter(Boolean) : []
      return { divergences: toList(parsed.divergences), blindspots: toList(parsed.blindspots) }
    } catch { /* fallback below */ }
  }
  const lines = cleaned.split(/\r?\n/).map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim()).filter((l) => l.length >= 6)
  return { divergences: lines.slice(0, 4), blindspots: [] }
}

function filterCitedItems(sentences: string[], allowedIds: Set<string>, referenced: Set<string>) {
  const items: FramingBriefItem[] = []
  let strippedCount = 0
  for (const raw of sentences) {
    const validIds: string[] = []
    const text = raw
      .replace(/\[(S\d+)\]/g, (match, id: string) => {
        if (!allowedIds.has(id)) { strippedCount += 1; return '' }
        if (!validIds.includes(id)) validIds.push(id)
        referenced.add(id)
        return match
      })
      .replace(/\s{2,}/g, ' ')
      .trim()
    if (validIds.length === 0 || !text) continue
    items.push({ text, citationIds: validIds })
    if (items.length >= 4) break
  }
  return { items, strippedCount }
}

export interface GenerateFramingBriefOptions {
  settings?: unknown
  secretLookup?: (providerId: string) => string | null
  callProvider?: StructuredProviderCaller
  signal?: AbortSignal
  now?: string
}

export async function generateFramingBrief(
  db: DatabaseSync,
  input: FramingBriefInput,
  options: GenerateFramingBriefOptions = {},
): Promise<FramingBriefResult> {
  const topicId = String(input.topicId ?? '').trim()
  if (input.abort) {
    abortFramingBrief(topicId || undefined)
    return { ok: false, topicId, errorCode: 'aborted', errorMessage: '已中止分歧简报生成' }
  }
  if (!topicId) return { ok: false, topicId: '', errorCode: 'insufficient_sources', errorMessage: '缺少话题标识' }
  const resolution = resolveCopilotProvider(options.settings, options.secretLookup)
  if (!resolution.ok) {
    return {
      ok: false, topicId,
      errorCode: resolution.errorCode === 'no_api_key' ? 'credential_missing' : 'no_provider',
      errorMessage: resolution.errorMessage,
    }
  }
  if (options.signal?.aborted) return { ok: false, topicId, errorCode: 'aborted', errorMessage: '已中止' }
  const lens = buildTopicFramingLens(db, topicId, { collapseReprints: input.collapseReprints, now: options.now })
  if (!lens || lens.independentSourceCount < 2) {
    return { ok: false, topicId, errorCode: 'insufficient_sources', errorMessage: '独立来源不足 2 条，无法生成跨阵营分歧简报。' }
  }
  const provider = resolution.provider
  const { prompt, maxOutputTokens, visible: citations } = buildFramingPrompt(
    lens, collectBriefCitations(lens), provider.tokenBudget)
  const controller = new AbortController()
  activeBriefRuns.set(topicId, controller)
  const onAbort = () => controller.abort()
  options.signal?.addEventListener('abort', onAbort)
  if (options.signal?.aborted) controller.abort()

  const callProvider = options.callProvider ?? callStructuredProvider
  try {
    const result = await callProvider(
      { kind: provider.kind, baseUrl: provider.baseUrl, model: provider.model },
      prompt, provider.secret, { maxOutputTokens, signal: controller.signal, timeoutMs: 60_000 },
    )
    if (!result.ok || controller.signal.aborted) {
      const aborted = controller.signal.aborted || (!result.ok && result.aborted === true)
      const rawError = aborted ? '已中止' : !result.ok ? result.error || '模型请求失败' : '模型请求失败'
      return {
        ok: false, topicId, errorCode: aborted ? 'aborted' : 'provider_request',
        errorMessage: redactSensitiveText(redactSecretText(rawError, provider.secret)).slice(0, 400),
      }
    }
    const parsed = parseRawBriefLists(result.text)
    const allowedIds = new Set(citations.map((c) => c.id))
    const referenced = new Set<string>()
    const div = filterCitedItems(parsed.divergences, allowedIds, referenced)
    const blind = filterCitedItems(parsed.blindspots, allowedIds, referenced)
    return {
      ok: true, topicId, divergences: div.items, blindspots: blind.items,
      citations: citations.filter((c) => referenced.has(c.id)),
      providerId: provider.providerId, model: provider.model,
      tokensUsed: result.usage.totalTokens, usageEstimated: result.usage.estimated,
      strippedInvalidCitationCount: div.strippedCount + blind.strippedCount,
    }
  } catch (error) {
    const aborted = controller.signal.aborted
    const msg = aborted ? '已中止' : error instanceof Error ? error.message : String(error)
    return {
      ok: false, topicId, errorCode: aborted ? 'aborted' : 'internal_error',
      errorMessage: redactSensitiveText(redactSecretText(msg, provider.secret)).slice(0, 400),
    }
  } finally {
    options.signal?.removeEventListener('abort', onAbort)
    if (activeBriefRuns.get(topicId) === controller) activeBriefRuns.delete(topicId)
  }
}
