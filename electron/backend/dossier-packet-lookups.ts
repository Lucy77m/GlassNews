import type { DatabaseSync } from 'node:sqlite'
import type { DossierItem } from '../../src/contracts/dossier'
import type { TopicProvenancePacket } from '../../src/contracts/provenance'
import { buildTopicProvenancePacket } from './provenance'

type EvidenceRow = Record<string, unknown>
const SOURCE_FIELDS = 'id, excerpt, author_handle, platform, source_label, region, title, url, published_at, captured_at, time_basis'
const BY_SOURCE_ID = 'SELECT ' + SOURCE_FIELDS + ' FROM sources WHERE id IN (SELECT value FROM json_each(?))'
const BY_SOURCE_URL = 'SELECT ' + SOURCE_FIELDS + ' FROM sources WHERE url IN (SELECT value FROM json_each(?)) ORDER BY rowid'
const BY_HIGHLIGHT_ID =
  'SELECT id, article_url, article_title, quote_text, note, color, source_label, created_at FROM article_highlights WHERE id IN (SELECT value FROM json_each(?))'

function lookupRows(db: DatabaseSync, sql: string, values: Set<string>): EvidenceRow[] {
  if (!values.size) return []
  // A single bound JSON array avoids expanding SQL or SQLite's parameter limit for large dossiers.
  return db.prepare(sql).all(JSON.stringify([...values]))
}

export function prefetchDossierPacketLookups(db: DatabaseSync, items: readonly DossierItem[]) {
  const topics = new Map<string, TopicProvenancePacket | null>()
  const sourceIds = new Set<string>()
  const highlightIds = new Set<string>()
  for (const item of items) {
    if (item.itemKind === 'topic' && !topics.has(item.entityId)) {
      const packet = buildTopicProvenancePacket(db, item.entityId)
      topics.set(item.entityId, packet)
      for (const entry of packet?.primaryAndTimeline.timeline ?? []) {
        if (!entry.isReprint) sourceIds.add(entry.sourceId)
      }
    }
    if (item.itemKind === 'saved') sourceIds.add(item.entityId)
    if (item.itemKind === 'highlight') highlightIds.add(item.entityId)
  }
  const sourcesById = new Map(lookupRows(db, BY_SOURCE_ID, sourceIds).map((row) => [String(row.id), row]))
  const highlightsById = new Map(lookupRows(db, BY_HIGHLIGHT_ID, highlightIds).map((row) => [String(row.id), row]))
  const urlFallbacks = new Set<string>()
  for (const item of items) {
    if (item.itemKind === 'saved' && item.url && !sourcesById.has(item.entityId)) urlFallbacks.add(item.url)
  }
  const sourcesByUrl = new Map<string, EvidenceRow>()
  for (const row of lookupRows(db, BY_SOURCE_URL, urlFallbacks)) {
    const url = String(row.url)
    // A fallback takes the first stored row, just as the old single-result lookup did.
    if (!sourcesByUrl.has(url)) sourcesByUrl.set(url, row)
  }
  return { topics, sourcesById, sourcesByUrl, highlightsById }
}
