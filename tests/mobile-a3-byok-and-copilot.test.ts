import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  COMMENT_SYNTHESIS_DISCLAIMER,
  buildDebatePrompt,
  buildGroundedPrompt,
  buildStructuredProviderPayload,
  callStructuredProvider,
  estimateTokensFromText,
  extractProviderUsage,
  normalizeOllamaBaseUrl,
  redactSecretText,
  validateGroundedCitations,
} from '@/core'
import type { TopicCluster } from '@/contracts/glassnews'
import { InMemoryMobileRepository, type MobileSourceRow, type MobileTopicRow } from '@/mobile/storage'
import {
  askMobileCopilotByok,
  askMobileCopilotLocal,
  askMobileLocalLibrary,
  runMobileCommentSynthesisByok,
  runMobileReaderAiSummary,
  runMobileTopicDebateCardByok,
} from '@/mobile/engine/ai-assistant-service'
import {
  byokApiKeyVaultKey,
  createMobileVault,
  resetMemoryVaultForTests,
} from '@/mobile/native/vault-bridge'

const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`

function makeSource(overrides: Partial<MobileSourceRow> & { id: string; title: string; excerpt: string }): MobileSourceRow {
  return {
    id: overrides.id,
    url: overrides.url ?? mkUrl('example.com', `/${overrides.id}`),
    normalized_url: overrides.normalized_url ?? overrides.url ?? mkUrl('example.com', `/${overrides.id}`),
    platform: overrides.platform ?? 'cls',
    region: 'cn',
    detected_lang: 'zh-CN',
    title: overrides.title,
    excerpt: overrides.excerpt,
    author_handle: '',
    published_at: overrides.published_at ?? null,
    source_updated_at: null,
    captured_at: '2026-06-20T00:00:00.000Z',
    time_basis: overrides.time_basis ?? 'unknown',
    category: 'tech',
    source_rank: 1,
    heat_raw: '100',
    network_tier: 'cn-direct',
    engagement_score: 50,
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    source_label: 'CLS',
    content_hash: overrides.id,
    raw_payload: '',
  }
}

function makeTopic(id: string, headline: string): MobileTopicRow {
  return {
    id,
    headline,
    neutral_summary: '芯片行业摘要',
    category: 'tech',
    tags_json: '[]',
    heat_index: 80,
    temperature_gap_score: 0,
    temperature_gap_label: '',
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    updated_at: '2026-06-20T00:00:00.000Z',
  }
}

async function seedChipLibrary(repo: InMemoryMobileRepository): Promise<void> {
  await repo.upsertSources([makeSource({ id: 'src-1', title: 'AI 芯片出货量创新高', excerpt: 'AI 芯片出货量创下新纪录。' })])
  await repo.replaceTopicsAndLinks([makeTopic('topic-1', 'AI 芯片行情')], [{ topic_id: 'topic-1', source_id: 'src-1' }])
}

async function enableByok(repo: InMemoryMobileRepository): Promise<ReturnType<typeof createMobileVault>> {
  resetMemoryVaultForTests()
  const vault = createMobileVault({ isNative: false })
  await repo.saveSettings({
    byokEnabled: true,
    byokProviders: [{ id: 'p1', kind: 'openai-compatible', label: 'My Provider', baseUrl: mkUrl('api.example.com', '/v1'), model: 'gpt-x' }],
    byokActiveProviderId: 'p1',
    byokCopilotTokenBudget: 6000,
    byokCommentTokenBudget: 4000,
  })
  await vault.setSecret(byokApiKeyVaultKey('p1'), 'sk-test-secret-value-123456')
  return vault
}

const jsonResponse = (value: unknown) =>
  new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Mobile Stage A3 W6 — Opt-in BYOK provider layer & Zero-AI local copilot', () => {
  it('builds correct provider payloads / headers and redacts secrets without leaking keys', () => {
    const openai = buildStructuredProviderPayload({ kind: 'openai-compatible', baseUrl: mkUrl('api.example.com', '/v1'), model: 'gpt-x' }, 'hello', 'sk-secret')
    expect(openai.endpoint).toBe(mkUrl('api.example.com', '/v1/chat/completions'))
    expect(openai.headers.Authorization).toBe('Bearer sk-secret')
    expect((openai.body as Record<string, unknown>).response_format).toEqual({ type: 'json_object' })

    const anthropic = buildStructuredProviderPayload({ kind: 'anthropic', baseUrl: mkUrl('api.anthropic.com', ''), model: 'claude' }, 'hello', 'sk-a')
    expect(anthropic.endpoint).toBe(mkUrl('api.anthropic.com', '/messages'))
    expect(anthropic.headers['x-api-key']).toBe('sk-a')
    expect(anthropic.headers.Authorization).toBeUndefined()

    expect(normalizeOllamaBaseUrl(mkUrl('ollama.example.com', '/v1'))).toBe(mkUrl('ollama.example.com', ''))
    const ollama = buildStructuredProviderPayload({ kind: 'ollama', baseUrl: mkUrl('ollama.example.com', ''), model: 'llama' }, 'hello')
    expect(ollama.endpoint).toBe(mkUrl('ollama.example.com', '/api/chat'))
    expect(ollama.headers.Authorization).toBeUndefined()

    const redacted = redactSecretText('request failed for sk-test-secret-value-123456 with Bearer abc.def.ghi', 'sk-test-secret-value-123456')
    expect(redacted).not.toContain('sk-test-secret-value-123456')
    expect(redacted).toContain('••••')

    expect(estimateTokensFromText('你好世界')).toBe(4)
    expect(estimateTokensFromText('abcd')).toBe(1)
    expect(extractProviderUsage('openai-compatible', { usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })?.totalTokens).toBe(15)
    expect(extractProviderUsage('ollama', { prompt_eval_count: 7, eval_count: 3 })?.totalTokens).toBe(10)
  })

  it('truncates the grounded prompt to the token budget and strips non-whitelisted citations with a risk notice', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    await seedChipLibrary(repo)
    const local = await askMobileLocalLibrary(repo, 'AI 芯片', '')
    expect(local.citations.length).toBeGreaterThanOrEqual(1)

    const built = buildGroundedPrompt(local, 'AI 芯片', '', 1500)
    expect(built.maxOutputTokens).toBeGreaterThanOrEqual(256)
    expect(built.estimatedInputTokens).toBeGreaterThan(0)

    const validated = validateGroundedCitations('依据 [S1] 与编造引用 [S9]。', local)
    expect(validated.strippedCount).toBeGreaterThanOrEqual(1)
    expect(validated.content).toContain('[未收录引用]')
    expect(validated.citations.map((c) => c.id)).toEqual(['S1'])
  })

  it('handles structured provider success, HTTP error and abort via injected fetch', async () => {
    const okCall = await callStructuredProvider(
      { kind: 'openai-compatible', baseUrl: mkUrl('api.example.com', '/v1'), model: 'gpt-x' },
      'prompt',
      'sk-secret',
      { fetchImpl: async () => jsonResponse({ choices: [{ message: { content: 'answer' } }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } }) },
    )
    expect(okCall.ok).toBe(true)
    if (okCall.ok) expect(okCall.text).toBe('answer')

    const errCall = await callStructuredProvider(
      { kind: 'openai-compatible', baseUrl: mkUrl('api.example.com', '/v1'), model: 'gpt-x' },
      'prompt',
      undefined,
      { fetchImpl: async () => new Response('boom sk-abcdef123456', { status: 500 }) },
    )
    expect(errCall.ok).toBe(false)
    if (!errCall.ok) expect(errCall.error).not.toContain('sk-abcdef123456')

    const controller = new AbortController()
    controller.abort()
    const abortCall = await callStructuredProvider(
      { kind: 'openai-compatible', baseUrl: mkUrl('api.example.com', '/v1'), model: 'gpt-x' },
      'prompt',
      undefined,
      { signal: controller.signal, fetchImpl: async () => jsonResponse({}) },
    )
    expect(abortCall.ok).toBe(false)
    if (!abortCall.ok) expect(abortCall.aborted).toBe(true)

    const cluster: TopicCluster = {
      id: 't',
      headline: 'AI 芯片',
      neutralSummary: '摘要',
      category: 'tech',
      sources: [{ id: 'src-1', title: 'T', excerpt: 'E', url: mkUrl('example.com', '/1') }],
    } as unknown as TopicCluster
    expect(buildDebatePrompt(cluster, 2)).toContain('[src-1]')
  })

  it('Zero-AI local copilot answers from local evidence with citations and persists its session', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    await seedChipLibrary(repo)

    const result = await askMobileLocalLibrary(repo, 'AI 芯片', '')
    expect(result.citations.length).toBeGreaterThanOrEqual(1)
    expect(result.answer).toContain('AI 芯片')
    // Unknown time basis must be reported honestly, never fabricated
    expect(result.hasUnknownTime).toBe(true)

    const persisted = await askMobileCopilotLocal(repo, { query: 'AI 芯片' })
    expect(persisted.ok).toBe(true)
    const messages = await repo.listCopilotMessages(persisted.session.id)
    expect(messages.length).toBeGreaterThanOrEqual(2)
    expect(messages.some((m) => m.role === 'assistant' && m.status === 'completed')).toBe(true)

    // BYOK not configured -> honest non-blocking refusal
    const refuse = await askMobileCopilotByok(repo, { query: 'AI 芯片' })
    expect(refuse.ok).toBe(false)
    expect(refuse.errorCode).toBe('byok_not_configured')
  })

  it('runs opt-in BYOK copilot / summary / comment synthesis / debate card strictly over mocked (never real) providers', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    await seedChipLibrary(repo)
    const vault = await enableByok(repo)

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ choices: [{ message: { content: '依据 [S1] 的结论。' } }], usage: { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18 } })))
    const copilot = await askMobileCopilotByok(repo, { query: 'AI 芯片' }, { vault })
    expect(copilot.ok).toBe(true)
    expect(copilot.assistantMessage?.content).toContain('[S1]')
    expect(copilot.assistantMessage?.citations.length).toBeGreaterThanOrEqual(1)

    const summary = await runMobileReaderAiSummary(repo, { title: 'AI 芯片', paragraphs: ['第一段', '第二段'] }, { vault })
    expect(summary.ok).toBe(true)

    // Comment synthesis forced disclaimer + citation whitelist
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ choices: [{ message: { content: '观点汇总 [C1] 与 [C9]。' } }] })))
    const synth = await runMobileCommentSynthesisByok(repo, [{ id: 'C1', text: '真实评论一' }], { vault })
    expect(synth.ok).toBe(true)
    expect(synth.content).toContain(COMMENT_SYNTHESIS_DISCLAIMER)
    expect(synth.content).toContain('[未收录引用]')

    // Topic debate card whitelists cited source ids
    const topic = await repo.listTopics()
    const topicSources = await repo.listTopicSources(topic[0]!.id)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ choices: [{ message: { content: JSON.stringify({ consensus: ['共识'], coreDivergences: ['分歧'], branches72h: [{ title: '分支', probabilityRange: '40%-55%', triggerSignal: '信号', outcomeSummary: '走向' }], citedSourceIds: [topicSources[0]!.source_id, 'bogus-id'] }) } }] })))
    const card = await runMobileTopicDebateCardByok(repo, topic[0]!.id, { vault })
    expect(card.ok).toBe(true)
    expect(card.card?.citedSourceIds).toEqual([topicSources[0]!.source_id])

    // Pre-aborted signal -> recorded abort, never a real network call
    const controller = new AbortController()
    controller.abort()
    const aborted = await askMobileCopilotByok(repo, { query: 'AI 芯片' }, { vault, signal: controller.signal })
    expect(aborted.ok).toBe(false)
  })
})
