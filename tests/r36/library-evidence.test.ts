import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DatabaseSync } from 'node:sqlite'
import { askGroundedCopilot, askLocalCopilotInSlices } from '../../electron/backend/copilot-runner'
import { listCopilotMessages } from '../../electron/backend/copilot-store'
import { queryContextRecall, queryContextRecallInSlices } from '../../electron/backend/context-recall'
import { listHighlights } from '../../electron/backend/highlights'
import { askLocalLibrary } from '../../electron/backend/library-qa'
import { planLibraryEvidence } from '../../electron/backend/library-evidence'
import { addDocument, addDossier, addHighlight, libraryDb, NOW, saveArticles } from './library-fixtures'

vi.mock('electron', () => ({ app: { getPath: () => '.' } }))

let db: DatabaseSync
beforeEach(() => { db = libraryDb() })
afterEach(() => { db.close() })

const ask = (query: string, selectionText?: string) =>
  askLocalLibrary(db, { query, scopeKind: 'library', selectionText }, NOW)

describe('R36 · evidence from the explicit personal scope', () => {
  it('shows the actual late passage, ID, field and spelling without turning PDF dates into publication times', () => {
    addDocument(db, 'report', 'opening ' + '无关内容'.repeat(42_000) + ' NVIDIA 在最后一节列出了统计口径。')
    addDocument(db, 'other', 'NVIDIA')
    addDocument(db, 'wrong', 'notNVIDIA')
    addDossier(db, 'draft', '工作中', '', [], 'NVIDIA')
    db.exec('PRAGMA query_only = ON')
    const answer = ask('英伟达 统计口径')
    expect(answer.citations).toHaveLength(2)
    const first = answer.citations[0]!
    expect(first).toMatchObject({
      id: 'S1', localDocId: 'report', kind: 'local_doc', libraryKind: 'local_doc',
      observedAt: NOW, timeBasis: 'unknown',
      libraryMatches: [
        { field: 'body', query: '英伟达', term: 'NVIDIA', viaAlias: true },
        { field: 'body', query: '统计口径', term: '统计口径', viaAlias: false },
      ],
    })
    expect(first.publishedAt).toBeUndefined()
    expect(first.excerpt).toContain('NVIDIA 在最后一节')
    expect(first.excerpt).not.toContain('opening')
    expect(answer.answer).toContain('[S1]')
    expect(answer.answer).not.toContain('2026-11-01')
    expect(answer.hasUnknownTime).toBe(true)
    expect(answer.timeline[0]?.at).toBe(NOW)
  })

  it('extracts known subjects from questions without matching the parts of a person’s name separately', () => {
    addDocument(db, 'person', '黄仁勋在会上的发言')
    addDocument(db, 'other', 'Huang gave the opening talk')
    addDocument(db, 'alias', 'NVIDIA')
    addDocument(db, 'noise', '有哪些资料')
    expect(planLibraryEvidence('What are my notes about Jensen Huang?').tokens).toEqual(['Jensen Huang'])
    expect(ask('What are my notes about Jensen Huang?').citations.map((c) => c.localDocId)).toEqual(['person'])
    expect(ask('英伟达有哪些资料？').citations.map((c) => c.localDocId)).toEqual(['alias'])
    expect(ask('NVIDIA').citations[0]?.libraryMatches?.[0]?.viaAlias).toBe(false)
    expect(ask('英伟达').citations[0]?.libraryMatches?.[0]?.viaAlias).toBe(true)
  })

  it('never treats the current article as private evidence, and never falls back to recent unrelated records', () => {
    addDocument(db, 'mine', 'NVIDIA')
    expect(ask('没有这样的资料', '网页上碰巧写着 NVIDIA').citations).toEqual([])
    expect(ask('', '英伟达').citations.map((c) => c.localDocId)).toEqual(['mine'])
    expect(ask('').citations).toEqual([])
    expect(ask('% _').citations).toEqual([])
  })

  it('keeps separate highlights from the same article and persists jump targets in the local conversation', async () => {
    const url = 'https://example.test/reading'
    const quote = '英伟达 ' + '报道中的一段引用'.repeat(10)
    addHighlight(db, 'one', quote, '笔记甲', '相同标题', url)
    addHighlight(db, 'two', quote, '笔记乙', '相同标题', url)
    addDossier(db, 'd', '研究计划', '英伟达')
    saveArticles(db, [{ title: '收藏', savedAt: NOW, url, excerpt: '英伟达' }])
    const input = { query: 'NVIDIA', scopeKind: 'library' } as const
    const result = await askLocalCopilotInSlices(db, input, () => false, NOW)
    const { citations } = result.result
    expect(citations).toEqual(ask(input.query).citations)
    expect(citations.map((item) => item.id)).toEqual(['S1', 'S2', 'S3', 'S4'])
    expect(citations.map((item) => item.highlightId).filter(Boolean)).toEqual(['one', 'two'])
    expect(citations.some((item) => item.dossierId === 'd')).toBe(true)
    expect(citations.find((item) => item.libraryKind === 'saved')).toMatchObject({ kind: 'article', url })
    expect(listCopilotMessages(db, result.session.id).find((m) => m.role === 'assistant')?.citations).toEqual(citations)
  })

  it('can open an older highlight by ID before limiting, without accepting stale IDs', () => {
    const url = 'https://example.test/story'
    addHighlight(db, 'target', 'NVIDIA', '', 'First', url)
    db.prepare("UPDATE article_highlights SET created_at = '2000-01-01' WHERE id = 'target'").run()
    for (let i = 0; i < 501; i++) addHighlight(db, String(i), 'Other', '', 'Other', url)
    expect(listHighlights({ articleUrl: url, limit: 500 }, db).some((item) => item.id === 'target')).toBe(false)
    expect(listHighlights({ articleUrl: url, highlightId: 'target', limit: 1 }, db)[0]?.id).toBe('target')
    expect(listHighlights({ articleUrl: url, highlightId: 'deleted' }, db)).toEqual([])
    expect(listHighlights({ highlightId: '' }, db)).toEqual([])
  })

  it('cancels the pending scan before writing any session or conversation', async () => {
    await expect(askLocalCopilotInSlices(db, { scopeKind: 'library', query: 'NVIDIA' }, () => true, NOW)).rejects.toThrow(/cancelled/)
    expect(db.prepare('SELECT count(*) AS n FROM copilot_sessions').get()?.n).toBe(0)
    expect(db.prepare('SELECT count(*) AS n FROM copilot_messages').get()?.n).toBe(0)
  })

  it('does not put local aliases, late private passages or drafts into the explicit provider prompt', async () => {
    addDocument(db, 'literal', '公开开头 ' + '段落'.repeat(2000) + ' 英伟达 仅本地段落')
    addDocument(db, 'private', 'NVIDIA 别名独有的文档')
    addDossier(db, 'draft', '工作中', '', [], '英伟达 草稿独有的片段')
    const input = { scopeKind: 'library', query: '英伟达' } as const
    const local = await askLocalCopilotInSlices(db, input, () => false, NOW)
    expect(local.result.answer).toContain('仅本地段落')
    expect(local.result.answer).toContain('别名独有的文档')
    let captured = ''
    const result = await askGroundedCopilot(db, { ...input, sessionId: local.session.id }, {
      now: NOW,
      provider: { providerId: 'test', kind: 'ollama', model: 'test', baseUrl: 'https://example.invalid', tokenBudget: 6000 },
      callProvider: async (_input, prompt) => {
        captured = prompt
        return {
          ok: true, text: '开头 [S1]',
          usage: { promptTokens: 80, completionTokens: 4, totalTokens: 84, estimated: false },
        }
      },
    })
    expect(result.ok).toBe(true)
    expect(captured).toContain('公开开头')
    expect(captured).not.toMatch(/NVIDIA|别名独有|仅本地段落|草稿独有/)
    expect(result.assistantMessage?.citations[0]?.libraryMatches).toBeUndefined()
  })
})

describe('R36 · related personal materials while reading', () => {
  it('finds a real spelling after the first 4000 characters in either direction and excludes the current material', async () => {
    addDocument(db, 'cn', '相关'.repeat(4000) + '英伟达旧报告')
    addDocument(db, 'en', 'NVIDIA')
    addHighlight(db, 'self', 'NVIDIA', '', '自引', 'https://news.test/a?utm_medium=feed')
    addHighlight(db, 'note', '普通句子', '英伟达旧记录')
    addDossier(db, 'self', '英伟达')
    db.prepare(`INSERT INTO dossier_items(id, dossier_id, item_kind, entity_id, title, url, sort_order, added_at)
      VALUES ('one', 'self', 'topic', 'current', 'NVIDIA', '', 0, ?)`).run(NOW)
    saveArticles(db, [{ url: 'https://example.test/saved', title: 'NVIDIA' }])
    db.exec('PRAGMA query_only = ON')
    const input = { headline: 'NVIDIA', articleUrl: 'https://news.test/a#article', topicId: 'current' }
    const recall = queryContextRecall(db, input, NOW)
    expect(await queryContextRecallInSlices(db, input, () => false, NOW)).toEqual(recall)
    expect(recall.items.map((item) => item.id).sort()).toEqual(['doc:cn', 'doc:en', 'hl:note'])
    expect(recall.items[0]?.id).toBe('doc:en')
    expect(recall.items.find((item) => item.id === 'doc:cn')).toMatchObject({
      snippet: expect.stringContaining('英伟达旧报告'),
      matchedTerms: ['NVIDIA'],
      libraryMatches: [{ field: 'body', query: 'NVIDIA', term: '英伟达', viaAlias: true }],
    })
    const other = queryContextRecall(db, { headline: '英伟达', articleUrl: 'local-doc://cn' }, NOW)
    expect(other.items.some((item) => item.id === 'doc:cn')).toBe(false)
    expect(other.items.find((item) => item.id === 'doc:en')?.libraryMatches?.[0]?.term).toBe('NVIDIA')
  })

  it('has no matches for an unrelated current page, a bare ambiguous term or a name inside a larger identifier', () => {
    addDocument(db, 'unrelated', 'Apple')
    addDocument(db, 'draft', 'notNVIDIA')
    addDossier(db, 'draft', '原稿', '', [], 'NVIDIA')
    expect(queryContextRecall(db, { headline: '苹果' }).items).toEqual([])
    expect(queryContextRecall(db, { headline: 'NVIDIA' }).items).toEqual([])
    expect(queryContextRecall(db, { headline: '昨日气象观测记录' }).items).toEqual([])
  })
})
