import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { migrateDatabase } from '../../electron/backend/database'
import { prefetchDossierPacketLookups } from '../../electron/backend/dossier-packet-lookups'
import { addDossierItem, buildDossierPacket, createDossier } from '../../electron/backend/dossier-store'
import type { DossierItem } from '@/contracts/dossier'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))
const ROOT = 'https://example.invalid'
const NOW = '2026-12-21T09:00:00.000Z'

function sourceSeed(db: DatabaseSync) {
  return db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, author_handle, published_at, captured_at,
                        content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES (?, ?, 'rss', 'global', ?, ?, ?, ?, ?, ?, '{}', 'neutral', ?, 'Test newsroom')`)
}

it('batch-prefetches exact IDs, then URL fallbacks and highlights without changing dossier evidence', () => {
  const db = new DatabaseSync(':memory:')
  try {
    migrateDatabase(db)
    const insert = sourceSeed(db)
    const addSource = (id: string, path: string, timeBasis = 'source-published') =>
      insert.run(id, ROOT + '/' + path, 'Title ' + id, 'Excerpt ' + id, 'Author ' + id, NOW, NOW, 'hash-' + id, timeBasis)
    addSource('topic-src', 'topic')
    addSource('saved-src', 'saved')
    addSource('fallback-first', 'fallback', 'unknown')
    addSource('fallback-second', 'fallback')
    db.prepare(`INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index,
      temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES ('t1', 'Local sample', 'Local summary', '[]', 'tech', 2, 0, '', '[]', ?)`).run(NOW)
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('t1', 'topic-src')
    db.prepare(`INSERT INTO article_highlights(id, article_url, normalized_url, article_title, block_index,
      start_offset, end_offset, quote_text, note, color, created_at, updated_at)
      VALUES ('hl1', ?, ?, 'Highlighted passage', 1, 1, 6, 'Real quote from fixture', 'Original note', 'jade', ?, ?)`)
      .run(ROOT + '/highlight', ROOT + '/highlight', NOW, NOW)

    const dossier = createDossier(db, { title: 'Local verification packet', targetPlatform: 'research' })
    addDossierItem(db, dossier.id, { itemKind: 'topic', entityId: 't1', title: 'Topic evidence' })
    addDossierItem(db, dossier.id, { itemKind: 'saved', entityId: 'saved-src', title: 'ID takes precedence', url: ROOT + '/fallback' })
    addDossierItem(db, dossier.id, { itemKind: 'saved', entityId: 'not-in-sources-yet', title: 'URL fallback', url: ROOT + '/fallback' })
    addDossierItem(db, dossier.id, { itemKind: 'saved', entityId: 'still-local', title: 'Offline saved', url: ROOT + '/retained', excerpt: 'Keep stored preview' })
    addDossierItem(db, dossier.id, { itemKind: 'highlight', entityId: 'hl1', title: 'Old highlight', userNote: 'Updated dossier note' })
    addDossierItem(db, dossier.id, { itemKind: 'highlight', entityId: 'local-unlinked-hl', title: 'Local excerpt', excerpt: 'Pending source link', userNote: 'Keep note' })
    addDossierItem(db, dossier.id, { itemKind: 'note', entityId: 'personal-note', title: 'Own memo', userNote: 'Keep local-only context' })

    const sql = vi.spyOn(db, 'prepare')
    const packet = buildDossierPacket(db, dossier.id)!
    const prepared = sql.mock.calls.map(([query]) => query)
    const evidenceReads = prepared.filter((query) => /author_handle.*FROM sources WHERE/.test(query) || /FROM article_highlights WHERE/.test(query))
    expect(evidenceReads).toHaveLength(3)
    expect(evidenceReads.every((query) => query.includes('json_each(?)'))).toBe(true)
    expect(packet.sources.map((src) => src.sourceId)).not.toContain('fallback-second')
    expect(packet.sources).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceId: 'topic-src', excerpt: 'Excerpt topic-src', authorHandle: 'Author topic-src', publishedAt: NOW }),
      expect.objectContaining({ sourceId: 'saved-src', url: ROOT + '/saved', title: 'Title saved-src' }),
      expect.objectContaining({ sourceId: 'fallback-first', timeBasis: 'unknown', publishedAt: undefined, authorHandle: 'Author fallback-first' }),
      expect.objectContaining({ sourceId: 'still-local', platform: 'saved', timeBasis: 'unknown', excerpt: 'Keep stored preview' }),
    ]))
    expect(packet.sources.map((src) => src.refIndex)).toEqual(packet.sources.map((_, index) => index + 1))
    expect(packet.highlights).toEqual([
      expect.objectContaining({ id: 'hl1', quoteText: 'Real quote from fixture', note: 'Updated dossier note', color: 'jade' }),
      expect.objectContaining({ id: 'local-unlinked-hl', quoteText: 'Pending source link', note: 'Keep note', color: 'amber' }),
    ])
    expect(packet.notes).toEqual([expect.objectContaining({ title: 'Own memo', content: 'Keep local-only context' })])
  } finally {
    vi.restoreAllMocks()
    db.close()
  }
})

it('uses one bound source lookup for a dossier whose valid IDs exceed a typical SQLite placeholder budget', () => {
  const db = new DatabaseSync(':memory:')
  try {
    migrateDatabase(db)
    const rows = Array.from({ length: 1_050 }, (_, index): DossierItem => ({
      id: 'item-' + index, dossierId: 'fixture-dossier', itemKind: 'saved', entityId: 'source-' + index,
      title: 'Fixture title', url: ROOT + '/' + index, excerpt: '', userNote: '', sortOrder: index, addedAt: NOW,
    }))
    const insert = sourceSeed(db)
    db.exec('BEGIN')
    for (const item of rows) {
      insert.run(item.entityId, item.url!, item.title, 'Fixture excerpt', 'Fixture author', NOW, NOW, 'hash-' + item.entityId, 'source-published')
    }
    db.exec('COMMIT')
    const sql = vi.spyOn(db, 'prepare')
    const result = prefetchDossierPacketLookups(db, rows)
    expect(sql).toHaveBeenCalledOnce()
    expect(result.sourcesById.size).toBe(1_050)
    expect(result.sourcesByUrl.size).toBe(0)
    expect(result.sourcesById.get('source-1049')).toMatchObject({ excerpt: 'Fixture excerpt', author_handle: 'Fixture author' })
  } finally {
    vi.restoreAllMocks()
    db.close()
  }
})
