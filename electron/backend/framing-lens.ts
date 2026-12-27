import type { DatabaseSync } from 'node:sqlite'
import type { TimeBasis } from '../../src/contracts/glassnews'
import type { ProvenanceKind } from '../../src/contracts/provenance'
import type { FramingLensResult } from '../../src/contracts/r34'
import {
  computeFramingLensFromSources,
  type FramingRawSource,
} from '../../src/lib/framing-lens-pure'

export { computeFramingLensFromSources, type FramingRawSource }

export function buildTopicFramingLens(
  db: DatabaseSync,
  topicId: string,
  options: { collapseReprints?: boolean; now?: string } = {},
): FramingLensResult | null {
  const cleanId = String(topicId ?? '').trim()
  if (!cleanId) return null
  const topic = db
    .prepare('SELECT id, headline FROM topics WHERE id = ?')
    .get(cleanId) as { id?: string; headline?: string } | undefined
  if (!topic?.id) return null

  const excludedRows = db
    .prepare('SELECT source_id FROM evidence_exclusions WHERE topic_id = ?')
    .all(cleanId) as Array<{ source_id?: string }>
  const excludedSet = new Set(excludedRows.map((r) => String(r.source_id ?? '')))

  const sourceRows = db
    .prepare(
      `
      SELECT s.id, s.url, s.platform, s.region, s.source_label, s.title, s.excerpt,
             s.published_at, s.captured_at, s.time_basis,
             p.reprint_group_key, p.is_reprint, p.provenance_kind
      FROM topic_sources ts
      JOIN sources s ON s.id = ts.source_id
      LEFT JOIN source_provenance p ON p.source_id = s.id
      WHERE ts.topic_id = ?
      ORDER BY COALESCE(s.published_at, s.captured_at) ASC, s.id ASC
    `,
    )
    .all(cleanId) as Array<Record<string, unknown>>

  const sources: FramingRawSource[] = []
  for (const row of sourceRows) {
    const id = String(row.id ?? '')
    if (!id || excludedSet.has(id)) continue
    const hasProv = row.reprint_group_key !== null && row.reprint_group_key !== undefined
    sources.push({
      id,
      url: String(row.url ?? ''),
      platform: String(row.platform ?? ''),
      region: String(row.region ?? 'cn'),
      sourceLabel: String(row.source_label ?? row.platform ?? ''),
      title: String(row.title ?? ''),
      excerpt: String(row.excerpt ?? ''),
      publishedAt: row.published_at ? String(row.published_at) : undefined,
      capturedAt: String(row.captured_at ?? row.published_at ?? ''),
      timeBasis: String(row.time_basis ?? 'unknown') as TimeBasis,
      ...(hasProv
        ? {
            reprintGroupKey: String(row.reprint_group_key),
            isReprint: Number(row.is_reprint ?? 0) === 1,
            provenanceKind: String(row.provenance_kind ?? 'unknown') as ProvenanceKind,
          }
        : {}),
    })
  }

  return computeFramingLensFromSources({
    topicId: cleanId,
    headline: String(topic.headline ?? ''),
    sources,
    collapseReprints: options.collapseReprints,
    generatedAt: options.now,
  })
}
