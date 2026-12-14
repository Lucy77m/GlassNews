/**
 * Stage R4 · 可选 AI 研判台 Provider 实网验收脚本
 *
 * 运行（隔离临时 SQLite，不触碰用户数据、不读写 .env）：
 *   pnpm verify:ai
 *
 * 覆盖三层：
 *   1. 本机 Ollama 实网探测（127.0.0.1:11434 / OLLAMA_BASE_URL），有可用对话模型才实测；
 *   2. 云端 Provider 实网调用（按需通过临时环境变量触发，未提供密钥一律诚实 SKIPPED）；
 *   3. 本地 Loopback 端到端链路（同时仿真 OpenAI-compatible / Anthropic / Ollama），
 *      无需任何付费 Key 即可验证 100% 真实 HTTP + SQLite 落盘与重载恢复。
 *
 * 临时环境变量（PowerShell 7，仅本次会话有效）：
 *   $env:GLASSNEWS_VERIFY_OPENAI_KEY    = 'sk-...'
 *   $env:GLASSNEWS_VERIFY_DEEPSEEK_KEY  = 'sk-...'
 *   $env:GLASSNEWS_VERIFY_ANTHROPIC_KEY = 'sk-ant-...'
 *   $env:GLASSNEWS_VERIFY_OPENAI_BASE_URL / _MODEL
 *   $env:GLASSNEWS_VERIFY_DEEPSEEK_BASE_URL / _MODEL
 *   $env:GLASSNEWS_VERIFY_ANTHROPIC_BASE_URL / _MODEL
 *   $env:GLASSNEWS_VERIFY_PROXY_URL     = 'http://127.0.0.1:7890'
 *
 * 安全红线：脚本内不打印、不落盘任何真实密钥；仅输出长度与脱敏尾部。
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const tempRoot = mkdtempSync(join(tmpdir(), 'glassnews-verify-ai-'))
const LOOPBACK_KEY = 'loopback-placeholder-key-not-a-real-secret'

vi.mock('electron', () => ({
  app: { getPath: () => tempRoot },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(`enc:${value}`, 'utf8'),
    decryptString: (buffer: Buffer) => buffer.toString('utf8').replace(/^enc:/, ''),
  },
}))

const backend = await import('../electron/backend-service')
const settings = await import('../electron/settings-service')
const translation = await import('../electron/translation-service')

type Status = 'PASS' | 'FAIL' | 'SKIPPED'
type Row = { target: string; step: string; status: Status; detail: string }

const rows: Row[] = []

function record(target: string, step: string, status: Status, detail: string): void {
  rows.push({ target, step, status, detail })
  const tag = status === 'PASS' ? 'PASS   ' : status === 'FAIL' ? 'FAIL   ' : 'SKIPPED'
  // 只输出结论与脱敏细节，绝不打印密钥。
  console.log(`${tag} · ${target} · ${step}${detail ? ` — ${detail}` : ''}`)
}

function maskKey(raw: string): string {
  const trimmed = raw.trim()
  return `已提供（长度 ${trimmed.length}，尾部 …${trimmed.slice(-4)}）`
}

// ---------------------------------------------------------------------------
// Loopback 协议仿真服务
// ---------------------------------------------------------------------------

type LoopbackState = { sourceId: string; baseUrl: string; hits: string[] }

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolveBody) => {
    let data = ''
    req.on('data', (chunk) => {
      data += String(chunk)
    })
    req.on('end', () => resolveBody(data))
  })
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

function debateJson(sourceId: string, rounds: number): string {
  const messages = Array.from({ length: rounds }, (_, index) => ({
    observerRole: index === 0 ? 'insider' : index === 1 ? 'skeptic' : 'historian',
    observerName: `回环视角 ${index + 1}`,
    stanceTag: index === 1 ? '质疑' : '建设性',
    content: `第 ${index + 1} 轮：该议题的公开信号值得继续跟踪。`,
    citedSourceIds: [sourceId],
    round: index + 1,
  }))
  return JSON.stringify({
    messages,
    consensus: ['公开信源支持该议题仍在持续发酵'],
    coreDivergences: ['不同平台对同一信号的权重判断存在差异'],
    branches72h: [
      {
        title: '继续升温',
        probabilityRange: '40%-55%',
        triggerSignal: '主流平台在 24 小时内出现新的独立信源',
        outcomeSummary: '议题热度在未来 72 小时内继续上升',
      },
      {
        title: '快速回落',
        probabilityRange: '20%-30%',
        triggerSignal: '连续 12 小时无新增独立信源',
        outcomeSummary: '议题热度回落至基线',
      },
    ],
  })
}

const TRANSLATION_MARKER = 'professional bilingual news translator'

async function startLoopback(): Promise<{ server: Server; state: LoopbackState }> {
  const state: LoopbackState = { sourceId: 'pending', baseUrl: '', hits: [] }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    // 允许带 `/ollama` 前缀，便于验证 `baseUrl` 末尾 `/v1` 归一化后仍能命中原生接口。
    const pathname = url.pathname.replace(/^\/ollama(?=\/)/, '')
    const body = req.method === 'POST' ? await readBody(req) : ''
    state.hits.push(`${req.method} ${pathname}`)

    // OpenAI 兼容
    if (req.method === 'GET' && pathname === '/v1/models') {
      return sendJson(res, 200, {
        object: 'list',
        data: [{ id: 'loopback-chat' }, { id: 'loopback-chat-mini' }, { id: 'text-embedding-3-small' }],
      })
    }
    if (req.method === 'POST' && pathname === '/v1/chat/completions') {
      if (body.includes(TRANSLATION_MARKER)) {
        return sendJson(res, 200, {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  items: [{ unitId: 'unit-1', translation: '回环翻译：公开信源显示议题仍在发酵。' }],
                }),
              },
            },
          ],
        })
      }
      return sendJson(res, 200, {
        choices: [{ message: { content: `以下是结果：\n${debateJson(state.sourceId, 3)}` } }],
      })
    }

    // Anthropic 原生
    if (req.method === 'GET' && pathname === '/anthropic/v1/models') {
      return sendJson(res, 200, { data: [{ id: 'claude-loopback' }], has_more: false })
    }
    if (req.method === 'POST' && pathname === '/anthropic/v1/messages') {
      if (body.includes(TRANSLATION_MARKER)) {
        return sendJson(res, 200, {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                items: [{ unitId: 'unit-1', translation: '回环翻译（Anthropic）：议题仍在发酵。' }],
              }),
            },
          ],
        })
      }
      return sendJson(res, 200, { content: [{ type: 'text', text: debateJson(state.sourceId, 2) }] })
    }

    // Ollama 原生
    if (req.method === 'GET' && pathname === '/api/tags') {
      return sendJson(res, 200, { models: [{ name: 'qwen-loopback:7b' }] })
    }
    if (req.method === 'POST' && pathname === '/api/chat') {
      if (body.includes(TRANSLATION_MARKER) || body.includes('Translate the following news text')) {
        return sendJson(res, 200, {
          message: {
            content: JSON.stringify({
              items: [{ unitId: 'unit-1', translation: '回环翻译（Ollama）：议题仍在发酵。' }],
            }),
          },
        })
      }
      return sendJson(res, 200, { message: { content: debateJson(state.sourceId, 2) } })
    }

    return sendJson(res, 404, { error: { message: `loopback 未实现的路由：${req.method} ${url.pathname}` } })
  })

  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', () => ready()))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  state.baseUrl = `http://127.0.0.1:${port}`
  return { server, state }
}

// ---------------------------------------------------------------------------
// 校验步骤
// ---------------------------------------------------------------------------

const translationUnits = [
  {
    unitId: 'unit-1',
    text: 'Public feeds show the topic is still developing across platforms.',
    fieldKind: 'excerpt' as const,
  },
]

async function probeCloud(
  target: string,
  providerId: string,
  kind: 'openai-compatible' | 'anthropic',
  baseUrl: string,
  model: string,
  secret: string,
): Promise<{ models: string[] } | null> {
  const saveRes = settings.saveCredential(providerId, secret)
  if (!saveRes.ok) {
    record(target, 'probeProviderModels', 'FAIL', `无法写入临时密钥库：${saveRes.error}`)
    return null
  }
  const probe = await settings.probeProviderModels({ providerId, kind, baseUrl })
  if (!probe.ok) {
    record(target, 'probeProviderModels', 'FAIL', probe.error ?? '未知错误')
    return null
  }
  record(
    target,
    'probeProviderModels',
    'PASS',
    `${probe.latencyMs}ms · ${probe.models.length} 个对话模型（${probe.models.slice(0, 3).join(', ')}…）`,
  )
  return { models: probe.models }
}

async function runDebateCheck(
  target: string,
  clusterId: string,
  providerId: string,
  kind: 'openai-compatible' | 'anthropic' | 'ollama',
  baseUrl: string,
  model: string,
): Promise<string | null> {
  const result = await backend.runBackendDebate({
    clusterId,
    providerId,
    baseUrl,
    model,
    kind,
    maxRounds: 3,
  })
  if (!result.ok || !result.output) {
    record(target, 'runBackendDebate', 'FAIL', `${result.errorCode ?? 'unknown'} · ${result.error ?? ''}`)
    return null
  }
  const citations = result.output.messages.flatMap((message) => message.citedSourceIds)
  const rounds = new Set(result.output.messages.map((message) => message.round))
  record(
    target,
    'runBackendDebate',
    'PASS',
    `${result.durationMs ?? 0}ms · ${result.output.messages.length} 条发言 · ${rounds.size} 轮 · ${citations.length} 处引用`,
  )
  return result.runId ?? null
}

async function runTranslationCheck(
  target: string,
  provider: {
    id: string
    name: string
    kind: 'openai-compatible' | 'anthropic' | 'ollama'
    baseUrl: string
    model: string
  },
): Promise<void> {
  const batch = await translation.executeTranslationBatch({
    engine: 'byok-llm',
    targetLang: 'zh-CN',
    style: 'editorial',
    glossary: [],
    deeplTier: 'free',
    provider,
    units: translationUnits,
  })
  if (!batch.ok) {
    record(target, 'executeTranslationBatch', 'FAIL', `${batch.errorCode} · ${batch.message}`)
    return
  }
  record(
    target,
    'executeTranslationBatch',
    'PASS',
    `${batch.engineLabel} · ${batch.items.length} 条译文 · ${batch.items[0]?.translatedText.slice(0, 18) ?? ''}…`,
  )
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

describe('Stage R4 · AI Provider 实网验收矩阵', () => {
  it('runs loopback E2E, local Ollama detection and opt-in cloud providers', async () => {
    backend.closeBackend()
    const { server, state } = await startLoopback()

    try {
      if (process.env.GLASSNEWS_VERIFY_PROXY_URL) {
        record(
          'proxy',
          'GLASSNEWS_VERIFY_PROXY_URL',
          'SKIPPED',
          'Node 版校验运行时无法继承 Electron glassnews-net 会话代理；代理链路请在桌面实窗内验收（设置 → 网络与代理）',
        )
      }

      // ---- 1. 准备一个真实落库专题（手工素材，不依赖外网） ----
      const captured = await backend.captureBackendSource({
        rawInput: 'https://example.test/loopback-source\nLoopback 仿真：公开信源显示该议题仍在持续发酵。',
      })
      const cluster = backend.listBackendClusters()[0]
      if (!captured.ok || !cluster) {
        record('loopback', 'seed-topic', 'FAIL', '无法创建本地仿真专题')
        return
      }
      state.sourceId = cluster.sources[0]?.id ?? 'missing'
      record('loopback', 'seed-topic', 'PASS', `专题 ${cluster.id} · 信源 ${state.sourceId}`)

      // ---- 2. Loopback 端到端：三种协议 + SQLite 落盘/重载 ----
      const openaiBase = `${state.baseUrl}/v1`
      settings.saveCredential('verify-loopback-openai', LOOPBACK_KEY)
      const openaiProbe = await settings.probeProviderModels({
        providerId: 'verify-loopback-openai',
        kind: 'openai-compatible',
        baseUrl: openaiBase,
      })
      if (openaiProbe.ok) {
        const filtersEmbedding = !openaiProbe.models.includes('text-embedding-3-small')
        record(
          'loopback/openai-compatible',
          'probeProviderModels',
          filtersEmbedding ? 'PASS' : 'FAIL',
          `${openaiProbe.models.length} 个模型 · { data: [...] } 已正确解析${filtersEmbedding ? ' · 已剔除 embedding 模型' : ''}`,
        )
      } else {
        record('loopback/openai-compatible', 'probeProviderModels', 'FAIL', openaiProbe.error ?? '未知错误')
      }
      const openaiRunId = await runDebateCheck(
        'loopback/openai-compatible',
        cluster.id,
        'verify-loopback-openai',
        'openai-compatible',
        openaiBase,
        'loopback-chat',
      )
      await runTranslationCheck('loopback/openai-compatible', {
        id: 'verify-loopback-openai',
        name: 'Loopback OpenAI',
        kind: 'openai-compatible',
        baseUrl: openaiBase,
        model: 'loopback-chat',
      })

      const anthropicBase = `${state.baseUrl}/anthropic/v1`
      settings.saveCredential('verify-loopback-anthropic', LOOPBACK_KEY)
      const anthropicProbe = await settings.probeProviderModels({
        providerId: 'verify-loopback-anthropic',
        kind: 'anthropic',
        baseUrl: anthropicBase,
      })
      record(
        'loopback/anthropic',
        'probeProviderModels',
        anthropicProbe.ok ? 'PASS' : 'FAIL',
        anthropicProbe.ok ? `${anthropicProbe.models.join(', ')}` : (anthropicProbe.error ?? '未知错误'),
      )
      await runDebateCheck(
        'loopback/anthropic',
        cluster.id,
        'verify-loopback-anthropic',
        'anthropic',
        anthropicBase,
        'claude-loopback',
      )
      await runTranslationCheck('loopback/anthropic', {
        id: 'verify-loopback-anthropic',
        name: 'Loopback Anthropic',
        kind: 'anthropic',
        baseUrl: anthropicBase,
        model: 'claude-loopback',
      })

      const ollamaBase = `${state.baseUrl}/ollama/v1`
      const ollamaProbe = await settings.probeLocalOllama(ollamaBase)
      record(
        'loopback/ollama',
        'probeLocalOllama',
        ollamaProbe.ok && ollamaProbe.models.length > 0 ? 'PASS' : 'FAIL',
        ollamaProbe.ok ? ollamaProbe.models.join(', ') : (ollamaProbe.error ?? '未知错误'),
      )
      await runDebateCheck(
        'loopback/ollama',
        cluster.id,
        'verify-loopback-ollama',
        'ollama',
        ollamaBase,
        'qwen-loopback:7b',
      )
      await runTranslationCheck('loopback/ollama', {
        id: 'verify-loopback-ollama',
        name: 'Loopback Ollama',
        kind: 'ollama',
        baseUrl: ollamaBase,
        model: 'qwen-loopback:7b',
      })

      // SQLite 落盘 → 重载恢复
      if (openaiRunId) {
        const beforeReload = backend.getBackendDebateRun(openaiRunId)
        backend.closeBackend()
        const afterReload = backend.getBackendDebateRun(openaiRunId)
        const ok =
          beforeReload?.status === 'completed' &&
          afterReload?.status === 'completed' &&
          (afterReload.output?.messages.length ?? 0) > 0
        record(
          'loopback/sqlite',
          'debate_runs 落盘与重载',
          ok ? 'PASS' : 'FAIL',
          ok ? `run ${openaiRunId} 重载后仍含 ${afterReload?.output?.messages.length ?? 0} 条发言` : '重载后记录缺失',
        )
      }

      // ---- 3. 本机 Ollama 实网探测 ----
      const ollamaUrl = process.env.OLLAMA_BASE_URL?.trim() || 'http://127.0.0.1:11434'
      const localProbe = await settings.probeLocalOllama(ollamaUrl)
      if (!localProbe.ok) {
        record('local-ollama', 'probeLocalOllama', 'SKIPPED', `本机未运行 Ollama（${localProbe.error ?? '连接失败'}）`)
      } else if (localProbe.models.length === 0) {
        record('local-ollama', 'probeLocalOllama', 'SKIPPED', '已连接但未拉取任何模型（先执行 ollama pull <model>）')
      } else {
        record('local-ollama', 'probeLocalOllama', 'PASS', `${localProbe.latencyMs}ms · ${localProbe.models.slice(0, 4).join(', ')}`)
        const model = process.env.OLLAMA_MODEL?.trim() || localProbe.models[0]
        const localCluster = backend.listBackendClusters()[0]
        if (localCluster) {
          await runDebateCheck('local-ollama', localCluster.id, 'local-ollama', 'ollama', ollamaUrl, model)
          await runTranslationCheck('local-ollama', {
            id: 'local-ollama',
            name: '本机 Ollama',
            kind: 'ollama',
            baseUrl: ollamaUrl,
            model,
          })
        }
      }

      // ---- 4. 云端 Provider（按需触发，缺密钥一律诚实 SKIPPED） ----
      const cloudTargets = [
        {
          target: 'cloud/openai',
          providerId: 'verify-openai',
          kind: 'openai-compatible' as const,
          keyEnv: 'GLASSNEWS_VERIFY_OPENAI_KEY',
          baseUrl: process.env.GLASSNEWS_VERIFY_OPENAI_BASE_URL || 'https://api.openai.com/v1',
          model: process.env.GLASSNEWS_VERIFY_OPENAI_MODEL || 'gpt-4o-mini',
          rerun: '$env:GLASSNEWS_VERIFY_OPENAI_KEY=\'sk-...\'; pnpm verify:ai',
        },
        {
          target: 'cloud/deepseek',
          providerId: 'verify-deepseek',
          kind: 'openai-compatible' as const,
          keyEnv: 'GLASSNEWS_VERIFY_DEEPSEEK_KEY',
          baseUrl: process.env.GLASSNEWS_VERIFY_DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1',
          model: process.env.GLASSNEWS_VERIFY_DEEPSEEK_MODEL || 'deepseek-chat',
          rerun: '$env:GLASSNEWS_VERIFY_DEEPSEEK_KEY=\'sk-...\'; pnpm verify:ai',
        },
        {
          target: 'cloud/anthropic',
          providerId: 'verify-anthropic',
          kind: 'anthropic' as const,
          keyEnv: 'GLASSNEWS_VERIFY_ANTHROPIC_KEY',
          baseUrl: process.env.GLASSNEWS_VERIFY_ANTHROPIC_BASE_URL || 'https://api.anthropic.com/v1',
          model: process.env.GLASSNEWS_VERIFY_ANTHROPIC_MODEL || 'claude-3-5-sonnet-latest',
          rerun: '$env:GLASSNEWS_VERIFY_ANTHROPIC_KEY=\'sk-ant-...\'; pnpm verify:ai',
        },
      ]

      const liveCluster = backend.listBackendClusters()[0]
      for (const item of cloudTargets) {
        const secret = process.env[item.keyEnv]?.trim()
        if (!secret) {
          record(item.target, 'all-steps', 'SKIPPED', `SKIPPED (missing env key) · 复跑：${item.rerun}`)
          continue
        }
        console.log(`       ↳ ${item.target} 使用密钥 ${maskKey(secret)}`)
        const probed = await probeCloud(item.target, item.providerId, item.kind, item.baseUrl, item.model, secret)
        if (!probed) continue
        const model = probed.models.includes(item.model) ? item.model : (probed.models[0] ?? item.model)
        if (!liveCluster) {
          record(item.target, 'runBackendDebate', 'SKIPPED', '缺少可研判议题')
          continue
        }
        await runDebateCheck(item.target, liveCluster.id, item.providerId, item.kind, item.baseUrl, model)
        await runTranslationCheck(item.target, {
          id: item.providerId,
          name: item.target,
          kind: item.kind,
          baseUrl: item.baseUrl,
          model,
        })
      }
    } finally {
      await new Promise<void>((done) => server.close(() => done()))
    }

    // ---- 5. 汇总与门禁 ----
    const failed = rows.filter((row) => row.status === 'FAIL')
    const passed = rows.filter((row) => row.status === 'PASS')
    const skipped = rows.filter((row) => row.status === 'SKIPPED')

    const reportPath = resolve(process.cwd(), 'artifacts', 'r4-ai-provider-verify.md')
    const lines = [
      '# Stage R4 · AI Provider 实网验收记录',
      '',
      `> 生成时间：${new Date().toISOString()}`,
      `> 结果：PASS ${passed.length} / FAIL ${failed.length} / SKIPPED ${skipped.length}`,
      '',
      '| 目标 | 步骤 | 结果 | 详情 |',
      '| --- | --- | --- | --- |',
      ...rows.map((row) => `| ${row.target} | ${row.step} | ${row.status} | ${row.detail.replace(/\|/g, '\\|')} |`),
      '',
      '> 本记录不含任何真实 API Key；云端未提供临时环境变量时一律标记 SKIPPED，绝不伪造实网通过。',
      '',
    ]
    mkdirSync(dirname(reportPath), { recursive: true })
    writeFileSync(reportPath, lines.join('\n'), 'utf8')
    console.log(`\n验收记录已写入 ${reportPath}`)

    expect(failed.map((row) => `${row.target} · ${row.step} · ${row.detail}`)).toEqual([])
    expect(passed.length).toBeGreaterThanOrEqual(5)
  }, 180_000)
})

afterAll(() => {
  backend.closeBackend()
  rmSync(tempRoot, { recursive: true, force: true })
})
