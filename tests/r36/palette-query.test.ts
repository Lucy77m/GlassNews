import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DatabaseSync } from 'node:sqlite'
import { parsePaletteRequest } from '../../electron/ipc/domains/palette-search'
import { querySearchIndex } from '../../electron/backend/search-query'
import { listSavedSearches, saveSavedSearch } from '../../electron/backend/saved-searches'
import { toUrlReadKey } from '../../src/lib/read-state-keys'
import { addDocument, addDossier, addHighlight, libraryDb, NOW, OLD, saveArticles } from './library-fixtures'

vi.mock('electron', () => ({ app: { getPath: () => '.' } }))

let db: DatabaseSync
beforeEach(() => { db = libraryDb() })
afterEach(() => { db.close() })

function query(text: string, filters: Record<string, unknown> = {}) {
  const input = parsePaletteRequest({ scope: 'library', query: text, ...filters })
  return querySearchIndex(input, db, new Date(NOW))
}

describe('R36 · explicit library scope', () => {
  it('reads personal materials with SQLite writes disabled and never bootstraps the global index', () => {
    addDocument(db, 'a', 'NVIDIA designs')
    addHighlight(db, 'b', 'NVIDIA')
    addDossier(db, 'c', '英伟达')
    db.exec('PRAGMA query_only = ON')
    const result = query('英伟达', { limit: 1 })
    expect(result).toMatchObject({ mode: 'library', totalIndexed: 3, totalMatched: 3 })
    expect(result.hits.map((hit) => hit.docId)).toEqual(['dossier:c'])
    expect(query('英伟达', { libraryKind: 'local_doc' }).hits).toMatchObject([{
      docId: 'local_doc:a', entityId: 'a', libraryMatches: [
        { term: 'NVIDIA', field: 'body', query: '英伟达', viaAlias: true },
      ],
    }])
    expect(query('英伟达', { libraryKind: 'local_doc', includeAliases: false }).hits).toEqual([])
    expect(query('   ').hits).toEqual([])
    expect(query('nonexistent').mode).toBe('library')
  })

  it('checks the parsed host rather than the URL text and looks up canonical read keys', () => {
    const url = 'https://news.example.org/item?utm_medium=feed'
    saveArticles(db, [
      { title: 'NVIDIA', url, tags: ['chip'], platform: 'rss' },
      { title: 'NVIDIA', url: 'https://example.org.evil.test/item', tags: ['chip'], platform: 'rss' },
      { title: 'NVIDIA', url: 'https://example.org@evil.test/item', tags: ['chip'], platform: 'rss' },
      { title: 'NVIDIA', url: 'https://example.org/other', tags: ['travel'], platform: 'rss' },
    ])
    const text = '英伟达 domain:example.org platform:rss tag:chip entity:NVIDIA'
    expect(query(text).hits.map((hit) => hit.entityId)).toEqual([url])
    db.prepare("INSERT INTO read_items(item_key, kind, read_at) VALUES (?, 'url', ?)").run(toUrlReadKey('https://news.example.org/item'), NOW)
    expect(query(text + ' unread:true').hits).toEqual([])
  })

  it('combines both time windows and ignores the PDF file date', () => {
    addDocument(db, 'current', 'NVIDIA')
    addDocument(db, 'week', 'NVIDIA', 'Earlier', '2026-12-24T12:00:00.000Z')
    addDocument(db, 'old', 'NVIDIA', 'Before', OLD)
    addHighlight(db, 'web', 'NVIDIA')
    const text = '英伟达 platform:local'
    expect(query(text + ' since:7d').hits).toHaveLength(2)
    for (const [since, timeRange] of [['24h', '30d'], ['7d', '24h']]) {
      const hits = query(text + ' since:' + since, { timeRange }).hits
      expect(hits.map((hit) => hit.entityId)).toEqual(['current'])
      expect(hits[0]?.publishedAt).toBeUndefined()
    }
  })

  it('supports operator-only searches including existing comments without injecting unrelated content', () => {
    addHighlight(db, 'example', 'NVIDIA', 'note')
    addHighlight(db, 'other', 'unrelated')
    db.prepare(`INSERT INTO external_comment_cache
      (cache_key, scope_kind, target_id, payload_json, comment_count, fetched_at, expires_at)
      VALUES ('existing', 'article', ?, '{}', 1, ?, ?)`).run('https://example.test/example', NOW, NOW)
    expect(query('has:comment').hits.map((hit) => hit.entityId)).toEqual(['example'])
    expect(query('has:comment unrelated').hits).toEqual([])
  })

  it('round-trips the exact kind, aliases and time window when saving and pinning', () => {
    const filters = { libraryKind: 'local_doc', includeAliases: false, timeRange: '7d' } as const
    const input = { scope: 'library', query: 'NVIDIA', name: 'My docs', filters, pinned: true } as const
    expect(saveSavedSearch(input, db, NOW).ok).toBe(true)
    expect(listSavedSearches(db)).toMatchObject([input])
    const [saved] = listSavedSearches(db)
    expect(parsePaletteRequest({ ...saved, ...saved?.filters })).toMatchObject({ scope: 'library', ...filters })
  })

  it('rejects a malformed or repeated operator instead of omitting it', () => {
    addDocument(db, 'present', 'NVIDIA')
    for (const filter of ['domain:', 'since:2h', 'platform:rss platform:local', 'tag:' + 'a'.repeat(41), 'unread:false']) {
      expect(query('英伟达 ' + filter)).toMatchObject({ hits: [], invalidLibraryFilters: true })
    }
    expect(query('英伟达 platform:local since:24h').hits).toHaveLength(1)
  })

  it('never broadens invalid filters or truncates a late condition', () => {
    for (const filters of [{ scope: 'invalid' }, { timeRange: 'unknown' }, { libraryKind: 'topic' }, { includeAliases: 'false' }]) {
      expect(() => query('英伟达', filters)).toThrow()
    }
    expect(() => query('word '.repeat(24) + 'tag:internal')).toThrow('too long')
    expect(() => query('a'.repeat(2001))).toThrow('too long')
    expect(parsePaletteRequest({ query: 'hello', includeAliases: true, libraryKind: 'saved' })).toEqual({
      query: 'hello', scope: 'all', timeRange: 'all', limit: undefined,
    })
  })
})
