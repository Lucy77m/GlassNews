/**
 * Stage A3 D2 — Mobile AI assistant: Zero-AI local evidence copilot (default, key-free) plus a
 * strictly opt-in BYOK enhancement layer (copilot Q&A, reader summary/translate, comment synthesis,
 * topic debate card). BYOK paths are only invoked on explicit user action, are HTTPS-only, hard
 * token-budgeted, citation-whitelisted and never echo API keys.
 */
import {
  COMMENT_SYNTHESIS_DISCLAIMER,
  GROUNDING_NOTICE,
  buildGroundedPrompt,
  callStructuredProvider,
  estimateTokensFromText,
  redactSecretText,
  validateGroundedCitations,
} from '@/core'
import type {
  CopilotAskInput,
  CopilotAskResult,
  CopilotCitation,
  CopilotLocalAskResult,
  CopilotMessage,
  CopilotSession,
  LibraryQaResult,
} from '@/contracts/r20'
import { createMobileByokFetch } from '@/mobile/native/http-bridge'
import {
  byokApiKeyVaultKey,
  createMobileVault,
  type MobileVaultClient,
} from '@/mobile/native/vault-bridge'
import type {
  MobileByokProviderConfig,
  MobileCopilotMessageRow,
  MobileCopilotSessionRow,
  MobileRepository,
} from '@/mobile/storage'

function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function sessionRowToContract(row: MobileCopilotSessionRow): CopilotSession {
  return {
    id: row.id,
    title: row.title,
    scopeKind: row.scope_kind as CopilotSession['scopeKind'],
    ...(row.scope_entity_id ? { scopeEntityId: row.scope_entity_id } : {}),
    ...(row.scope_url ? { scopeUrl: row.scope_url } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function messageRowToContract(row: MobileCopilotMessageRow): CopilotMessage {
  return {
    id: row.id,
    sessionId: row.session_id,
    role: row.role,
    mode: row.mode,
    content: row.content,
    citations: safeCitations(row.citations_json),
    ...(row.provider_id ? { providerId: row.provider_id } : {}),
    ...(row.model ? { model: row.model } : {}),
    status: row.status,
    tokenBudget: row.token_budget,
    tokensUsed: row.tokens_used,
    usageEstimated: row.usage_estimated === 1,
    ...(row.error_code ? { errorCode: row.error_code } : {}),
    ...(row.error_message ? { errorMessage: row.error_message } : {}),
    createdAt: row.created_at,
  }
}

function safeCitations(raw: string): CopilotCitation[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as CopilotCitation[]) : []
  } catch {
    return []
  }
}

function tokenize(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2),
    ),
  ).slice(0, 12)
}

/**
 * Zero-AI default copilot: search local topics / sources / revisions / highlights / rumor states and
 * synthesize a deterministic answer with `[S1]..[Sn]` citations. Never calls any model.
 */
export async function askMobileLocalLibrary(
  repo: MobileRepository,
  question: string,
  selection: string = '',
): Promise<LibraryQaResult> {
  const [sources, topics, links, highlights, rumorStates] = await Promise.all([
    repo.listSources(),
    repo.listTopics(),
    repo.listTopicSources(),
    repo.listHighlights(),
    repo.listTopicRumorStates(),
  ])
  const rumorByTopic = new Map(rumorStates.map((r) => [r.topic_id, r]))
  const topicBySourceId = new Map<string, string>()
  for (const l of links) topicBySourceId.set(l.source_id, l.topic_id)
  const needles = tokenize(`${question} ${selection}`)

  const scored = sources
    .map((s) => {
      const hay = `${s.title} ${s.excerpt}`.toLowerCase()
      const score = needles.reduce((acc, n) => (hay.includes(n) ? acc + 1 : acc), 0)
      return { source: s, score }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (b.source.published_at ?? b.source.captured_at).localeCompare(a.source.published_at ?? a.source.captured_at))
    .slice(0, 6)

  const citations: CopilotCitation[] = []
  const timeline: LibraryQaResult['timeline'] = []
  let idx = 1
  let hasRumorRisk = false
  let hasUnknownTime = false
  for (const { source } of scored) {
    const topicId = topicBySourceId.get(source.id)
    const rumor = topicId ? rumorByTopic.get(topicId) : undefined
    if (rumor && ['unverified', 'debunked', 'disputed'].includes(rumor.effective_state)) hasRumorRisk = true
    if (source.time_basis === 'unknown') hasUnknownTime = true
    const citation: CopilotCitation = {
      id: `S${idx}`,
      kind: 'source',
      title: source.title,
      url: source.url,
      sourceLabel: source.source_label,
      excerpt: source.excerpt,
      ...(topicId ? { topicId } : {}),
      observedAt: source.captured_at,
      ...(source.time_basis !== 'unknown' && source.published_at ? { publishedAt: source.published_at } : {}),
      timeBasis:
        source.time_basis === 'published'
          ? 'source-published'
          : source.time_basis === 'source_updated'
            ? 'source-updated'
            : 'unknown',
      ...(rumor && rumor.effective_state !== 'none' ? { rumorState: rumor.effective_state } : {}),
    }
    citations.push(citation)
    timeline.push({
      at: source.published_at ?? source.captured_at,
      label: source.source_label || source.platform,
      detail: source.title,
      citationId: citation.id,
    })
    idx += 1
  }

  // Highlight citations appended after sources.
  const matchedHighlights = highlights
    .filter((h) => {
      const hay = `${h.quote_text} ${h.note} ${h.article_title}`.toLowerCase()
      return needles.some((n) => hay.includes(n))
    })
    .slice(0, 3)
  for (const h of matchedHighlights) {
    citations.push({
      id: `S${idx}`,
      kind: 'highlight',
      title: h.article_title,
      url: h.article_url,
      excerpt: h.quote_text,
      observedAt: h.created_at,
      timeBasis: 'unknown',
    })
    idx += 1
  }

  let answer: string
  if (citations.length === 0) {
    answer = `本地知识库暂无与“${question}”相关的证据。建议先同步信源或换个关键词。`
  } else {
    const lead = citations
      .slice(0, 3)
      .map((c) => `「${c.title}」[${c.id}]`)
      .join('、')
    answer = `基于本地 ${citations.length} 条证据，与“${question}”最相关的是 ${lead}。`
    if (hasRumorRisk) answer += ` 其中包含待证或已辟谣线索，请以官方或当事方公开信息为准。`
    if (hasUnknownTime) answer += ` 部分来源未提供可核验发布时间，仅能标注本机观测时间。`
  }

  const caveats: string[] = []
  if (hasRumorRisk) caveats.push(GROUNDING_NOTICE)
  if (hasUnknownTime) caveats.push('部分来源发布时间未知，未虚构出版日期。')
  if (citations.length === 0) caveats.push('本地证据不足，未补充任何外部或臆测事实。')

  return {
    query: question,
    answer,
    citations,
    timeline,
    caveats,
    hasRumorRisk,
    hasUnknownTime,
    generatedAt: new Date().toISOString(),
  }
}

async function persistCopilotMessage(
  repo: MobileRepository,
  message: Omit<MobileCopilotMessageRow, 'id'>,
): Promise<MobileCopilotMessageRow> {
  const row: MobileCopilotMessageRow = { ...message, id: newId('copilot-msg') }
  await repo.upsertCopilotMessage(row)
  return row
}

async function ensureSession(repo: MobileRepository, input: CopilotAskInput, nowIso: string): Promise<MobileCopilotSessionRow> {
  if (input.sessionId) {
    const existing = (await repo.listCopilotSessions()).find((s) => s.id === input.sessionId)
    if (existing) return existing
  }
  const row: MobileCopilotSessionRow = {
    id: newId('copilot-session'),
    title: input.query.slice(0, 80) || '本地证据问答',
    scope_kind: input.scopeKind ?? 'query',
    scope_entity_id: input.scopeEntityId ?? null,
    scope_url: input.scopeUrl ?? null,
    created_at: nowIso,
    updated_at: nowIso,
  }
  await repo.upsertCopilotSession(row)
  return row
}

export interface MobileChatCitation {
  id: string
  title: string
  url?: string
  excerpt: string
}

function collectChatCitations(citations: CopilotCitation[]): MobileChatCitation[] {
  return citations.map((c) => ({ id: c.id, title: c.title, ...(c.url ? { url: c.url } : {}), excerpt: c.excerpt }))
}

/** Zero-AI copilot ask (persists session + user/assistant messages). */
export async function askMobileCopilotLocal(
  repo: MobileRepository,
  input: CopilotAskInput,
  nowIso: string = new Date().toISOString(),
): Promise<CopilotLocalAskResult> {
  const [session, result] = await Promise.all([
    ensureSession(repo, input, nowIso),
    askMobileLocalLibrary(repo, input.query, input.selectionText ?? ''),
  ])
  const userRow = await persistCopilotMessage(repo, {
    session_id: session.id,
    role: 'user',
    mode: 'local_evidence',
    content: input.query,
    citations_json: '[]',
    provider_id: null,
    model: null,
    status: 'completed',
    token_budget: 0,
    tokens_used: 0,
    usage_estimated: 0,
    error_code: null,
    error_message: null,
    created_at: nowIso,
  })
  const assistantRow = await persistCopilotMessage(repo, {
    ...userRow,
    role: 'assistant',
    content: result.answer,
    citations_json: JSON.stringify(result.citations),
    tokens_used: estimateTokensFromText(result.answer),
    usage_estimated: 1,
  })
  await repo.upsertCopilotSession({ ...session, updated_at: nowIso })
  return {
    ok: true,
    session: sessionRowToContract(session),
    message: messageRowToContract(assistantRow),
    result,
  }
}

async function resolveActiveProvider(
  repo: MobileRepository,
  vault: MobileVaultClient,
): Promise<{ provider: MobileByokProviderConfig; secret: string | undefined; budget: number } | null> {
  const settings = await repo.getSettings()
  if (!settings.byokEnabled) return null
  const provider =
    settings.byokProviders.find((p) => p.id === settings.byokActiveProviderId) ?? settings.byokProviders[0]
  if (!provider) return null
  const secret =
    provider.kind === 'ollama'
      ? undefined
      : (await vault.getSecret(byokApiKeyVaultKey(provider.id)).catch(() => null)) ?? undefined
  if (provider.kind !== 'ollama' && !secret) return null
  return { provider, secret, budget: settings.byokCopilotTokenBudget }
}

export interface MobileByokProviderResult {
  ok: boolean
  errorCode?: string
  errorMessage?: string
  content?: string
  tokensUsed?: number
  usageEstimated?: boolean
  providerId?: string
  model?: string
}

function byokUnavailable(): MobileByokProviderResult {
  return {
    ok: false,
    errorCode: 'byok_not_configured',
    errorMessage: '未配置可选的自备模型；主流程与本地证据能力不受影响，继续免费可用。',
  }
}

/** Optional BYOK grounded copilot Q&A (manual trigger only; anchors strictly to local evidence). */
export async function askMobileCopilotByok(
  repo: MobileRepository,
  input: CopilotAskInput,
  options: { vault?: MobileVaultClient; signal?: AbortSignal; now?: Date } = {},
): Promise<CopilotAskResult> {
  const nowIso = (options.now ?? new Date()).toISOString()
  const vault = options.vault ?? createMobileVault()
  const active = await resolveActiveProvider(repo, vault)
  if (!active) return { ok: false, errorCode: 'byok_not_configured', errorMessage: byokUnavailable().errorMessage }
  const { budget } = active
  const [session, local] = await Promise.all([
    ensureSession(repo, input, nowIso),
    askMobileLocalLibrary(repo, input.query, input.selectionText ?? ''),
  ])
  const built = buildGroundedPrompt(local, input.query, input.selectionText ?? '', budget)

  const userRow = await persistCopilotMessage(repo, {
    session_id: session.id,
    role: 'user',
    mode: 'byok_grounded',
    content: input.query,
    citations_json: '[]',
    provider_id: active.provider.id,
    model: active.provider.model,
    status: 'completed',
    token_budget: budget,
    tokens_used: 0,
    usage_estimated: 0,
    error_code: null,
    error_message: null,
    created_at: nowIso,
  })

  const runningRow = await persistCopilotMessage(repo, {
    ...userRow,
    role: 'assistant',
    content: '',
    status: 'running',
  })

  // Only dispatch after the pending reply has been durably recorded.
  const call = await callStructuredProvider(
    { kind: active.provider.kind, baseUrl: active.provider.baseUrl, model: runningRow.model ?? active.provider.model },
    built.prompt,
    active.secret,
    {
      maxOutputTokens: built.maxOutputTokens,
      signal: options.signal,
      fetchImpl: createMobileByokFetch({
        allowLanSelfHosted: active.provider.kind === 'ollama' && active.provider.allowLanSelfHosted === true,
      }),
    },
  )

  if (!call.ok) {
    const failedRow: MobileCopilotMessageRow = {
      ...runningRow,
      status: call.aborted ? 'aborted' : 'failed',
      error_code: call.errorCode ?? 'provider_request',
      error_message: redactSecretText(call.error, active.secret).slice(0, 400),
    }
    await repo.upsertCopilotMessage(failedRow)
    return { ok: false, session: sessionRowToContract(session), errorCode: call.errorCode, errorMessage: failedRow.error_message ?? undefined }
  }

  const validated = validateGroundedCitations(call.text, local)
  const finalRow: MobileCopilotMessageRow = {
    ...runningRow,
    content: validated.content,
    citations_json: JSON.stringify(validated.citations),
    status: 'completed',
    tokens_used: call.usage.totalTokens,
    usage_estimated: call.usage.estimated ? 1 : 0,
  }
  await repo.upsertCopilotMessage(finalRow)
  await repo.upsertCopilotSession({ ...session, updated_at: nowIso })
  return {
    ok: true,
    session: sessionRowToContract(session),
    assistantMessage: messageRowToContract(finalRow),
    localResult: local,
  }
}

async function runByokPrompt(
  repo: MobileRepository,
  prompt: string,
  budget: number,
  options: { vault?: MobileVaultClient; signal?: AbortSignal } = {},
): Promise<MobileByokProviderResult> {
  const vault = options.vault ?? createMobileVault()
  const active = await resolveActiveProvider(repo, vault)
  if (!active) return byokUnavailable()
  const call = await callStructuredProvider(
    { kind: active.provider.kind, baseUrl: active.provider.baseUrl, model: active.provider.model },
    prompt,
    active.secret,
    {
      maxOutputTokens: Math.max(256, Math.floor(budget * 0.4)),
      signal: options.signal,
      fetchImpl: createMobileByokFetch({
        allowLanSelfHosted: active.provider.kind === 'ollama' && active.provider.allowLanSelfHosted === true,
      }),
    },
  )
  if (!call.ok) {
    return { ok: false, errorCode: call.errorCode, errorMessage: redactSecretText(call.error, active.secret), providerId: active.provider.id, model: active.provider.model }
  }
  return {
    ok: true,
    content: call.text,
    tokensUsed: call.usage.totalTokens,
    usageEstimated: call.usage.estimated,
    providerId: active.provider.id,
    model: active.provider.model,
  }
}

/** Manual-only BYOK connectivity probe (tiny prompt, never automatic). */
export async function testMobileByokProvider(
  repo: MobileRepository,
  options: { vault?: MobileVaultClient; signal?: AbortSignal } = {},
): Promise<MobileByokProviderResult> {
  const vault = options.vault ?? createMobileVault()
  const active = await resolveActiveProvider(repo, vault)
  if (!active) return byokUnavailable()
  const call = await callStructuredProvider(
    { kind: active.provider.kind, baseUrl: active.provider.baseUrl, model: active.provider.model },
    'Reply with the single word: pong',
    active.secret,
    {
      maxOutputTokens: 16,
      signal: options.signal,
      fetchImpl: createMobileByokFetch({
        allowLanSelfHosted: active.provider.kind === 'ollama' && active.provider.allowLanSelfHosted === true,
      }),
    },
  )
  if (!call.ok) {
    return {
      ok: false,
      errorCode: call.errorCode,
      errorMessage: redactSecretText(call.error, active.secret),
      providerId: active.provider.id,
      model: active.provider.model,
    }
  }
  return { ok: true, content: call.text, tokensUsed: call.usage.totalTokens, providerId: active.provider.id, model: active.provider.model }
}

/** Optional BYOK reader AI summary (manual, coexists with free key-less translation). */
export async function runMobileReaderAiSummary(
  repo: MobileRepository,
  article: { title: string; paragraphs: string[] },
  options: { vault?: MobileVaultClient; signal?: AbortSignal } = {},
): Promise<MobileByokProviderResult> {
  const prompt = [
    '你是 GlassNews 精读摘要助手。仅依据给出的文章正文生成要点摘要，不得编造正文之外的事实、数字或日期。',
    '输出三到五条中文要点。',
    `\n# 标题\n${article.title}`,
    `\n# 正文\n${article.paragraphs.join('\n').slice(0, 12000)}`,
  ].join('\n')
  return runByokPrompt(repo, prompt, 3000, options)
}

/** Optional BYOK reader AI translation (manual switch; free key-less translation remains default). */
export async function runMobileReaderAiTranslate(
  repo: MobileRepository,
  text: string,
  targetLang: string,
  options: { vault?: MobileVaultClient; signal?: AbortSignal } = {},
): Promise<MobileByokProviderResult> {
  const prompt = `将下面的文本精确翻译为 ${targetLang}，保持段落结构，不要增删事实：\n\n${text.slice(0, 12000)}`
  return runByokPrompt(repo, prompt, 3000, options)
}

/** Optional BYOK comment synthesis over real public comments (`[C1]..[Cn]`, forced disclaimer). */
export async function runMobileCommentSynthesisByok(
  repo: MobileRepository,
  comments: Array<{ id: string; text: string }>,
  options: { vault?: MobileVaultClient; signal?: AbortSignal } = {},
): Promise<MobileByokProviderResult & { disclaimer: string }> {
  const settings = await repo.getSettings()
  const budget = settings.byokCommentTokenBudget
  const allowed = new Map(comments.map((c) => [c.id, c]))
  const prompt = [
    '你是 GlassNews 评论观点提炼助手。仅依据下列真实公开评论进行归纳，必须使用 [C1]、[C2] 形式引用评论编号，不得编造编号或事实。',
    `必须附带声明：${COMMENT_SYNTHESIS_DISCLAIMER}`,
    '',
    '真实公开评论：',
    ...comments.slice(0, 40).map((c) => `[${c.id}] ${c.text.slice(0, 200)}`),
  ].join('\n')
  const result = await runByokPrompt(repo, prompt, budget, options)
  if (!result.ok || !result.content) return { ...result, disclaimer: COMMENT_SYNTHESIS_DISCLAIMER }
  const content = result.content
    .replace(/\[(C\d+)\]/g, (m, id: string) => (allowed.has(id) ? m : '[未收录引用]'))
    .trim()
  const withDisclaimer = /非模拟推演/.test(content) ? content : `${content}\n\n${COMMENT_SYNTHESIS_DISCLAIMER}`
  return { ...result, content: withDisclaimer, disclaimer: COMMENT_SYNTHESIS_DISCLAIMER }
}

export interface MobileTopicDebateCard {
  consensus: string[]
  coreDivergences: string[]
  branches72h: Array<{ title: string; probabilityRange: string; triggerSignal: string; outcomeSummary: string }>
  citedSourceIds: string[]
}

/** Optional BYOK topic lightweight multi-perspective card (single round; whitelisted source IDs). */
export async function runMobileTopicDebateCardByok(
  repo: MobileRepository,
  topicId: string,
  options: { vault?: MobileVaultClient; signal?: AbortSignal } = {},
): Promise<{ ok: boolean; errorCode?: string; errorMessage?: string; card?: MobileTopicDebateCard }> {
  const topics = await repo.listTopics()
  const topic = topics.find((t) => t.id === topicId)
  if (!topic) return { ok: false, errorCode: 'topic_not_found', errorMessage: '议题不存在' }
  const [links, sources] = await Promise.all([repo.listTopicSources(topicId), repo.listSources()])
  const sourceById = new Map(sources.map((s) => [s.id, s]))
  const topicSources = links.map((l) => sourceById.get(l.source_id)).filter((s): s is NonNullable<typeof s> => Boolean(s))
  const allowedIds = new Set(topicSources.map((s) => s.id))
  const prompt = [
    '你是 GlassNews 轻量多视角研判助手。只依据下列信源，输出单个 JSON 对象，字段且仅为 consensus(字符串数组)、coreDivergences(字符串数组)、branches72h(数组，元素含 title/probabilityRange/triggerSignal/outcomeSummary)、citedSourceIds(字符串数组，必须为下方列出的原始 sourceId)。',
    `\n# 议题\n${topic.headline}\n${topic.neutral_summary}`,
    '\n# 信源',
    ...topicSources.map((s) => `[${s.id}] ${s.title} — ${s.excerpt.slice(0, 200)} ${s.url}`),
  ].join('\n')
  const result = await runByokPrompt(repo, prompt, 4000, options)
  if (!result.ok || !result.content) return { ok: false, errorCode: result.errorCode, errorMessage: result.errorMessage }
  try {
    const jsonStart = result.content.indexOf('{')
    const jsonEnd = result.content.lastIndexOf('}')
    const parsed = JSON.parse(result.content.slice(jsonStart, jsonEnd + 1)) as MobileTopicDebateCard
    const cited = Array.isArray(parsed.citedSourceIds) ? parsed.citedSourceIds.filter((id) => allowedIds.has(id)) : []
    return {
      ok: true,
      card: {
        consensus: Array.isArray(parsed.consensus) ? parsed.consensus.filter((x) => typeof x === 'string') : [],
        coreDivergences: Array.isArray(parsed.coreDivergences) ? parsed.coreDivergences.filter((x) => typeof x === 'string') : [],
        branches72h: Array.isArray(parsed.branches72h) ? parsed.branches72h.slice(0, 4) : [],
        citedSourceIds: cited,
      },
    }
  } catch {
    return { ok: false, errorCode: 'invalid_json', errorMessage: '研判卡返回格式无效' }
  }
}

export { collectChatCitations }
