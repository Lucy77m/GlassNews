import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DatabaseSync } from 'node:sqlite'
import { searchLibrary, searchLibraryInSlices, type LibrarySearchOptions } from '../../electron/backend/library-search'
import { addDocument, addDossier, addHighlight, libraryDb, NOW, OLD, saveArticles } from './library-fixtures'

vi.mock('electron', () => ({ app: { getPath: () => '.' } }))

let db: DatabaseSync
beforeEach(() => { db = libraryDb() })
afterEach(() => { db.close() })

const search = (query: string, options: Partial<LibrarySearchOptions> = {}) =>
  searchLibrary(db, { tokens: query.split(' '), mode: 'search', limit: 24, ...options })

describe('R36 · search retained personal materials', () => {
  it('finds the end of a long retained document without exposing the full text or fake publication dates', () => {
    addDocument(db, 'report', '首页'.repeat(99_900) + ' … trial with NVIDIA chips near the end.')
    addDocument(db, 'old', '英伟达 chips', '早期摘录', OLD)
    addDocument(db, 'other', '英伟达 其他')
    db.exec('PRAGMA query_only = ON')
    const fetch = vi.spyOn(globalThis, 'fetch')
    try {
      const { hits, matched, total } = search('英伟达 chips')
      expect([total, matched]).toEqual([3, 2])
      expect(hits.map((hit) => hit.id)).toEqual(['old', 'report'])
      expect(hits[1]?.matches[0]).toEqual({ field: 'body', term: 'NVIDIA', query: '英伟达', viaAlias: true })
      expect(hits[1]?.snippet).toContain('trial with NVIDIA chips near the end.')
      expect(hits[1]?.snippet.length).toBeLessThanOrEqual(182)
      expect(hits[1]?.publishedAt).toBeUndefined()
      expect(JSON.stringify(hits)).not.toContain('首页'.repeat(50))
      expect(search('英伟达 chips', { aliases: false }).hits.map((hit) => hit.id)).toEqual(['old'])
      expect(fetch).not.toHaveBeenCalled()
    } finally {
      fetch.mockRestore()
    }
  })

  it('keeps actual field names, searches across fields and never reads the public FTS index', () => {
    addHighlight(db, 'marker', 'chips', 'NVIDIA notes')
    addDossier(db, 'project', '架构', 'chips', ['NVIDIA'])
    addDocument(db, 'mail', 'chips', '邮件', NOW, 'NVIDIA')
    const bookmark = { url: 'https://journal.example.org/a', title: 'chips', tags: ['data'], excerpt: 'NVIDIA A100', savedAt: NOW }
    saveArticles(db, [bookmark, null, { url: '' }, bookmark])
    db.exec('DROP TABLE search_index_docs')
    const result = search('英伟达 chips')
    expect(result.hits.map((hit) => hit.kind).sort()).toEqual(['dossier', 'highlight', 'local_doc', 'saved'])
    expect(result.hits.map((hit) => hit.matches[0]?.field).sort()).toEqual(['author', 'excerpt', 'note', 'tag'])
    expect(search('英伟达', { kind: 'dossier' }).hits.map((hit) => hit.id)).toEqual(['project'])
    expect(search('英伟达', { kind: 'highlight' }).hits[0]?.snippet).toBe('NVIDIA notes')
    expect(search('英伟达', { kind: 'saved' }).hits[0]?.snippet).toBe('NVIDIA A100')
    expect(search('英伟达', { kind: 'local_doc' }).hits[0]?.snippet).toBe('NVIDIA')
  })

  it('does not let a flood of the same kind bury other evidence, or let aliases replace direct matches', () => {
    for (let i = 0; i < 28; i++) {
      addHighlight(db, 'hl-' + i, '英伟达')
      addDocument(db, 'doc-' + i, '英伟达')
    }
    addDossier(db, 'dossier', '英伟达', '', [], 'draftOnly')
    addDocument(db, 'en-only', 'NVIDIA')
    saveArticles(db, [{ url: 'https://example.test/doc', title: '英伟达' }])
    const { hits } = search('英伟达', { mode: 'evidence', limit: 4 })
    expect(new Set(hits.map((hit) => hit.kind)).size).toBe(4)
    expect(hits.some((hit) => hit.id === 'en-only')).toBe(false)
    expect(search('draftOnly').hits[0]?.matches[0]?.field).toBe('draft')
    expect(search('draftOnly', { mode: 'evidence' }).hits).toEqual([])
    expect(search('draftOnly', { mode: 'recall' }).hits).toEqual([])
    expect(search('英伟达', { mode: 'recall' }).hits.some((hit) => hit.kind === 'saved')).toBe(false)
  })

  it('preserves results when yielding and can cancel before touching the database', async () => {
    addDocument(db, 'mail', 'NVIDIA')
    const options = { mode: 'search' as const, tokens: ['英伟达'], limit: 24 }
    await expect(searchLibraryInSlices(db, options, () => false)).resolves.toEqual(search('英伟达'))
    db.exec('DROP TABLE local_imported_docs')
    await expect(searchLibraryInSlices(db, options, () => true)).rejects.toThrow('cancelled')
  })

  it('never pads a failed search and never treats wildcard input as SQL', () => {
    addDocument(db, 'paper', 'A literal 10% value and 100_units')
    addHighlight(db, 'second', 'A searchable working note')
    expect(search('10%').hits.map((hit) => hit.id)).toEqual(['paper'])
    expect(search('100_units').hits.map((hit) => hit.id)).toEqual(['paper'])
    expect(search('a_').hits).toEqual([])
    expect(search('').hits).toEqual([])
    expect(search('nothing').hits).toEqual([])
    expect(search('NVIDIA', { mode: 'evidence' }).hits).toEqual([])
    expect(search('paper note', { mode: 'evidence' }).hits).toHaveLength(2)
    expect(search('paper note').hits).toEqual([])
  })

  it('excludes the article even with tracking params and excludes dossiers bound only to the current context', () => {
    const url = 'https://example.test/entry'
    addHighlight(db, 'self', 'NVIDIA', '', 'self', url + '?utm_source=news#p1')
    addDossier(db, 'current', 'NVIDIA')
    addDossier(db, 'other', 'NVIDIA')
    addDocument(db, 'doc', 'NVIDIA')
    const add = db.prepare(`INSERT INTO dossier_items(id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at)
      VALUES (?, ?, 'topic', ?, 'NVIDIA', ?, '', '', 0, ?)`)
    add.run('link1', 'current', 'topic-1', url, NOW)
    add.run('link2', 'other', 'topic-1', url, NOW)
    add.run('link3', 'other', 'topic-2', 'https://example.test/another', NOW)
    expect(search('英伟达', { mode: 'recall', excludeUrl: url, excludeTopicId: 'topic-1' }).hits.map((h) => h.id).sort()).toEqual(['doc', 'other'])
    expect(search('英伟达', { mode: 'recall', excludeUrl: 'local-doc://doc#section' }).hits.map((h) => h.id)).not.toContain('doc')
    expect(search('英伟达', { mode: 'recall', excludeUrl: url }).hits.map((h) => h.id)).not.toContain('current')
  })
})
