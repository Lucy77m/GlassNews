import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DatabaseSync } from 'node:sqlite'
import type { ArticleBlock } from '../../src/contracts/backend'
import type { LibraryMatch } from '../../src/contracts/library-match'
import { getLocalDoc, listLocalDocs } from '../../electron/backend/local-doc-importer'
import { searchLibrary } from '../../electron/backend/library-search'
import { findMatchesInBlocks } from '../../src/lib/highlight-anchor'
import {
  passageTargetToFindIntent,
  selectBodyFindTerm,
} from '../../src/lib/library-passage-jump'
import {
  consumePendingLocalDocTarget,
  peekPendingLocalDocTarget,
  requestOpenLocalDoc,
} from '../../src/lib/watchlist-intent'
import { addDocument, libraryDb } from './library-fixtures'

vi.mock('electron', () => ({ app: { getPath: () => '.' } }))

let db: DatabaseSync
beforeEach(() => { db = libraryDb() })
afterEach(() => {
  db.close()
  consumePendingLocalDocTarget()
})

describe('R36 W4 · body passage selection and word-boundary find', () => {
  it('only triggers in-document find for body hits, preferring literal over alias while returning actual body spelling', () => {
    expect(selectBodyFindTerm(undefined)).toBeUndefined()
    expect(selectBodyFindTerm([])).toBeUndefined()

    const nonBodyOnly: LibraryMatch[] = [
      { field: 'title', query: '英伟达', term: 'NVIDIA', viaAlias: true },
      { field: 'author', query: '黄仁勋', term: 'Jensen Huang', viaAlias: true },
      { field: 'filename', query: 'report', term: 'report', viaAlias: false },
      { field: 'tag', query: 'AI', term: 'AI', viaAlias: false },
      { field: 'note', query: '算力', term: '算力', viaAlias: false },
    ]
    expect(selectBodyFindTerm(nonBodyOnly)).toBeUndefined()

    const aliasBodyOnly: LibraryMatch[] = [
      { field: 'title', query: '英伟达', term: '英伟达', viaAlias: false },
      { field: 'body', query: '英伟达', term: 'NVIDIA', viaAlias: true },
    ]
    expect(selectBodyFindTerm(aliasBodyOnly)).toBe('NVIDIA')

    const literalAndAliasBody: LibraryMatch[] = [
      { field: 'body', query: '英伟达', term: 'NVIDIA', viaAlias: true },
      { field: 'body', query: '互连方案', term: '互连方案', viaAlias: false },
    ]
    expect(selectBodyFindTerm(literalAndAliasBody)).toBe('互连方案')
  })

  it('builds a boundary-aware find intent only when a non-empty find term is present', () => {
    expect(passageTargetToFindIntent(null)).toBeNull()
    expect(passageTargetToFindIntent({ docId: 'doc-1', requestId: 1 })).toBeNull()
    expect(passageTargetToFindIntent({ docId: 'doc-1', findTerm: '   ', requestId: 1 })).toBeNull()
    expect(
      passageTargetToFindIntent({ docId: 'doc-1', findTerm: ' NVIDIA ', requestId: 4 }),
    ).toEqual({ query: 'NVIDIA', requestId: 4, matchBoundary: true })
  })

  it('respects ASCII word boundaries when matchBoundary is set while keeping default Ctrl+F substring behavior', () => {
    const blocks: ArticleBlock[] = [
      { type: 'paragraph', text: 'Opening mentions notNVIDIA and NVIDIA2 inside larger identifiers.' },
      { type: 'paragraph', text: 'Filler '.repeat(25_000) + 'Late section cites NVIDIA and GPT-4o clearly.' },
      { type: 'list', ordered: false, items: ['ignore myGPT-4o', 'list mentions NVIDIA &amp; 英伟达'] },
    ]

    const defaultMatches = findMatchesInBlocks(blocks, 'NVIDIA')
    expect(defaultMatches.map((m) => m.blockIndex)).toEqual([0, 0, 1, 2])

    const boundaryMatches = findMatchesInBlocks(blocks, 'NVIDIA', { matchBoundary: true })
    expect(boundaryMatches.map((m) => [m.blockIndex, m.listItemIndex])).toEqual([
      [1, undefined],
      [2, 1],
    ])

    const gptMatches = findMatchesInBlocks(blocks, 'GPT-4o', { matchBoundary: true })
    expect(gptMatches.map((m) => m.blockIndex)).toEqual([1])

    const cnMatches = findMatchesInBlocks(blocks, '英伟达', { matchBoundary: true })
    expect(cnMatches.map((m) => [m.blockIndex, m.listItemIndex])).toEqual([[2, 1]])
  })

  it('tracks monotonic request IDs for repeated opens of the same document', () => {
    requestOpenLocalDoc('local-doc://doc-a', { findTerm: 'NVIDIA' })
    const first = peekPendingLocalDocTarget()
    expect(first?.docId).toBe('doc-a')
    expect(first?.findTerm).toBe('NVIDIA')
    expect(consumePendingLocalDocTarget()).toEqual(first)

    requestOpenLocalDoc('doc-a', { findTerm: 'CUDA' })
    const second = consumePendingLocalDocTarget()
    expect(second?.docId).toBe('doc-a')
    expect(second?.findTerm).toBe('CUDA')
    expect((second?.requestId ?? 0) > (first?.requestId ?? 0)).toBe(true)

    requestOpenLocalDoc('doc-a')
    const third = consumePendingLocalDocTarget()
    expect(third?.docId).toBe('doc-a')
    expect(third?.findTerm).toBeUndefined()
    expect((third?.requestId ?? 0) > (second?.requestId ?? 0)).toBe(true)
  })
})

describe('R36 W4 · opening local documents older than the 200-item rail batch', () => {
  it('retrieves and opens the 205th oldest local document by ID and returns null for missing IDs', () => {
    addDocument(db, 'oldest-doc', '早期归档\n\nNVIDIA 第一代样本在最旧归档中。', '最旧归档', '2020-01-01T00:00:00.000Z')

    for (let i = 1; i <= 204; i += 1) {
      const id = `recent-${String(i).padStart(3, '0')}`
      const stamp = new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString()
      addDocument(db, id, `常规文档正文 ${i}`, `常规文档 ${i}`, stamp)
    }

    const firstBatch = listLocalDocs(db)
    expect(firstBatch).toHaveLength(200)
    expect(firstBatch.some((doc) => doc.id === 'oldest-doc')).toBe(false)

    const page = searchLibrary(db, { mode: 'search', tokens: ['英伟达', '第一代样本'], limit: 10 })
    expect(page.hits.map((hit) => hit.id)).toEqual(['oldest-doc'])
    expect(selectBodyFindTerm(page.hits[0]?.matches)).toBe('第一代样本')

    const loaded = getLocalDoc('oldest-doc', db)
    expect(loaded?.id).toBe('oldest-doc')
    expect(loaded?.plainText).toContain('NVIDIA 第一代样本在最旧归档中。')
    expect(getLocalDoc('removed-or-missing', db)).toBeNull()
  })
})
