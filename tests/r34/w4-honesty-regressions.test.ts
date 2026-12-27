import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

let mockUserDataDir = ''
vi.mock('electron', () => ({ app: { getPath: () => mockUserDataDir } }))

import { readAndCacheArticle } from '../../electron/backend/article-reader'
import { closeDatabase, getDatabase, migrateDatabase } from '../../electron/backend/database'
import { generateFramingBrief } from '../../electron/backend/framing-ai'
import { askLocalLibrary } from '../../electron/backend/library-qa'
import { getLocalDoc, importLocalDocAsync } from '../../electron/backend/local-doc-importer'

const NOW = new Date('2026-12-27T08:00:00.000Z')

function memoryDb() {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  return db
}

const mail = (lines: string[], type = 'text/plain') =>
  ['Subject: Weekly', 'From: editor@example.org', `Content-Type: ${type}; charset=utf-8`, '', ...lines].join('\r\n')

afterEach(() => {
  if (!mockUserDataDir) return
  closeDatabase()
  rmSync(mockUserDataDir, { recursive: true, force: true, maxRetries: 5 })
  mockUserDataDir = ''
})

describe('R34 W4 · 收口复核：不误删正文、不伪造发布时间、不接受模型未见过的引用', () => {
  it('邮件降噪保留谈论「取消订阅」的新闻段落，仍剔除真正的退订页脚', async () => {
    const news = [
      '某流媒体平台本季度有 200 万用户取消订阅，管理层把原因归于涨价。',
      'Regulators said companies must make it as easy to unsubscribe as it was to sign up.',
      '退订潮之后，运营商下调了套餐价格。',
      '新规要求平台让用户点击一次即可退订。',
    ]
    const footers = [
      '点击此处退订本邮件简报',
      'Unsubscribe',
      '退订 | 取消订阅',
      'Click here to unsubscribe from this list.',
      'You are receiving this email because you signed up at example.org.',
    ]
    const db = memoryDb()
    try {
      const plain = await importLocalDocAsync(
        { fileName: 'plain.eml', content: mail([...news, ...footers].flatMap((line) => [line, ''])) }, db, { now: NOW })
      const html = await importLocalDocAsync(
        { fileName: 'html.eml', content: mail([...news, ...footers].map((line) => `<p>${line}</p>`), 'text/html') }, db, { now: NOW })
      for (const result of [plain, html]) {
        expect(result.ok, result.error).toBe(true)
        const text = getLocalDoc(result.doc!.id, db)!.plainText
        for (const line of news) expect(text).toContain(line)
        for (const line of footers) expect(text).not.toContain(line)
      }
    } finally {
      db.close()
    }
  })

  it('没有日期的本地文档不把导入时间写成发布时间', async () => {
    mockUserDataDir = mkdtempSync(join(tmpdir(), 'gn-r34-w4-'))
    const db = getDatabase()
    const undated = await importLocalDocAsync(
      { fileName: 'undated.eml', content: mail(['OrbitalLedger memo about battery supply.']) }, db, { now: NOW })
    const dated = await importLocalDocAsync(
      { fileName: 'dated.eml', content: `Date: Sun, 20 Dec 2026 09:00:00 +0000\r\n${mail(['OrbitalLedger memo with a real date.'])}` }, db, { now: NOW })
    const article = await readAndCacheArticle({ url: undated.doc!.docUrl })
    expect(article.status).toBe('ok')
    expect(article.publishedAt).toBeUndefined()

    const answer = askLocalLibrary(db, { query: 'OrbitalLedger' }, NOW.toISOString())
    const cited = (id: string) => answer.citations.find((item) => item.localDocId === id)
    expect(cited(undated.doc!.id)).toMatchObject({ kind: 'local_doc', timeBasis: 'unknown' })
    expect(cited(undated.doc!.id)?.publishedAt).toBeUndefined()
    expect(cited(dated.doc!.id)).toMatchObject({ timeBasis: 'source-published', publishedAt: '2026-12-20T09:00:00.000Z' })
  })

  it('提示词因预算截断后，只接受模型实际看到的来源编号', async () => {
    const db = memoryDb()
    try {
      db.prepare(`INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        VALUES ('t', '长标题话题', '', '[]', 'tech', 1, 0, '', '[]', ?)`).run(NOW.toISOString())
      for (let index = 0; index < 12; index += 1) {
        db.prepare(`INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
          VALUES (?, ?, ?, 'cn', ?, '', ?, ?, ?, '{}', 'neutral', 'source-published', ?)`)
          .run(`s${index}`, `https://s${index}.example/a`, index % 2 ? 'cls' : 'zhihu', `${index} 号来源${'详细报道内容'.repeat(24)}`,
            NOW.toISOString(), NOW.toISOString(), `h${index}`, `来源${index}`)
        db.prepare("INSERT INTO topic_sources(topic_id, source_id) VALUES ('t', ?)").run(`s${index}`)
      }
      let prompt = ''
      const result = await generateFramingBrief(db, { topicId: 't', collapseReprints: false }, {
        settings: { byok: {
          slots: { reportModel: { providerId: 'o', model: 'm' } },
          providers: [{ id: 'o', kind: 'ollama', enabled: true, baseUrl: 'http://127.0.0.1:11434/v1' }],
          copilotTokenBudget: 1000,
        } },
        callProvider: async (_provider, text) => {
          prompt = text
          const ids = Array.from({ length: 12 }, (_, index) => `S${index + 1}`)
          return { ok: true, text: JSON.stringify({ divergences: ids.slice(0, 1).concat(ids.slice(-1)).map((id) => `结论 [${id}]`), blindspots: [] }),
            usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, estimated: true } }
        },
      })
      expect(result.ok).toBe(true)
      for (const citation of result.citations ?? []) expect(prompt).toContain(`${citation.title}`)
      expect(result.citations?.map((citation) => citation.id)).toContain('S1')
    } finally {
      db.close()
    }
  })
})
