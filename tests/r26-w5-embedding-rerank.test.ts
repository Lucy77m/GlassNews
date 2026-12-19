import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stub = vi.hoisted(() => ({ root: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => stub.root, getVersion: () => '0.1.1' },
  nativeTheme: { shouldUseDarkColors: false },
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (value: string) => Buffer.from(value, 'utf8'),
    decryptString: (data: Buffer) => data.toString('utf8'),
  },
}))

import { closeDatabase, getDatabase } from '../electron/backend/database'
import { reconcileEmbeddingReranks, saveSource } from '../electron/backend/topic-store'
import {
  EMBEDDING_DEFAULT_MAX_CALLS_PER_SYNC,
  EmbeddingRerankQuota,
  extractRuntimeEmbeddingRerankSettings,
  rerankGrayZonePair,
} from '../electron/backend/embedding-rerank-runtime'
import { computeEmbeddingRerank } from '../electron/backend/embedding-reranker'
import { syncBackendFeed } from '../electron/backend/sync-engine'
import { reclusterRecentTopicsWithEmbedding } from '../electron/backend/recluster'
import { EMBEDDING_RERANK_API_KEY, isProtectedVaultKey } from '../electron/settings-service'
import { redactSensitiveText } from '../electron/mcp/redaction'
import type { SourceItem } from '../src/contracts/glassnews'

const NOW = new Date()
const NOW_ISO = NOW.toISOString()
const EN_TITLE = 'Gas Pipe for Oracle-OpenAI New Mexico Data Center Wins Approval'
const ZH_TITLE = '美国星际之门迎关键突破！OpenAI 1650亿美元数据中心获天然气管道批准'
const OLLAMA_SETTINGS = {
  enabled: true as const,
  provider: 'ollama' as const,
  baseUrl: 'http://127.0.0.1:11434',
  model: 'nomic-embed-text',
  timeoutMs: 8000,
}

function fakeEmbeddingResponse(): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ embeddings: [[1, 0], [1, 0]] }),
  } as unknown as Response
}

function seedSource(input: { id: string; title: string; url: string; platform?: SourceItem['platform']; region?: SourceItem['region'] }) {
  const source: SourceItem = {
    id: input.id,
    platform: input.platform ?? 'rss',
    region: input.region ?? 'cn',
    title: input.title,
    excerpt: input.title,
    url: input.url,
    publishedAt: NOW_ISO,
    capturedAt: NOW_ISO,
    engagementScore: 0,
    sentiment: 'neutral',
  }
  return saveSource(source, {}, undefined, true, 0.24)
}

function seedGrayPair() {
  const candidate = seedSource({ id: 'cand-zh', title: ZH_TITLE, url: 'https://example.org/zh-datacenter' })
  const source = seedSource({ id: 'src-en', title: EN_TITLE, url: 'https://example.org/en-datacenter', region: 'en' })
  expect(candidate.topicId).not.toBe(source.topicId)
  return { candidate, source }
}

function linkedTopic(sourceId: string): string | undefined {
  const row = getDatabase().prepare('SELECT topic_id FROM topic_sources WHERE source_id = ?').get(sourceId) as { topic_id?: string } | undefined
  return row?.topic_id
}

beforeEach(() => {
  stub.root = mkdtempSync(join(tmpdir(), 'gn-r26-w5-embed-'))
})

afterEach(() => {
  closeDatabase()
  rmSync(stub.root, { recursive: true, force: true })
})

describe('R26 W5 · opt-in embedding rerank runtime wiring', () => {
  it('stays disabled by default: no fetch, no move, and sanitized settings default closed', async () => {
    const { source, candidate } = seedGrayPair()
    expect(extractRuntimeEmbeddingRerankSettings({ byok: {} })).toBeNull()
    expect(extractRuntimeEmbeddingRerankSettings({ byok: { embeddingRerank: { enabled: false } } })?.enabled).toBe(false)
    const fetchImpl = vi.fn(async () => fakeEmbeddingResponse())
    const summary = await reconcileEmbeddingReranks([source.sourceId], {
      settings: { ...OLLAMA_SETTINGS, enabled: false },
      fetchImpl: fetchImpl as never,
      now: () => NOW.getTime(),
    })
    expect(summary).toEqual({ enabled: false, checked: 0, applied: 0, moved: 0, fallbacks: 0, calls: 0 })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(linkedTopic(source.sourceId)).toBe(source.topicId)
    expect(getDatabase().prepare('SELECT COUNT(*) AS n FROM text_embeddings_cache').get()).toEqual({ n: 0 })
    expect(linkedTopic(candidate.sourceId)).toBe(candidate.topicId)
  })

  it('reranks only gray-zone pairs when explicitly enabled, caches vectors, and moves the source topic', async () => {
    const { source, candidate } = seedGrayPair()
    const before = getDatabase().prepare('SELECT id FROM topics WHERE id = ?').get(source.topicId)
    expect(before).toBeTruthy()
    const fetchImpl = vi.fn(async () => fakeEmbeddingResponse())
    const summary = await reconcileEmbeddingReranks([source.sourceId], {
      settings: OLLAMA_SETTINGS,
      fetchImpl: fetchImpl as never,
      db: getDatabase(),
      now: () => NOW.getTime(),
    })
    expect(summary).toMatchObject({ enabled: true, checked: 1, applied: 1, moved: 1, calls: 1, fallbacks: 0 })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const request = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect(String((fetchImpl.mock.calls[0] as unknown as [string])[0])).toContain('/api/embed')
    expect(JSON.parse(String(request.body))).toMatchObject({ model: 'nomic-embed-text' })
    expect(linkedTopic(source.sourceId)).toBe(candidate.topicId)
    expect(getDatabase().prepare('SELECT id FROM topics WHERE id = ?').get(source.topicId)).toBeUndefined()
    const cache = getDatabase().prepare('SELECT COUNT(*) AS n FROM text_embeddings_cache').get() as { n: number }
    expect(cache.n).toBe(2)
  })

  it('falls back silently to lexical assignments on timeout', async () => {
    const { source } = seedGrayPair()
    const timeoutFetch = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('This operation was aborted')))
    }))
    const summary = await reconcileEmbeddingReranks([source.sourceId], {
      settings: OLLAMA_SETTINGS,
      fetchImpl: timeoutFetch as never,
      db: getDatabase(),
      now: () => NOW.getTime(),
      timeoutMs: 500,
    })
    expect(summary).toMatchObject({ enabled: true, checked: 1, applied: 0, moved: 0, calls: 1, fallbacks: 1 })
    expect(timeoutFetch).toHaveBeenCalledTimes(1)
    expect(linkedTopic(source.sourceId)).toBe(source.topicId)
  })

  it('enforces the per-sync quota cap before issuing additional embedding calls', async () => {
    const { source } = seedGrayPair()
    const exhausted = new EmbeddingRerankQuota(0)
    const fetchImpl = vi.fn(async () => fakeEmbeddingResponse())
    const summary = await reconcileEmbeddingReranks([source.sourceId], {
      settings: OLLAMA_SETTINGS,
      fetchImpl: fetchImpl as never,
      db: getDatabase(),
      now: () => NOW.getTime(),
      quota: exhausted,
    })
    expect(summary).toMatchObject({ enabled: true, checked: 0, calls: 0, moved: 0 })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(exhausted.calls).toBe(0)
    expect(EMBEDDING_DEFAULT_MAX_CALLS_PER_SYNC).toBe(8)
    const quota = new EmbeddingRerankQuota(1)
    expect(quota.tryConsume()).toBe(true)
    expect(quota.tryConsume()).toBe(false)
    expect(quota.calls).toBe(1)
  })

  it('sends OpenAI credentials only in the Authorization header and keeps the vault key protected/redacted', async () => {
    const urls: string[] = []
    const auth: Array<string | undefined> = []
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      urls.push(url)
      auth.push(new Headers(init?.headers).get('Authorization') ?? undefined)
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: [{ embedding: [1, 0] }, { embedding: [0, 1] }] }),
      } as unknown as Response
    })
    const result = await rerankGrayZonePair('left title', 'right title', 0.2, {
      settings: { enabled: true, provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'text-embedding-3-small', timeoutMs: 8000 },
      apiKey: 'sk-test-secret',
      fetchImpl: fetchImpl as never,
    })
    expect(result.applied).toBe(true)
    expect(urls[0]).toBe('https://api.openai.com/v1/embeddings')
    expect(auth[0]).toBe('Bearer sk-test-secret')
    expect(auth[0]).not.toContain(JSON.stringify(OLLAMA_SETTINGS))
    // Outside the gray band never calls the provider.
    const outside = await rerankGrayZonePair('left', 'right', 0.5, {
      settings: { enabled: true, provider: 'openai', baseUrl: 'https://api.openai.com/v1' },
      apiKey: 'sk-test-secret',
      fetchImpl: fetchImpl as never,
    })
    expect(outside).toEqual({ applied: false, reason: 'not_boundary' })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(isProtectedVaultKey(EMBEDDING_RERANK_API_KEY)).toBe(true)
    expect(redactSensitiveText(EMBEDDING_RERANK_API_KEY)).toBe('embedding-rerank-api-key:••••')
    // Missing OpenAI key falls back without network.
    const noKey = await computeEmbeddingRerank('left', 'right', 0.2, {
      settings: { enabled: true, provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'text-embedding-3-small' },
      fetchImpl: fetchImpl as never,
    })
    expect(noKey).toEqual({ applied: false, reason: 'no_provider' })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('recluster path also applies the enabled gray-zone reranker after deterministic sync regrouping', async () => {
    const candidate = seedSource({ id: 'cand-zh', title: ZH_TITLE, url: 'https://example.org/zh-recluster' })
    const source = seedSource({ id: 'src-en', title: EN_TITLE, url: 'https://example.org/en-recluster', region: 'en' })
    const embedFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { input?: string[] }
      const inputs = body.input ?? []
      const hit = inputs.length === 2 && inputs.some((t) => t.includes('Gas Pipe')) && inputs.some((t) => t.includes('星际之门'))
      return {
        ok: true,
        status: 200,
        json: async () => ({ embeddings: hit ? [[1, 0], [1, 0]] : [[1, 0], [0, 1]] }),
      } as unknown as Response
    })
    const result = await reclusterRecentTopicsWithEmbedding({
      embeddingRerank: {
        settings: OLLAMA_SETTINGS,
        fetchImpl: embedFetch as never,
        db: getDatabase(),
        now: () => NOW.getTime(),
      },
    })
    expect(result.ok).toBe(true)
    expect(embedFetch).toHaveBeenCalled()
    expect(linkedTopic(source.sourceId)).toBe(linkedTopic(candidate.sourceId))
  })

  it('sync-engine posts gray-zone sources through the enabled reranker after saving while default sync stays Zero-AI', async () => {
    const candidate = seedSource({ id: 'cand-zh', title: ZH_TITLE, url: 'https://example.org/zh-nvidia' })
    const rss = (title: string) => `<rss><channel><item><title>${title}</title><link>https://example.org/en-nvidia</link><pubDate>${NOW.toUTCString()}</pubDate><description>${title}</description></item></channel></rss>`
    const rssFetch = vi.fn(async () => new Response(rss(EN_TITLE), { headers: { 'Content-Type': 'application/rss+xml' } }))
    const embedFetch = vi.fn(async () => fakeEmbeddingResponse())
    const result = await syncBackendFeed('https://example.org/feed.xml', undefined, {
      fetchImpl: rssFetch as never,
      bypassCooldown: true,
      embeddingRerank: {
        settings: OLLAMA_SETTINGS,
        fetchImpl: embedFetch as never,
        db: getDatabase(),
        now: () => NOW.getTime(),
      },
    })
    expect(result).toMatchObject({ ok: true, imported: 1 })
    expect(embedFetch).toHaveBeenCalledTimes(1)
    const enSource = getDatabase().prepare('SELECT id FROM sources WHERE title = ?').get(EN_TITLE) as { id: string }
    expect(linkedTopic(enSource.id)).toBe(candidate.topicId)
    expect(getDatabase().prepare('SELECT COUNT(*) AS n FROM topics').get()).toEqual({ n: 1 })

    // Default (no settings) path: no embedding fetch call, only the RSS request.
    const rssDefault = vi.fn(async () => new Response(rss('Microsoft says quarterly cloud revenue rises'), { headers: { 'Content-Type': 'application/rss+xml' } }))
    await syncBackendFeed('https://example.org/feed-default.xml', undefined, {
      fetchImpl: rssDefault as never,
      bypassCooldown: true,
    })
    expect(rssDefault).toHaveBeenCalledTimes(1)
  })
})
