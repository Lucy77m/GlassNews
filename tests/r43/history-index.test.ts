import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DatabaseSync } from 'node:sqlite'

vi.mock('electron', () => ({ app: { getPath: () => '.', getVersion: () => '0.1.2' }, safeStorage: {} }))

import { clearReadingHistory, recordReadingHistory, removeReadingHistoryEntry } from '../../electron/backend/reading-history'
import { querySearchIndex, syncSavedArticlesInSearchIndex, upsertSearchDoc } from '../../electron/backend/search-index'
import { pruneOrphanSearchDocs } from '../../electron/backend/storage-search-orphans'
import { enforceR21Caps } from '../../electron/backend/storage-caps'
import { countRows, expectSound, openWorkbench, searchOrphans } from './fixtures'

const HISTORY_DOCS = "search_index_docs WHERE kind = 'reading_history'"
const HISTORY_TEXT = "search_index_fts WHERE substr(doc_id, 1, 16) = 'reading_history:'"
const at = (index: number) => new Date(Date.UTC(2026, 11, 1) + index * 1000).toISOString()

let db: DatabaseSync
beforeEach(() => { db = openWorkbench() })
afterEach(() => { expectSound(db); db.close() })

const counts = () => ['reading_history', HISTORY_DOCS, HISTORY_TEXT].map((from) => countRows(db, from))
const visit = (index: number, title = `条目 ${index}`) =>
  recordReadingHistory({ url: `https://example.com/read/${index}`, title, platform: 'rss' }, db, at(index))
const finds = (query: string) => querySearchIndex({ query }, db).hits.map((hit) => hit.kind)

describe('R43-02 reading history leaves no searchable trace', () => {
  it('trims the search projections together with the oldest entry', () => {
    visit(0, 'quokkaword 最早的一条')
    expect(finds('quokkaword')).toEqual(['reading_history'])
    db.exec('BEGIN')
    for (let index = 1; index < 2000; index += 1) visit(index)
    db.exec('COMMIT')
    expect(counts()).toEqual([2000, 2000, 2000])
    visit(2000)
    expect(counts()).toEqual([2000, 2000, 2000])
    expect(finds('quokkaword')).toEqual([])
    expect(clearReadingHistory(db)).toEqual({ ok: true, removed: 2000 })
    expect(counts()).toEqual([0, 0, 0])
  }, 60_000)

  it('clears orphans left by earlier versions and keeps other records of the same address', () => {
    visit(1, 'numbatword 旧记录')
    const url = 'https://example.com/read/1'
    syncSavedArticlesInSearchIndex([{ url, title: 'numbatword 收藏' }], db)
    db.exec('DELETE FROM reading_history')
    db.prepare('INSERT INTO search_index_fts (doc_id, title, body, tags) VALUES (?, ?, ?, ?)').run(`reading_history:${url}`, 'numbatword 无映射', '', '')
    expect(clearReadingHistory(db)).toEqual({ ok: true, removed: 0 })
    expect(counts()).toEqual([0, 0, 0])
    expect(finds('numbatword')).toEqual(['saved'])
  })

  it('removes one entry without touching the rest, including when only its projection is left', () => {
    visit(1, 'numbatword'); visit(2, 'quokkaword')
    expect(removeReadingHistoryEntry('https://example.com/read/1', db)).toEqual({ ok: true, removed: 1 })
    expect(finds('numbatword')).toEqual([])
    expect(finds('quokkaword')).toEqual(['reading_history'])
    expect(removeReadingHistoryEntry('https://example.com/read/1', db).ok).toBe(false)
  })

  it('reports a failure and keeps the records when the index cannot be cleaned', () => {
    visit(1)
    db.exec("CREATE TRIGGER block_docs BEFORE DELETE ON search_index_docs BEGIN SELECT RAISE(ABORT, 'blocked'); END")
    expect(clearReadingHistory(db)).toMatchObject({ ok: false })
    expect(removeReadingHistoryEntry('https://example.com/read/1', db)).toMatchObject({ ok: false })
    expect(counts()).toEqual([1, 1, 1])
  })

  it('repairs existing orphans during maintenance, keeping documents without a recorded row', () => {
    visit(1); visit(2)
    db.exec("DELETE FROM reading_history WHERE url LIKE '%/1'")
    db.prepare('INSERT INTO search_index_fts (doc_id, title, body, tags) VALUES (?, ?, ?, ?)').run('reading_history:gone', '残留', '', '')
    upsertSearchDoc({ docId: 'topic:t', kind: 'topic', entityId: 't', title: '无关文档' }, db)
    db.exec("UPDATE search_index_docs SET fts_rowid = NULL WHERE doc_id = 'reading_history:https://example.com/read/2'")
    pruneOrphanSearchDocs(db, new Set())
    expect(counts()).toEqual([1, 1, 1])
    db.exec("DELETE FROM search_index_docs WHERE kind = 'topic'")
  })

  it('trims through the shared storage cap and its sweep', () => {
    const insert = db.prepare(`INSERT INTO reading_history (normalized_url, url, title, platform, progress_ratio, visit_count, first_read_at, last_read_at)
      VALUES (?, ?, 't', 'rss', 0, 1, ?, ?)`)
    visit(0)
    for (let index = 1; index <= 2000; index += 1) insert.run(`https://example.com/x/${index}`, `https://example.com/x/${index}`, at(index), at(index))
    expect(enforceR21Caps(db, Date.parse(at(3000))).deletedReadingHistory).toBe(1)
    pruneOrphanSearchDocs(db, new Set())
    expect(counts()).toEqual([2000, 0, 0])
    expect(searchOrphans(db).textWithoutDoc).toBe(0)
  })
})
