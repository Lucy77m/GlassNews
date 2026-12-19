import { readModuleSource } from './module-source'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildDebatePrompt,
  buildDebateProviderPayload,
  extractProviderText,
  normalizeOllamaBaseUrl,
  readProviderErrorDetail,
  redactSecretText,
} from '../electron/backend/provider'
import { createBrowserPlatformAdapter } from '../src/platform'
import type { BackendDebateInput } from '../src/contracts/backend'
import type { TopicCluster } from '../src/contracts/glassnews'

const cluster = {
  id: 'topic-test',
  headline: '测试议题',
  neutralSummary: '测试摘要',
  tags: [],
  heatIndex: 10,
  temperatureGapScore: 0,
  temperatureGapLabel: '等待更多中英文信号',
  sparkline24h: [10],
  cnStances: [],
  enStances: [],
  sources: [{ id: 'src-1', platform: 'rss', region: 'en', title: '来源', excerpt: '内容', url: 'https://example.test/source', publishedAt: '2026-12-13T00:00:00.000Z', capturedAt: '2026-12-13T00:00:00.000Z', engagementScore: 0, sentiment: 'neutral' }],
  hasDebate: false,
  hasSwarm: false,
  updatedAt: '2026-12-13T00:00:00.000Z',
} as TopicCluster

const input = (kind: BackendDebateInput['kind']): BackendDebateInput => ({ clusterId: cluster.id, providerId: 'provider', baseUrl: 'https://example.test/v1', model: 'model', kind, maxRounds: 2 })

describe('Debate provider contracts', () => {
  it('builds OpenAI-compatible request shape', () => {
    const request = buildDebateProviderPayload(input('openai-compatible'), cluster, 'secret')
    expect(request.endpoint).toBe('https://example.test/v1/chat/completions')
    expect(request.headers.Authorization).toBe('Bearer secret')
    expect(request.body).toMatchObject({ model: 'model', response_format: { type: 'json_object' } })
  })

  it('builds Anthropic request shape and version header', () => {
    const request = buildDebateProviderPayload(input('anthropic'), cluster, 'secret')
    expect(request.endpoint).toBe('https://example.test/v1/messages')
    expect(request.headers['anthropic-version']).toBe('2023-06-01')
    expect(request.body).toMatchObject({ model: 'model', max_tokens: 5000 })
  })

  it('builds Ollama request shape without cloud credentials and strips trailing /v1', () => {
    const request = buildDebateProviderPayload(input('ollama'), cluster)
    // Ollama 原生接口挂在根路径：/v1 必须被归一化去掉，否则 404。
    expect(request.endpoint).toBe('https://example.test/api/chat')
    expect(request.headers.Authorization).toBeUndefined()
    expect(request.headers['x-api-key']).toBeUndefined()
    expect(request.body).toMatchObject({ stream: false, format: 'json' })
  })

  it('normalizes Ollama base url variants', () => {
    expect(normalizeOllamaBaseUrl('http://127.0.0.1:11434/v1')).toBe('http://127.0.0.1:11434')
    expect(normalizeOllamaBaseUrl('http://127.0.0.1:11434/v1/')).toBe('http://127.0.0.1:11434')
    expect(normalizeOllamaBaseUrl('http://127.0.0.1:11434/')).toBe('http://127.0.0.1:11434')
    expect(normalizeOllamaBaseUrl('http://127.0.0.1:11434')).toBe('http://127.0.0.1:11434')
    expect(
      buildDebateProviderPayload({ ...input('ollama'), baseUrl: 'http://127.0.0.1:11434/v1' }, cluster)
        .endpoint,
    ).toBe('http://127.0.0.1:11434/api/chat')
  })

  it('isolates auth headers strictly by provider kind', () => {
    const anthropic = buildDebateProviderPayload(input('anthropic'), cluster, 'secret')
    expect(anthropic.headers['x-api-key']).toBe('secret')
    expect(anthropic.headers['anthropic-version']).toBe('2023-06-01')
    // Anthropic 官方只认 x-api-key，多带 Bearer 会被部分网关判为鉴权冲突。
    expect(anthropic.headers.Authorization).toBeUndefined()

    const openai = buildDebateProviderPayload(input('openai-compatible'), cluster, 'secret')
    expect(openai.headers.Authorization).toBe('Bearer secret')
    expect(openai.headers['x-api-key']).toBeUndefined()
    expect(openai.headers['anthropic-version']).toBeUndefined()

    const ollama = buildDebateProviderPayload(input('ollama'), cluster, 'secret')
    expect(ollama.headers.Authorization).toBeUndefined()
    expect(ollama.headers['x-api-key']).toBeUndefined()
    expect(ollama.headers['anthropic-version']).toBeUndefined()
  })

  it('spells out the JSON schema, observer roles and citation rules in the prompt', () => {
    const prompt = buildDebatePrompt(cluster, 3)
    for (const role of ['insider', 'public', 'skeptic', 'historian', 'viral_analyst']) {
      expect(prompt).toContain(role)
    }
    for (const key of ['title', 'probabilityRange', 'triggerSignal', 'outcomeSummary']) {
      expect(prompt).toContain(key)
    }
    expect(prompt).toContain('messages')
    expect(prompt).toContain('consensus')
    expect(prompt).toContain('coreDivergences')
    expect(prompt).toContain('branches72h')
    expect(prompt).toContain('citedSourceIds')
    expect(prompt).toContain('不要加方括号')
    expect(prompt).toContain('1..3')
    expect(prompt).toContain('[src-1]')
  })

  it('redacts secrets from provider error details', async () => {
    expect(redactSecretText('bad key sk-live-abcd1234efgh', 'sk-live-abcd1234efgh')).not.toContain(
      'sk-live-abcd1234efgh',
    )
    expect(redactSecretText('Authorization: Bearer abc.def.ghi')).toContain('Bearer ••••')

    const response = new Response(
      JSON.stringify({ error: { message: 'invalid api key sk-live-abcd1234efgh', type: 'auth' } }),
      { status: 401, headers: { 'content-type': 'application/json' } },
    )
    const detail = await readProviderErrorDetail(response, 'sk-live-abcd1234efgh')
    expect(detail).toContain('invalid api key')
    expect(detail).not.toContain('sk-live-abcd1234efgh')
  })

  it('extracts provider response text for all providers', () => {
    expect(extractProviderText('openai-compatible', { choices: [{ message: { content: 'openai' } }] })).toBe('openai')
    expect(extractProviderText('anthropic', { content: [{ text: 'anthropic' }] })).toBe('anthropic')
    expect(extractProviderText('ollama', { message: { content: 'ollama' } })).toBe('ollama')
  })

  it('reports browser syncFeeds as an explicit failure, not a green 0-import success', async () => {
    const results = await createBrowserPlatformAdapter().backend.syncFeeds(['https://example.test/a', 'https://example.test/b'])
    expect(results).toHaveLength(2)
    expect(results.every((item) => item.ok === false && item.error)).toBe(true)
    expect(results.every((item) => item.imported === 0)).toBe(true)
  })

  it('keeps Anthropic version headers legal and system roles out of messages across runtimes', () => {
    const root = resolve(__dirname, '..')
    const browser = readFileSync(resolve(root, 'src/platform/browser-adapter.ts'), 'utf8')
    const settings = readFileSync(resolve(root, 'electron/settings-service.ts'), 'utf8')
    const translation = readModuleSource('electron/translation-service.ts')

    expect(browser).toContain("'anthropic-version': '2023-06-01'")
    expect(browser).toContain(".filter((m) => m.role !== 'system')")
    expect(settings).toContain("'anthropic-version': '2023-06-01'")
    expect(translation).toContain("const ANTHROPIC_VERSION = '2023-06-01'")
    // No illegal version-header assignment anywhere (comments may still mention the date).
    for (const source of [browser, settings, translation]) {
      expect(source).not.toMatch(/(anthropic-version'?\s*:|ANTHROPIC_VERSION\s*=)\s*'2026-10-21'/)
    }
  })
})
