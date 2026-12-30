import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DatabaseSync } from 'node:sqlite'

vi.mock('electron', () => ({ app: { getPath: () => '.', getVersion: () => '0.1.2' }, safeStorage: {} }))

import { computeAndStoreTopicProvenanceAndRumor, setTopicRumorOverride } from '../../electron/backend/rumor-engine'
import { querySearchIndex, rebuildSearchIndex, refreshPendingIndex, syncSavedArticlesInSearchIndex } from '../../electron/backend/search-index'
import { addSource, addTopic, expectSound, NOW, openWorkbench, searchOrphans } from './fixtures'

const now = new Date(NOW)
let db: DatabaseSync
beforeEach(() => { db = openWorkbench() })
afterEach(() => {
  expectSound(db)
  expect(searchOrphans(db)).toEqual({ docsWithoutText: 0, textWithoutDoc: 0 })
  db.close()
})

const find = (query: string, limit?: number) => querySearchIndex({ query, limit }, db, now).hits
/** Everything a search can show, without the time a document was last written. */
const indexed = (kind?: string) => db.prepare(`SELECT d.doc_id, d.kind, d.entity_id, d.title, d.body, d.tags, d.platform,
    d.source_label, d.url, d.published_at, f.title AS text_title, f.body AS text_body, f.tags AS text_tags
  FROM search_index_docs d JOIN search_index_fts f ON f.rowid = d.fts_rowid
  WHERE ? IS NULL OR d.kind = ? ORDER BY d.doc_id`).all(kind ?? null, kind ?? null)
const written = () => Number(db.prepare('SELECT total_changes() AS n').get()?.n)

describe('R43-21 domain filter', () => {
  const urls: Record<string, string> = {
    host: 'https://example.net/a', sub: 'https://news.example.net/a', upper: 'https://NEWS.Example.NET/b',
    port: 'https://example.net:8443/a', suffix: 'https://badexample.net/a', longer: 'https://example.net.evil.org/a',
    path: 'https://other.example.org/path/example.net', query: 'https://other.example.org/?u=https://example.net/',
    user: 'https://example.net@other.example.org/', broken: 'not an address example.net',
  }
  const wanted = ['host', 'port', 'sub', 'upper']

  it('matches the host and its subdomains only, with and without keywords', () => {
    for (const [id, url] of Object.entries(urls)) addSource(db, id, [], { url, title: `quokkaword ${id}` })
    addTopic(db, 't')
    rebuildSearchIndex(db, { now })
    // Operator only, full text, and the fallback used for short words.
    for (const query of ['domain:example.net', 'quokkaword domain:Example.net', 'qu domain:example.net']) {
      expect(find(query).filter((hit) => hit.kind === 'source').map((hit) => hit.entityId).sort(), query).toEqual(wanted)
    }
    expect(find('domain:news.example.net').map((hit) => hit.entityId).sort()).toEqual(['sub', 'upper'])
  })

  it('filters before the page is cut, so older real matches still show', () => {
    for (let index = 0; index < 40; index += 1) addSource(db, `no${index}`, [], { url: `https://other.org/${index}/example.net` })
    addSource(db, 'real', [], { url: 'https://example.net/old', publishedAt: '2026-12-01T00:00:00.000Z' })
    rebuildSearchIndex(db, { now })
    expect(find('domain:example.net', 5).map((hit) => hit.entityId)).toEqual(['real'])
  })
})

describe('R43-22 an ordinary refresh equals a full rebuild', () => {
  const debate = (id: string, topicId: string) => db.prepare(`INSERT INTO debate_runs
    (id, topic_id, provider_id, provider_kind, model, status, started_at, completed_at, output_json)
    VALUES (?, ?, 'p', 'local', 'm', 'completed', ?, ?, '{"summary":"研判摘要"}')`).run(id, topicId, NOW, NOW)
  const expectSameAsRebuild = () => {
    refreshPendingIndex(db)
    const incremental = indexed()
    rebuildSearchIndex(db, { now })
    expect(incremental).toEqual(indexed())
  }
  beforeEach(() => {
    for (const id of ['a', 'b']) {
      addTopic(db, id, `numbatword 旧标题 ${id}`)
      addSource(db, `s-${id}`, [id])
      debate(`d-${id}`, id)
      computeAndStoreTopicProvenanceAndRumor(db, id, NOW)
    }
    rebuildSearchIndex(db, { now })
  })

  it('carries a new title and summary into discussions and rumors', () => {
    db.exec("UPDATE topics SET headline = 'quokkaword 新标题', neutral_summary = '新摘要' WHERE id = 'a'")
    refreshPendingIndex(db)
    expect(find('quokkaword').map((hit) => hit.kind).sort()).toEqual(['debate', 'rumor', 'topic'])
    expect(find('numbatword').map((hit) => hit.docId).sort()).toEqual(['debate:d-b', 'rumor:b', 'topic:b'])
    expectSameAsRebuild()
  })

  it('follows a rumor state the user set and cleared', () => {
    setTopicRumorOverride(db, { topicId: 'a', state: 'debunked' }, NOW)
    refreshPendingIndex(db)
    expect(find('debunked').map((hit) => hit.docId)).toEqual(['rumor:a'])
    setTopicRumorOverride(db, { topicId: 'a', state: null }, NOW)
    refreshPendingIndex(db)
    expect(find('debunked')).toEqual([])
    expectSameAsRebuild()
  })

  it('removes everything about a deleted topic and settles after repeated refreshes', () => {
    db.exec("DELETE FROM topics WHERE id = 'a'")
    refreshPendingIndex(db)
    expect(indexed().filter((row) => /:(d-)?a$/.test(String(row.doc_id)))).toEqual([])
    const before = written()
    refreshPendingIndex(db)
    expect(written()).toBe(before)
    expectSameAsRebuild()
  })
})

describe('R43-24 and R43-25 saved articles', () => {
  const saved = (index: number, extra: object = {}) => ({
    id: `id-${index}`, url: `https://example.com/${index}`, title: `收藏 ${index}`, excerpt: '摘要 '.repeat(40), platform: 'rss',
    sourceLabel: '来源', savedAt: NOW, tags: ['标签'], ...extra,
  })
  const expectSameAsRebuild = (list: unknown[]) => {
    const incremental = indexed('saved')
    db.prepare('INSERT OR REPLACE INTO workspace_state (id, payload, updated_at) VALUES (1, ?, ?)').run(JSON.stringify({ savedArticles: list }), NOW)
    rebuildSearchIndex(db, { now })
    expect(incremental).toEqual(indexed('saved'))
  }

  it.each([0, 1, 1000])('writes nothing when %i saved articles did not change', (count) => {
    const list = Array.from({ length: count }, (_, index) => saved(index))
    syncSavedArticlesInSearchIndex(list, db)
    expect(indexed('saved')).toHaveLength(count)
    const before = written()
    syncSavedArticlesInSearchIndex(structuredClone(list), db)
    expect(written()).toBe(before)
    expectSameAsRebuild(list)
    const after = written()
    syncSavedArticlesInSearchIndex(list, db)
    expect(written()).toBe(after)
  })

  it('touches only the article that changed', () => {
    const list = Array.from({ length: 50 }, (_, index) => saved(index))
    syncSavedArticlesInSearchIndex(list, db)
    const rowids = () => new Map(db.prepare("SELECT doc_id, fts_rowid FROM search_index_docs WHERE kind = 'saved'").all()
      .map((row) => [String(row.doc_id), row.fts_rowid]))
    const before = rowids()
    list[7] = saved(7, { note: 'quokkaword' })
    syncSavedArticlesInSearchIndex(list, db)
    const after = rowids()
    expect([...after].filter(([id, rowid]) => before.get(id) !== rowid).map(([id]) => id)).toEqual(['saved:https://example.com/7'])
    expect(find('quokkaword').map((hit) => hit.entityId)).toEqual(['https://example.com/7'])
    const rest = list.slice(40)
    syncSavedArticlesInSearchIndex(rest, db)
    expect(indexed('saved')).toHaveLength(10)
    expect(find('quokkaword')).toEqual([])
    expectSameAsRebuild(rest)
  })

  it('leaves the index as it was when a write fails', () => {
    syncSavedArticlesInSearchIndex([saved(1), saved(2)], db)
    const before = indexed('saved')
    db.exec("CREATE TRIGGER block_two BEFORE INSERT ON search_index_docs WHEN NEW.entity_id LIKE '%/3' BEGIN SELECT RAISE(ABORT, 'blocked'); END")
    expect(() => syncSavedArticlesInSearchIndex([saved(1, { title: '改过' }), saved(3)], db)).toThrow('blocked')
    expect(indexed('saved')).toEqual(before)
  })

  it('keeps one document per address and still finds what each copy says', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const url = 'https://example.com/same'
    const list = [saved(1, { url, title: 'numbatword', note: '第一条备注内容' }), saved(2, { url, title: 'quokkaword', note: '第二条备注内容' })]
    syncSavedArticlesInSearchIndex(list, db)
    expect(indexed('saved')).toHaveLength(1)
    for (const word of ['numbatword', 'quokkaword', '第一条备注', '第二条备注']) expect(find(word), word).toHaveLength(1)
    expect(find('quokkaword')[0]?.title).toBe('numbatword')
    expect(warn).toHaveBeenCalledWith(expect.any(String), 1)
    expectSameAsRebuild(list)
    rebuildSearchIndex(db, { now })
    expect(indexed('saved')).toHaveLength(1)
    syncSavedArticlesInSearchIndex([], db)
    db.exec('DELETE FROM workspace_state')
    for (const word of ['numbatword', 'quokkaword']) expect(find(word)).toEqual([])
    warn.mockRestore()
  })
})
