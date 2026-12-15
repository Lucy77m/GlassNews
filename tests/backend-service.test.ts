import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tempRoot = mkdtempSync(join(tmpdir(), 'glassnews-backend-'))

vi.mock('electron', () => ({
  app: { getPath: () => tempRoot },
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (value: string) => Buffer.from(`enc:${value}`, 'utf8'),
    decryptString: (buffer: Buffer) => buffer.toString('utf8').replace(/^enc:/, ''),
  },
}))

const backend = await import('../electron/backend-service')
const settings = await import('../electron/settings-service')
const { parseDebateOutput } = await import('../electron/backend/debate-parser')
const { debateSessionFromOutput } = await import('../src/lib/debate-session')
import type { BackendDebateInput } from '../src/contracts/backend'
import type { TopicCluster } from '../src/contracts/glassnews'

const parserCluster = {
  id: 'topic-parser',
  headline: '解析器议题',
  neutralSummary: '摘要',
  tags: [],
  heatIndex: 1,
  temperatureGapScore: 0,
  temperatureGapLabel: '等待更多信号',
  sparkline24h: [1],
  cnStances: [],
  enStances: [],
  sources: [
    {
      id: 'src-1',
      platform: 'rss',
      region: 'en',
      title: '来源',
      excerpt: '内容',
      url: 'https://example.test/source',
      publishedAt: '2026-12-13T00:00:00.000Z',
      capturedAt: '2026-12-13T00:00:00.000Z',
      engagementScore: 0,
      sentiment: 'neutral',
    },
  ],
  hasDebate: false,
  hasSwarm: false,
  updatedAt: '2026-12-13T00:00:00.000Z',
} as TopicCluster

const parserInput = (maxRounds: 2 | 3 = 3): BackendDebateInput => ({
  clusterId: parserCluster.id,
  providerId: 'provider',
  baseUrl: 'https://example.test/v1',
  model: 'model',
  kind: 'openai-compatible',
  maxRounds,
})

describe('本地 RSS 后端', () => {
  beforeEach(() => {
    backend.closeBackend()
    rmSync(join(tempRoot, 'glassnews.db'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-wal'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-shm'), { force: true })
    rmSync(join(tempRoot, 'credentials.enc'), { force: true })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('同步 RSS 条目，去重并形成可回溯议题', async () => {
    const xml = `<?xml version="1.0"?><rss><channel><title>Fixture</title>
      <item><guid>one</guid><title>开源模型成本下降</title><description>推理成本提升，社区等待复现。</description><link>https://example.test/one</link><pubDate>Sat, 13 Dec 2026 01:00:00 GMT</pubDate></item>
      <item><guid>two</guid><title>开源模型成本下降</title><description>独立工程师补充并发测试。</description><link>https://example.test/two</link><pubDate>Sat, 13 Dec 2026 02:00:00 GMT</pubDate></item>
    </channel></rss>`
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response(xml, { status: 200 }))))

    const first = await backend.syncBackendFeed('https://example.test/feed.xml')
    const second = await backend.syncBackendFeed('https://example.test/feed.xml')
    expect(first.ok).toBe(true)
    expect(first.imported).toBe(2)
    expect(second.imported).toBe(0)
    const topics = backend.listBackendClusters()
    expect(topics.length).toBe(1)
    expect(topics[0]?.sources).toHaveLength(2)
    expect(topics[0]?.sources[0]?.url).toMatch(/^https:\/\/example\.test\//)
    expect(backend.listBackendSnapshots(topics[0]?.id)).toHaveLength(1)
  })

  it('解析 Atom 命名空间、content:encoded 和 alternate link', () => {
    const entries = backend.parseFeedXml(`<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/"><entry><id>tag:example.test,2026:one</id><title>Atom 条目</title><link rel="alternate" href="https://example.test/atom-one#fragment"/><published>2026-12-13T03:00:00Z</published><author><name>作者</name></author><content:encoded><![CDATA[<p>正文内容</p><script>alert(1)</script>]]></content:encoded></entry></feed>`)
    expect(entries).toEqual([{ id: 'tag:example.test,2026:one', title: 'Atom 条目', excerpt: '正文内容', url: 'https://example.test/atom-one#fragment', author: '作者', publishedAt: '2026-12-13T03:00:00Z' }])
  })

  it('拒绝私有地址并记录失败，不触发网络请求', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const result = await backend.syncBackendFeed('http://127.0.0.1/feed.xml')
    expect(result.ok).toBe(false)
    expect(result.error).toContain('私有网络')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('图片代理只返回白名单类型并限制体积', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/png' } })))
    const result = await backend.proxyBackendImage('https://example.test/image.png')
    expect(result.ok).toBe(true)
    expect(result.dataUrl).toMatch(/^data:image\/png;base64,/) 
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('text', { status: 200, headers: { 'content-type': 'text/html' } })))
    expect((await backend.proxyBackendImage('https://example.test/image')).ok).toBe(false)
  })

  it('新增来源后生成变化日志并可重启恢复', async () => {
    const firstXml = `<rss><channel><item><guid>one</guid><title>AI 模型成本下降</title><description>模型成本提升</description><link>https://example.test/one</link></item></channel></rss>`
    const secondXml = `<rss><channel><item><guid>one</guid><title>AI 模型成本下降</title><description>模型成本提升</description><link>https://example.test/one</link></item><item><guid>two</guid><title>AI 模型成本下降</title><description>社区争议风险上升</description><link>https://example.test/two</link></item></channel></rss>`
    let current = firstXml
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response(current, { status: 200 }))))
    await backend.syncBackendFeed('https://example.test/changes.xml')
    current = secondXml
    await backend.syncBackendFeed('https://example.test/changes.xml')
    const topic = backend.listBackendClusters()[0]
    expect(topic?.sources).toHaveLength(2)
    expect(backend.listBackendSnapshots(topic?.id)).toHaveLength(2)
    expect(backend.listBackendChanges(topic?.id).some((change) => change.kind === 'new_sources')).toBe(true)
    backend.closeBackend()
    expect(backend.listBackendClusters()[0]?.sources).toHaveLength(2)
  })

  it('提供议题详情和按议题刷新契约', async () => {
    const xml = `<rss><channel><item><guid>detail-one</guid><title>议题详情测试</title><description>公开信源内容</description><link>https://example.test/detail-one</link></item></channel></rss>`
    vi.stubGlobal('fetch', vi.fn(async () => new Response(xml, { status: 200 })))
    const synced = await backend.syncBackendFeed('https://example.test/detail.xml')
    expect(synced.ok).toBe(true)
    const topic = backend.listBackendClusters()[0]
    const detail = backend.getBackendTopicDetail(topic?.id ?? '')
    expect(detail?.cluster.id).toBe(topic?.id)
    expect(detail?.snapshots).toHaveLength(1)
    const refreshed = await backend.refreshBackendTopic(topic?.id ?? '', ['https://example.test/detail.xml'])
    expect(refreshed.ok).toBe(true)
    expect(refreshed.detail?.cluster.id).toBe(topic?.id)
  })

  it('Debate 未配置密钥时不发起外部请求', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const result = await backend.runBackendDebate({ clusterId: 'missing', providerId: 'provider', baseUrl: 'https://example.test/v1', model: 'model', kind: 'openai-compatible', maxRounds: 2 })
    expect(result.ok).toBe(false)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(result.errorCode).toBe('topic_missing')
  })

  it('保存 Debate 运行记录，校验结构化来源引用并支持读取', async () => {
    const xml = `<rss><channel><item><guid>debate-one</guid><title>模型发布进展</title><description>公开信源说明</description><link>https://example.test/debate-one</link></item></channel></rss>`
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(xml, { status: 200 })))
    await backend.syncBackendFeed('https://example.test/debate.xml')
    const cluster = backend.listBackendClusters()[0]
    const sourceId = cluster.sources[0]?.id ?? 'missing'
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: { content: JSON.stringify({ messages: [{ observerRole: 'skeptic', observerName: '风险审视', stanceTag: '待核实', content: '依据 source 引用的判断', citedSourceIds: [sourceId], round: 1 }], consensus: ['结论'], coreDivergences: [], branches72h: [] }) } }), { status: 200, headers: { 'content-type': 'application/json' } })))
    const result = await backend.runBackendDebate({ clusterId: cluster.id, providerId: 'provider', baseUrl: 'https://example.test/v1', model: 'model', kind: 'ollama', maxRounds: 2 })
    expect(result.ok).toBe(true)
    expect(result.runId).toBeTruthy()
    expect(backend.getBackendDebateRun(result.runId ?? '')?.status).toBe('completed')
    expect(backend.listBackendDebateRuns(cluster.id)).toHaveLength(1)
    backend.closeBackend()
    expect(backend.getBackendDebateRun(result.runId ?? '')?.output?.messages[0]?.citedSourceIds).toEqual([sourceId])
  })

  it('将无效模型 JSON 记录为失败且不破坏已有来源', async () => {
    const xml = `<rss><channel><item><guid>invalid-output</guid><title>结构化输出测试</title><description>公开信源说明</description><link>https://example.test/invalid-output</link></item></channel></rss>`
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response(xml, { status: 200 }))))
    await backend.syncBackendFeed('https://example.test/invalid-output.xml')
    const cluster = backend.listBackendClusters()[0]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"choices":[{"message":{"content":"不是 JSON"}}]}', { status: 200, headers: { 'content-type': 'application/json' } })))
    const result = await backend.runBackendDebate({ clusterId: cluster.id, providerId: 'provider', baseUrl: 'https://example.test/v1', model: 'model', kind: 'ollama', maxRounds: 2 })
    expect(result.ok).toBe(false)
    expect(result.errorCode).toBe('invalid_json')
    expect(backend.getBackendDebateRun(result.runId ?? '')?.status).toBe('failed')
    expect(backend.listBackendClusters()[0]?.sources).toHaveLength(1)
  })

  it('将越界信源引用记录为 invalid_citation', async () => {
    const xml = `<rss><channel><item><guid>invalid-citation</guid><title>引用校验测试</title><description>公开信源说明</description><link>https://example.test/invalid-citation</link></item></channel></rss>`
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(new Response(xml, { status: 200 }))))
    await backend.syncBackendFeed('https://example.test/invalid-citation.xml')
    const cluster = backend.listBackendClusters()[0]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: { content: JSON.stringify({ messages: [{ observerRole: 'skeptic', observerName: '风险审视', stanceTag: '待核实', content: '越界引用', citedSourceIds: ['source-outside-topic'], round: 1 }], consensus: [], coreDivergences: [], branches72h: [] }) } }), { status: 200, headers: { 'content-type': 'application/json' } })))
    const result = await backend.runBackendDebate({ clusterId: cluster.id, providerId: 'provider', baseUrl: 'https://example.test/v1', model: 'model', kind: 'ollama', maxRounds: 2 })
    expect(result.ok).toBe(false)
    expect(result.errorCode).toBe('invalid_citation')
  })

  it('保留网络失败状态并支持手动素材落盘', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    const failed = await backend.syncBackendFeed('https://example.test/offline.xml')
    expect(failed.ok).toBe(false)
    expect(failed.error).toContain('offline')
    expect(backend.listBackendFeeds()[0]?.lastError).toContain('offline')

    const captured = await backend.captureBackendSource({
      rawInput: 'https://example.test/manual\n本地导入的工程说明',
    })
    expect(captured.ok).toBe(true)
    expect(captured.source?.platform).toBe('manual')
    expect(captured.cluster?.sources[0]?.url).toBe('https://example.test/manual')
    expect(backend.getBackendTopicDetail(captured.topicId ?? '')?.cluster.sources[0]?.url).toBe('https://example.test/manual')
  })

  it('保存并恢复工作区 JSON 作为 SQLite 迁移桥', () => {
    const payload = { version: 1, updatedAt: '2026-12-13T00:00:00.000Z' }
    backend.writeBackendWorkspace(payload)
    expect(backend.readBackendWorkspace()).toEqual(payload)
  })
})

describe('研判输出解析与 OpenAI 兼容降级', () => {
  beforeEach(() => {
    backend.closeBackend()
    rmSync(join(tempRoot, 'glassnews.db'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-wal'), { force: true })
    rmSync(join(tempRoot, 'glassnews.db-shm'), { force: true })
    rmSync(join(tempRoot, 'credentials.enc'), { force: true })
    settings.clearAllCredentialsVault()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('从带前缀说明且无代码围栏的输出中提取 JSON，并剥离 citedSourceIds 方括号', () => {
    const raw = [
      '好的，以下是研判结果：',
      '{"messages":[{"observerRole":"insider","observerName":"内部视角","stanceTag":"建设","content":"依据信源的判断","citedSourceIds":["[src-1]"],"round":3}],',
      '"consensus":["共识一"],"coreDivergences":["分歧一"],"branches72h":[{"title":"分支","probabilityRange":"40%-55%","triggerSignal":"信号","outcomeSummary":"概述"}]}',
      '如需补充请告知。',
    ].join('\n')

    const output = parseDebateOutput(raw, parserCluster, parserInput(3))
    expect(output).not.toBeNull()
    expect(output?.messages[0]?.citedSourceIds).toEqual(['src-1'])
    expect(output?.messages[0]?.round).toBe(3)
    expect(output?.branches72h[0]?.probabilityRange).toBe('40%-55%')
  })

  it('仍严格拒绝越界引用与空引用数组（零编造红线）', () => {
    const outOfRange = JSON.stringify({
      messages: [{ observerRole: 'skeptic', observerName: '审视', stanceTag: '质疑', content: '越界', citedSourceIds: ['[src-999]'], round: 1 }],
      consensus: [],
      coreDivergences: [],
      branches72h: [],
    })
    expect(() => parseDebateOutput(outOfRange, parserCluster, parserInput(2))).toThrow('invalid_citation')

    const empty = JSON.stringify({
      messages: [{ observerRole: 'skeptic', observerName: '审视', stanceTag: '质疑', content: '无引用', citedSourceIds: [], round: 1 }],
      consensus: [],
      coreDivergences: [],
      branches72h: [],
    })
    expect(() => parseDebateOutput(empty, parserCluster, parserInput(2))).toThrow('invalid_citation')
  })

  it('OpenAI 兼容接口因 response_format 返回 400 时自动去掉该字段重试一次', async () => {
    const xml = `<rss><channel><item><guid>retry-one</guid><title>降级重试议题</title><description>公开信源说明</description><link>https://example.test/retry-one</link></item></channel></rss>`
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(xml, { status: 200 })))
    await backend.syncBackendFeed('https://example.test/retry.xml')
    const cluster = backend.listBackendClusters()[0]
    const sourceId = cluster.sources[0]?.id ?? 'missing'

    const saved = settings.saveCredential('provider-keyed', 'sk-test-secret-value')
    expect(saved.ok).toBe(true)

    const bodies: string[] = []
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      bodies.push(String(init?.body ?? ''))
      if (bodies.length === 1) {
        return new Response(JSON.stringify({ error: { message: 'response_format is unsupported' } }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  messages: [
                    { observerRole: 'insider', observerName: '内部', stanceTag: '建设', content: '有引用', citedSourceIds: [sourceId], round: 1 },
                  ],
                  consensus: ['共识'],
                  coreDivergences: [],
                  branches72h: [],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await backend.runBackendDebate({
      clusterId: cluster.id,
      providerId: 'provider-keyed',
      baseUrl: 'https://example.test/v1',
      model: 'model',
      kind: 'openai-compatible',
      maxRounds: 2,
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(bodies[0]).toContain('response_format')
    expect(bodies[1]).not.toContain('response_format')
    expect(result.ok).toBe(true)
    expect(result.status).toBe('completed')
  })

  it('非 2xx 时透出脱敏后的服务端错误摘要，绝不泄露密钥', async () => {
    const xml = `<rss><channel><item><guid>error-detail</guid><title>错误摘要议题</title><description>公开信源说明</description><link>https://example.test/error-detail</link></item></channel></rss>`
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(xml, { status: 200 })))
    await backend.syncBackendFeed('https://example.test/error-detail.xml')
    const cluster = backend.listBackendClusters()[0]

    const secret = 'sk-test-secret-value'
    expect(settings.saveCredential('provider-keyed', secret).ok).toBe(true)

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ error: { message: `quota exceeded for key ${secret}` } }),
          { status: 402, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )

    const result = await backend.runBackendDebate({
      clusterId: cluster.id,
      providerId: 'provider-keyed',
      baseUrl: 'https://example.test/v1',
      model: 'model',
      kind: 'openai-compatible',
      maxRounds: 2,
    })

    expect(result.ok).toBe(false)
    expect(result.errorCode).toBe('provider_request')
    expect(result.error).toContain('402')
    expect(result.error).toContain('quota exceeded')
    expect(result.error).not.toContain(secret)
  })

  it('会话归一化：显式 isDemo=false、保留 1..3 轮次、非法 createdAt 回退并映射 stanceSide', () => {
    const session = debateSessionFromOutput(
      {
        messages: [
          { observerRole: 'insider', observerName: '内部', stanceTag: '建设', content: 'A', citedSourceIds: ['src-1'], round: 3 },
          { observerRole: 'skeptic', observerName: '质疑', stanceTag: '质疑', content: 'B', citedSourceIds: ['src-1'], round: 2 },
          { observerRole: 'unknown', observerName: '未知', stanceTag: '待定', content: 'C', citedSourceIds: [], round: 1 },
        ],
        consensus: ['共识'],
        coreDivergences: [],
        branches72h: [],
      },
      {
        id: 'debate_test',
        clusterId: 'topic-1',
        modelUsed: 'model',
        createdAt: 'not-a-date',
      },
    )

    expect(session.isDemo).toBe(false)
    expect(Number.isFinite(Date.parse(session.createdAt))).toBe(true)
    expect(session.messages.map((m) => m.round)).toEqual([3, 2, 1])
    expect(session.messages[0]?.stanceSide).toBe('constructive')
    expect(session.messages[1]?.stanceSide).toBe('skeptic')
    // 非白名单角色回退为 skeptic，不允许伪造新视角。
    expect(session.messages[2]?.observerRole).toBe('skeptic')
    expect(session.messages[2]?.stanceSide).toBe('skeptic')
  })
})

afterAll(() => {
  backend.closeBackend()
  rmSync(tempRoot, { recursive: true, force: true })
})
