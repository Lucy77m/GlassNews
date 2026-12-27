import { readModuleSource } from './module-source'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: () => join(tmpdir(), 'glassnews-r23-w3-test'),
    isPackaged: false,
    setAsDefaultProtocolClient: () => true,
    removeAsDefaultProtocolClient: () => true,
  },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { migrateDatabase } from '../electron/backend/database'
import {
  appendDeepLinkToMarkdown,
  buildArticleDeepLink,
  buildDossierDeepLink,
  buildExportDeepLink,
  buildTopicDeepLink,
  isExportDeepLinkEnabled,
  isSafeDeepLinkId,
} from '../electron/deep-link-format'
import {
  DeepLinkRuntime,
  extractDeepLinkFromArgv,
  parseGlassNewsDeepLink,
  registerGlassNewsProtocolHandler,
  validatePublicArticleUrl,
  type ProtocolAppLike,
} from '../electron/deep-link-service'
import {
  MAX_LOCAL_DOC_BYTES,
  cleanLocalDocFileName,
  detectLocalDocFormat,
  getLocalDoc,
  importLocalDoc,
  listLocalDocs,
  removeLocalDoc,
} from '../electron/backend/local-doc-importer'
import { querySearchIndex } from '../electron/backend/search-index'
import { exportMarkdownToVault } from '../electron/vault-export-service'
import { DEFAULT_SIYUAN_BASE_URL, exportDossierToSiyuan } from '../electron/backend/siyuan-exporter'
import {
  buildBroadsheetHtml,
  renderStandaloneBroadsheetHtml,
} from '../electron/backend/broadsheet-html-exporter'
import { buildWebhookRequest } from '../electron/backend/webhook-formatters'
import { buildWeChatSafeHtml } from '../src/lib/creator-briefs'
import type { DossierEvidencePacket } from '../src/contracts/dossier'
import type { WebhookChannelMeta, WebhookDigest } from '../src/contracts/automation'
import { DEFAULT_SETTINGS } from '../src/settings/defaults'

const ROOT = resolve(__dirname, '..')
const NOW = new Date('2026-12-18T12:00:00.000Z')
const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gn-r23-w3-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    try {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    } catch {
      // ignore cleanup race
    }
  }
})

function createDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
  migrateDatabase(db)
  return db
}

function fakeApp(): ProtocolAppLike & { calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    setAsDefaultProtocolClient: (protocol: string, path?: string, args?: string[]) => {
      calls.push(`set:${protocol}:${path ?? ''}:${(args ?? []).join(',')}`)
      return true
    },
    removeAsDefaultProtocolClient: (protocol: string) => {
      calls.push(`remove:${protocol}`)
      return true
    },
  }
}

describe('R23 W3 · glassnews:// deep link parsing and SSRF whitelist', () => {
  it('parses every read-only route', () => {
    expect(parseGlassNewsDeepLink('glassnews://topic/t-1')).toEqual({ ok: true, route: { kind: 'topic', id: 't-1' } })
    expect(parseGlassNewsDeepLink('glassnews://dossier/dos-1')).toEqual({ ok: true, route: { kind: 'dossier', id: 'dos-1' } })
    expect(parseGlassNewsDeepLink('glassnews://entity/DeepSeek%20V4')).toEqual({ ok: true, route: { kind: 'entity', name: 'DeepSeek V4' } })
    expect(parseGlassNewsDeepLink('glassnews://rumors')).toEqual({ ok: true, route: { kind: 'rumors' } })
    expect(parseGlassNewsDeepLink('glassnews://radar')).toEqual({ ok: true, route: { kind: 'radar' } })
    expect(parseGlassNewsDeepLink('glassnews://search?q=%E6%8E%A8%E7%90%86')).toEqual({ ok: true, route: { kind: 'search', q: '推理' } })
    expect(parseGlassNewsDeepLink('glassnews://article?url=https%3A%2F%2Fexample.com%2Fa&title=T')).toEqual({
      ok: true,
      route: { kind: 'article', url: 'https://example.com/a', title: 'T' },
    })
    expect(parseGlassNewsDeepLink('glassnews://clip?url=https%3A%2F%2Fexample.com%2Fa')).toEqual({
      ok: true,
      route: { kind: 'clip', url: 'https://example.com/a' },
    })
  })

  it('rejects malformed routes, credentials and unsafe clip/article targets', () => {
    for (const url of [
      '',
      'https://example.com/a',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'glassnews://unknown/x',
      'glassnews://topic/bad$id',
      'glassnews://topic/a/b',
      'glassnews://topic/',
      'glassnews://dossier/../../etc',
      'glassnews://rumors/extra',
      'glassnews://radar/extra',
      'glassnews://search',
      'glassnews://search?q=',
      'glassnews://entity/',
      'glassnews://user:pass@topic/t-1',
      'glassnews://clip?url=http://127.0.0.1/secret',
      'glassnews://clip?url=http://169.254.169.254/latest',
      'glassnews://article?url=javascript:alert(1)',
      `glassnews://topic/${'a'.repeat(2100)}`,
    ]) {
      expect(parseGlassNewsDeepLink(url).ok, url).toBe(false)
    }
    expect(extractDeepLinkFromArgv(['app', '"glassnews://topic/t-1"'])).toBe('glassnews://topic/t-1')
    expect(extractDeepLinkFromArgv(['app', '--flag'])).toBeNull()
  })

  it('strictly whitelists public http/https article URLs', () => {
    for (const url of ['https://example.com/a', 'http://news.ycombinator.com/item?id=1', 'https://example.com:443/path']) {
      expect(validatePublicArticleUrl(url).ok, url).toBe(true)
    }
    for (const url of [
      '',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,hi',
      'http://localhost/',
      'http://foo.localhost/',
      'http://a.local/',
      'http://a.internal/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://127.0.0.1/',
      'http://10.0.0.1/',
      'http://172.16.0.1/',
      'http://192.168.1.20/',
      'http://169.254.169.254/latest/meta-data',
      'http://0.0.0.0/',
      'http://[::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://example.com:8080/',
      'https://example.com:80/',
      'http://example.com:443/',
      'http://user:pass@example.com/',
      'http://example.com\\@evil/',
      'http://example.com/a b',
      `https://example.com/${'a'.repeat(2050)}`,
    ]) {
      expect(validatePublicArticleUrl(url).ok, url).toBe(false)
    }
    // clip 解析只产出路由，不触发任何数据库写入或网络请求
    const service = readFileSync(resolve(ROOT, 'electron/deep-link-service.ts'), 'utf8')
    expect(service).not.toMatch(/\bfetch\s*\(/)
    expect(service).not.toMatch(/INSERT\s+INTO/i)
    expect(service).not.toMatch(/UPDATE\s+\w+\s+SET/i)
  })
})

describe('R23 W3 · protocol registration, portable guard and runtime queue', () => {
  it('never registers protocol handlers on portable builds', () => {
    const app = fakeApp()
    const status = registerGlassNewsProtocolHandler({
      enabled: true,
      env: { PORTABLE_EXECUTABLE_DIR: '/media/usb/GlassNews' } as NodeJS.ProcessEnv,
      isPackaged: true,
      appLike: app,
    })
    expect(status).toEqual({ portable: true, supported: false, enabled: true, registered: false })
    expect(app.calls).toHaveLength(0)
  })

  it('registers packaged builds, removes when disabled, and passes dev argv', () => {
    const packaged = fakeApp()
    expect(
      registerGlassNewsProtocolHandler({ enabled: true, env: {} as NodeJS.ProcessEnv, isPackaged: true, appLike: packaged }),
    ).toEqual({ portable: false, supported: true, enabled: true, registered: true })
    expect(packaged.calls[0]).toBe('set:glassnews::')

    const disabled = fakeApp()
    expect(
      registerGlassNewsProtocolHandler({ enabled: false, env: {} as NodeJS.ProcessEnv, isPackaged: true, appLike: disabled }),
    ).toMatchObject({ registered: false, enabled: false })
    expect(disabled.calls).toEqual(['remove:glassnews'])
  })

  it('queues cold-start argv until the renderer consumes, then emits and focuses', () => {
    const focus = vi.fn()
    const send = vi.fn()
    const runtime = new DeepLinkRuntime({
      env: {} as NodeJS.ProcessEnv,
      isPackaged: true,
      appLike: fakeApp(),
      getSettings: () => ({}),
      isAppReady: () => true,
      focusMainWindow: focus,
      sendToRenderer: send,
      now: () => NOW,
    })
    runtime.configureRegistration()
    const cold = runtime.bootstrapArgv(['app', 'glassnews://topic/t-cold'])
    expect(cold?.route).toEqual({ kind: 'topic', id: 't-cold' })
    expect(runtime.getPendingCount()).toBe(1)
    expect(send).not.toHaveBeenCalled()
    expect(focus).not.toHaveBeenCalled()

    const pending = runtime.consumePending()
    expect(pending).toHaveLength(1)
    expect(pending[0]).toMatchObject({ route: { kind: 'topic', id: 't-cold' }, receivedAt: NOW.toISOString() })

    const second = runtime.handleSecondInstance(['app', 'glassnews://dossier/dos-1'])
    expect(second?.ok).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]![0].route).toEqual({ kind: 'dossier', id: 'dos-1' })
    expect(focus).toHaveBeenCalledTimes(1)

    const invalid = runtime.handleIncomingUrl('glassnews://clip?url=http://127.0.0.1/x')
    expect(invalid.ok).toBe(false)
    expect(send).toHaveBeenCalledTimes(1)

    for (let index = 0; index < 40; index += 1) {
      runtime.handleIncomingUrl(`glassnews://rumors`)
    }
    expect(send).toHaveBeenCalledTimes(41)
  })

  it('caps the pending queue at 30 entries before renderer readiness', () => {
    const runtime = new DeepLinkRuntime({
      env: {} as NodeJS.ProcessEnv,
      isPackaged: true,
      appLike: fakeApp(),
      getSettings: () => ({}),
    })
    for (let index = 0; index < 40; index += 1) {
      runtime.bootstrapArgv(['app', `glassnews://topic/t-${index}`])
    }
    const pending = runtime.consumePending()
    expect(pending).toHaveLength(30)
    expect(pending[0]!.route).toEqual({ kind: 'topic', id: 't-10' })
    expect(pending[29]!.route).toEqual({ kind: 'topic', id: 't-39' })
  })

  it('builds safe export deep links and appends them idempotently', () => {
    expect(isSafeDeepLinkId('topic-1_A')).toBe(true)
    expect(isSafeDeepLinkId('<script>')).toBe(false)
    expect(buildTopicDeepLink('t-1')).toBe('glassnews://topic/t-1')
    expect(buildDossierDeepLink('dos-1')).toBe('glassnews://dossier/dos-1')
    expect(buildArticleDeepLink('https://example.com/a?b=1')).toBe('glassnews://article?url=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1')
    expect(buildExportDeepLink({ kind: 'dossier', glassnewsId: 'dossier:dos-1' })).toBe('glassnews://dossier/dos-1')
    expect(buildExportDeepLink({ kind: 'topic', glassnewsId: 'topic:t-1' })).toBe('glassnews://topic/t-1')
    expect(buildExportDeepLink({ kind: 'article', glassnewsId: 'article:x' })).toBeUndefined()

    const once = appendDeepLinkToMarkdown('# 标题\n', 'glassnews://topic/t-1')
    expect(once).toContain('GlassNews 回跳：glassnews://topic/t-1')
    expect(appendDeepLinkToMarkdown(once, 'glassnews://topic/t-1')).toBe(once)
    expect(appendDeepLinkToMarkdown('# 标题', undefined)).toBe('# 标题')
    expect(appendDeepLinkToMarkdown('# 标题', 'javascript:alert(1)')).toBe('# 标题')
    expect(isExportDeepLinkEnabled({})).toBe(true)
    expect(isExportDeepLinkEnabled({ reading: { includeDeepLinkInExports: false } })).toBe(false)
  })
})

describe('R23 W3 · local document importer (md / html / txt <= 5 MB)', () => {
  it('imports markdown into controlled blocks, indexes it and supports list/get/remove', () => {
    const db = createDb()
    try {
      const markdown = [
        '# 本地精读标题',
        '',
        '第一段包含独有词 量子纠错里程碑。',
        '',
        '> 引用一句原文',
        '',
        '- 要点一',
        '- 要点二',
        '',
        '```ts',
        'const answer = 42',
        '```',
      ].join('\n')
      const result = importLocalDoc({ fileName: 'notes/My Note.md', content: markdown }, db, { now: NOW })
      expect(result.ok).toBe(true)
      const meta = result.doc!
      expect(meta.title).toBe('本地精读标题')
      expect(meta.fileName).toBe('My Note.md')
      expect(meta.format).toBe('md')
      expect(meta.docUrl).toBe(`local-doc://${meta.id}`)
      expect(meta.byteSize).toBeGreaterThan(0)

      const stored = getLocalDoc(meta.id, db)!
      expect(stored.blocks).toEqual([
        { type: 'heading', level: 2, text: '本地精读标题' },
        { type: 'paragraph', text: '第一段包含独有词 量子纠错里程碑。' },
        { type: 'blockquote', text: '引用一句原文' },
        { type: 'list', ordered: false, items: ['要点一', '要点二'] },
        { type: 'code', text: 'const answer = 42' },
      ])
      expect(stored.plainText).toContain('量子纠错里程碑')

      const hits = querySearchIndex({ query: '量子纠错里程碑' }, db, NOW)
      expect(hits.hits.some((hit) => hit.kind === 'local_doc' && hit.entityId === meta.id)).toBe(true)

      expect(listLocalDocs(db).map((doc) => doc.id)).toContain(meta.id)
      expect(detectLocalDocFormat('a.HTML')).toBe('html')
      expect(detectLocalDocFormat('a.docx')).toBeNull()
      expect(cleanLocalDocFileName('C:\\tmp\\bad<>name?.txt')).toBeTruthy()

      expect(removeLocalDoc(meta.id, db)).toEqual({ ok: true })
      expect(getLocalDoc(meta.id, db)).toBeNull()
      expect(removeLocalDoc(meta.id, db)).toEqual({ ok: false })
    } finally {
      db.close()
    }
  })

  it('sanitizes html scripts/styles/event handlers and keeps pre as code', () => {
    const db = createDb()
    try {
      const html = [
        '<!doctype html><html><head><title>网页标题 &amp; 副题</title>',
        '<style>.x{color:red}</style><script>alert("xss")</script></head>',
        '<body><h1>章节</h1><p>正文 <img src=x onerror=alert(1)> <a href="javascript:alert(2)">链接文字</a></p>',
        '<blockquote>引述内容</blockquote><ul><li>列表甲</li></ul>',
        '<pre>const safe = 1 &lt; 2</pre><iframe src="https://evil.example"></iframe></body></html>',
      ].join('')
      const result = importLocalDoc({ fileName: 'page.html', content: html }, db, { now: NOW })
      expect(result.ok).toBe(true)
      const doc = getLocalDoc(result.doc!.id, db)!
      expect(doc.title).toBe('网页标题 & 副题')
      expect(doc.plainText).not.toContain('alert(')
      expect(doc.plainText).not.toContain('onerror')
      expect(doc.plainText).not.toContain('<script')
      expect(doc.plainText).not.toContain('evil.example')
      expect(doc.plainText).toContain('链接文字')
      expect(doc.blocks.some((block) => block.type === 'code' && block.text.includes('const safe'))).toBe(true)
      expect(doc.blocks.some((block) => block.type === 'heading' && block.text === '章节')).toBe(true)
      // 存储的 JSON 中只允许受控块结构
      const row = db.prepare('SELECT blocks_json FROM local_imported_docs WHERE id = ?').get(doc.id) as { blocks_json: string }
      expect(row.blocks_json).not.toContain('<script')
      expect(row.blocks_json).not.toContain('<img')
    } finally {
      db.close()
    }
  })

  it('handles plain text, rejects oversized/invalid files and keeps ids idempotent', () => {
    const db = createDb()
    try {
      const txt = importLocalDoc({ fileName: 'memo.txt', content: '第一段\n\n第二段 独特词条' }, db, { now: NOW })
      expect(txt.ok).toBe(true)
      expect(txt.doc!.format).toBe('txt')
      expect(txt.doc!.title).toBe('memo')

      const later = new Date(NOW.getTime() + 3_600_000)
      const again = importLocalDoc({ fileName: 'memo.txt', content: '第一段\n\n第二段 独特词条' }, db, { now: later })
      expect(again.ok).toBe(true)
      expect(again.doc!.id).toBe(txt.doc!.id)
      expect(again.doc!.createdAt).toBe(NOW.toISOString())
      expect(again.doc!.updatedAt).toBe(later.toISOString())
      const count = db.prepare('SELECT COUNT(*) AS c FROM local_imported_docs').get() as { c: number }
      expect(count.c).toBe(1)

      expect(importLocalDoc({ fileName: 'doc.pdf', content: 'hello' }, db).ok).toBe(false)
      expect(importLocalDoc({ fileName: 'empty.md', content: '' }, db).ok).toBe(false)
      const oversize = importLocalDoc({ fileName: 'big.txt', content: 'a'.repeat(MAX_LOCAL_DOC_BYTES + 1) }, db)
      expect(oversize.ok).toBe(false)
      expect(oversize.error).toContain('5 MB')
      expect(getLocalDoc('../etc/passwd', db)).toBeNull()
    } finally {
      db.close()
    }
  })
})

describe('R23 W3 · export deep links across vault, SiYuan, broadsheet and webhook', () => {
  it('appends glassnews:// links to vault markdown unless disabled', () => {
    const dir = makeTempDir()
    const vault = { ...DEFAULT_SETTINGS.vault, directory: dir, includeDeepLink: true }
    const withLink = exportMarkdownToVault(
      { kind: 'article', glassnewsId: 'topic:t-1', title: '带链文章', markdown: '# 正文\n' },
      vault,
    )
    expect(withLink.ok).toBe(true)
    expect(readFileSync(withLink.filePath!, 'utf8')).toContain('glassnews://topic/t-1')

    const noLink = exportMarkdownToVault(
      { kind: 'article', glassnewsId: 'topic:t-1', title: '无链文章', markdown: '# 正文\n' },
      { ...vault, includeDeepLink: false },
    )
    expect(noLink.ok).toBe(true)
    expect(readFileSync(noLink.filePath!, 'utf8')).not.toContain('glassnews://')
    expect(existsSync(noLink.filePath!)).toBe(true)
  })

  it('appends dossier deep links to SiYuan export markdown', async () => {
    const bodies: string[] = []
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      if (url.endsWith('/api/filetree/createDocWithMd')) {
        bodies.push(String(init?.body ?? ''))
        return new Response(JSON.stringify({ code: 0, data: 'doc-id-123' }), { status: 200 })
      }
      return new Response(JSON.stringify({ code: -1 }), { status: 404 })
    }
    const exported = await exportDossierToSiyuan(
      {
        baseUrl: DEFAULT_SIYUAN_BASE_URL,
        token: 'mock-tok',
        notebookId: 'nb1',
        title: '选题研究',
        markdown: '# 内容',
        glassnewsId: 'dossier:dos-cite',
      },
      mockFetch,
    )
    expect(exported.ok).toBe(true)
    expect(bodies[0]).toContain('glassnews://dossier/dos-cite')
    expect(bodies[0]).toContain('GlassNews 回跳')

    bodies.length = 0
    await exportDossierToSiyuan(
      {
        baseUrl: DEFAULT_SIYUAN_BASE_URL,
        notebookId: 'nb1',
        title: '选题研究',
        markdown: '# 内容',
        glassnewsId: 'dossier:dos-cite',
        includeDeepLink: false,
      },
      mockFetch,
    )
    expect(bodies[0]).not.toContain('glassnews://')
  })

  it('renders broadsheet footers with safe deep links for daily, weekly and article', () => {
    const db = createDb()
    try {
      const daily = {
        id: 'db-1',
        dateKey: '2026-12-18',
        generatedAt: NOW.toISOString(),
        leadSummary: '今日导语',
        topTopics: [
          { topicId: 't-daily', headline: '头版议题', category: 'ai', sourceCount: 2, heatIndex: 88, leadUrl: 'https://example.com/a', sourceLabels: ['Example'] },
        ],
        keywordHits: [],
        watchedUpdates: [],
        githubReleases: [],
        totalItems: 1,
      }
      db.prepare('INSERT INTO daily_briefings (id, date_key, generated_at, payload_json, ai_lead) VALUES (?, ?, ?, ?, NULL)')
        .run('db-1', '2026-12-18', NOW.toISOString(), JSON.stringify(daily))
      const dailyHtml = buildBroadsheetHtml(db, { kind: 'daily', dateKey: '2026-12-18' }, { now: NOW })
      expect(dailyHtml.ok).toBe(true)
      expect(dailyHtml.html).toContain('class="deeplink"')
      expect(dailyHtml.html).toContain('glassnews://topic/t-daily')
      expect(dailyHtml.html).not.toMatch(/<script/i)
      const dailyNoLink = buildBroadsheetHtml(db, { kind: 'daily', dateKey: '2026-12-18', includeDeepLink: false }, { now: NOW })
      expect(dailyNoLink.html).not.toContain('glassnews://')
      expect(dailyNoLink.html).not.toContain('class="deeplink"')

      const weeklyPayload = {
        overview: '本周概览',
        topTopics: [{ topicId: 't-weekly', headline: '周报头条', category: 'ai', heatIndex: 77, sourceCount: 3, isRumor: false }],
        changes: [],
        reading: { readLast7d: 2, streakDays: 1, totalRead: 9, topSources: [] },
        caveats: ['本地周报仅基于本机数据'],
      }
      db.prepare(
        `INSERT INTO weekly_reviews (id, week_key, range_start, range_end, generated_at, payload_json, topic_ids_json)
         VALUES ('w-1', '2026-W51', '2026-12-14', '2026-12-20', ?, ?, '[]')`,
      ).run(NOW.toISOString(), JSON.stringify(weeklyPayload))
      const weeklyHtml = buildBroadsheetHtml(db, { kind: 'weekly', weekKey: '2026-W51' }, { now: NOW })
      expect(weeklyHtml.ok).toBe(true)
      expect(weeklyHtml.html).toContain('glassnews://topic/t-weekly')
      expect(weeklyHtml.html).toContain('class="deeplink"')

      db.prepare(
        `INSERT INTO sources (id, url, platform, region, detected_lang, title, excerpt, published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload, source_label)
         VALUES ('s-a', 'https://example.com/a', 'rss', 'global', 'en', '单文标题', '单文摘要', ?, ?, 50, 'neutral', 'h-a', '{}', 'Example')`,
      ).run(NOW.toISOString(), NOW.toISOString())
      const articleHtml = buildBroadsheetHtml(db, { kind: 'article', articleUrl: 'https://example.com/a', topicId: 't-art' }, { now: NOW })
      expect(articleHtml.ok).toBe(true)
      expect(articleHtml.html).toContain('glassnews://topic/t-art')
      const articleNoLink = buildBroadsheetHtml(db, { kind: 'article', articleUrl: 'https://example.com/a', includeDeepLink: false }, { now: NOW })
      expect(articleNoLink.html).not.toContain('glassnews://')

      const injected = renderStandaloneBroadsheetHtml({
        kind: 'daily',
        title: '拒绝注入',
        dateLine: '2026-12-18',
        sections: [],
        deepLink: 'glassnews://topic/t-1"><script>alert(1)</script>',
      })
      expect(injected.ok).toBe(true)
      expect(injected.html).not.toContain('<script>alert(1)</script>')
      expect(injected.html).not.toContain('class="deeplink"')
    } finally {
      db.close()
    }
  })

  it('adds topic deep links to webhook payloads and respects the toggle', () => {
    const digest: WebhookDigest = {
      eventKind: 'daily_briefing',
      title: '测试摘要',
      summary: '摘要正文',
      items: [{ title: '条目一', url: 'https://example.org/a', sourceLabel: 'GlassNews' }],
      generatedAt: NOW.toISOString(),
      topicId: 't-hook',
    }
    const channel: WebhookChannelMeta = {
      id: 'wh-wecom',
      name: '企业微信',
      type: 'wecom',
      enabled: true,
      triggers: { dailyBriefing: true, ruleMatches: true, watchedTopics: true, githubReleases: true },
      quietHoursMode: 'off',
      options: {},
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    }
    const secret = { url: 'https://example.com/hook' }
    const withLink = buildWebhookRequest(channel, secret, digest, NOW)
    expect(withLink.body).toContain('glassnews://topic/t-hook')
    expect(withLink.body).toContain('GlassNews 回跳')
    const withoutLink = buildWebhookRequest(channel, secret, digest, NOW, { includeDeepLink: false })
    expect(withoutLink.body).not.toContain('glassnews://')
  })
})

describe('R23 W3 · WeChat safe HTML regression and source guardrails', () => {
  it('never emits <a> tags or glassnews:// links in WeChat safe HTML', () => {
    const packet: DossierEvidencePacket = {
      dossier: {
        id: 'dos-wx',
        title: '公众号安全 HTML',
        angleNote: '',
        targetPlatform: 'wechat',
        status: 'drafting',
        tags: [],
        draftMarkdown: '',
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      },
      items: [],
      sources: [{
        refIndex: 1,
        sourceId: 's1',
        platform: 'reuters',
        sourceLabel: 'Reuters',
        region: 'global',
        title: '来源标题',
        url: 'https://example.com/source',
        excerpt: '来源摘要',
        observedAt: NOW.toISOString(),
        publishedAt: NOW.toISOString(),
        timeBasis: 'source-published',
        provenanceKind: 'primary_clue',
        isReprint: false,
        rumorSignal: 'none',
      }],
      reprintCollapsedCount: 0,
      timeline: [],
      verifiableDifferences: [],
      multiPerspectiveQuotes: [],
      highlights: [],
      notes: [],
      rumorAlerts: [],
      hasUnverifiedOrDebunked: false,
      drafts: [],
      generatedAt: NOW.toISOString(),
      disclaimer: '仅供核对参考',
    }
    const html = buildWeChatSafeHtml(
      packet,
      '# 标题\n\n正文与[外链](https://example.com/x)\n\n## 参考来源与可核对出处\n\n- [1] 来源',
    )
    expect(html).not.toMatch(/<a\b/i)
    expect(html).not.toContain('glassnews://')
    expect(html).not.toContain('<script')
    const rawAnchor = buildWeChatSafeHtml(packet, '# 标题\n\n<a href="https://evil.example/x">点我</a>')
    expect(rawAnchor).not.toMatch(/<a\b/i)
    expect(rawAnchor).toContain('&lt;a href=')
  })

  it('keeps main.ts under 315 lines and capture/importer free of raw HTML injection', () => {
    const mainLines = readFileSync(resolve(ROOT, 'electron/main.ts'), 'utf8').split(/\r?\n/).length
    expect(mainLines).toBeLessThanOrEqual(315)

    const capture = readModuleSource('src/components/modals/QuickCaptureModal.tsx')
    expect(capture).not.toContain('dangerouslySetInnerHTML')
    expect(capture).toContain('demo.invalid')
    expect(capture).toContain('r23.capture.readNow')
    expect(capture).toContain('r23.capture.saveToReadLater')
    expect(capture).toContain('getR23Bridge')

    const importer = readFileSync(resolve(ROOT, 'electron/backend/local-doc-importer.ts'), 'utf8')
    expect(importer).not.toContain('dangerouslySetInnerHTML')
    expect(importer).not.toMatch(/\beval\s*\(/)

    const ipc = readModuleSource('electron/ipc/r23-experience-ipc.ts')
    expect(ipc).toContain("r23:deep-link-status")
    expect(ipc).toContain("r23:deep-link-consume-pending")
    expect(ipc).toContain("r23:local-docs-import")
    const preload = readFileSync(resolve(ROOT, 'electron/preload.ts'), 'utf8')
    expect(preload).toContain('deepLink:')
    expect(preload).toContain('localDocs:')

    const creator = readFileSync(resolve(ROOT, 'src/lib/creator-briefs.ts'), 'utf8')
    expect(creator).not.toContain('glassnews://')
    expect(creator).not.toContain('deep-link-format')
  })
})
