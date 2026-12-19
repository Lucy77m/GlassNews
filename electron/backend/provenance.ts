import type { DatabaseSync } from 'node:sqlite'
import type { TimeBasis } from '../../src/contracts/glassnews'
import type {
  ProvenanceKind,
  ProvenanceTimelineEntry,
  ReprintGroupSummary,
  RumorEvidenceQuote,
  RumorSignal,
  RumorState,
  SourceProvenanceRecord,
  TopicProvenancePacket,
  VerifiableQuoteItem,
} from '../../src/contracts/provenance'
import {
  cleanForReprintCompare,
  computeSimHash64,
  computeTopicProvenanceRecords,
  extractCitedAttribution,
  extractHostDomain,
  extractShingles,
  hammingDistance64,
  isPrimaryOfficialDomain,
  RUMOR_NEUTRAL_DISCLAIMER,
  shingleJaccard,
  type ProvenanceSourceInput,
} from '../../src/core/provenance-pure'
import { diffRevisionPair, type RevisionInput } from './report-diff'

export {
  cleanForReprintCompare,
  computeSimHash64,
  computeTopicProvenanceRecords,
  extractCitedAttribution,
  extractHostDomain,
  extractShingles,
  hammingDistance64,
  isPrimaryOfficialDomain,
  RUMOR_NEUTRAL_DISCLAIMER,
  shingleJaccard,
  type ProvenanceSourceInput,
}

/** 将某事件的溯源记录幂等写入 SQLite `source_provenance`。 */
export function saveSourceProvenanceRecords(db: DatabaseSync, records: SourceProvenanceRecord[]): void {
  if (records.length === 0) return
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO source_provenance (
      source_id, shingle_sig, reprint_group_key, is_reprint, provenance_kind,
      cited_outlet, cited_domain, rumor_signal, rumor_snippet, computed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  for (const r of records) {
    stmt.run(
      r.sourceId,
      r.shingleSig,
      r.reprintGroupKey,
      r.isReprint ? 1 : 0,
      r.provenanceKind,
      r.citedOutlet ?? null,
      r.citedDomain ?? null,
      r.rumorSignal,
      r.rumorSnippet ?? null,
      r.computedAt,
    )
  }
}

/** 读取单事件完整溯源证据包（服务桌面端精读/多源折叠 + R18 MCP `get_topic_provenance` + R19 创作流）。 */
export function buildTopicProvenancePacket(db: DatabaseSync, topicId: string): TopicProvenancePacket | null {
  const topicRow = db.prepare(
    'SELECT id, headline, category, updated_at FROM topics WHERE id = ?',
  ).get(topicId) as Record<string, unknown> | undefined
  if (!topicRow) return null

  const excludedRows = db.prepare(
    'SELECT source_id FROM evidence_exclusions WHERE topic_id = ?',
  ).all(topicId) as Array<Record<string, unknown>>
  const excludedSet = new Set(excludedRows.map((r) => String(r.source_id)))

  const sourceRows = db.prepare(`
    SELECT s.id, s.url, s.platform, s.region, s.source_label, s.title, s.excerpt,
           s.published_at, s.captured_at, s.time_basis, s.article_cached,
           p.shingle_sig, p.reprint_group_key, p.is_reprint, p.provenance_kind,
           p.cited_outlet, p.cited_domain, p.rumor_signal, p.rumor_snippet
    FROM topic_sources ts
    JOIN sources s ON s.id = ts.source_id
    LEFT JOIN source_provenance p ON p.source_id = s.id
    WHERE ts.topic_id = ?
    ORDER BY COALESCE(s.published_at, s.captured_at) ASC, s.id ASC
  `).all(topicId) as Array<Record<string, unknown>>

  const timeline: ProvenanceTimelineEntry[] = []
  const groupMembers = new Map<string, { repId: string; members: string[] }>()
  let reprintCollapsedCount = 0

  for (const row of sourceRows) {
    const sourceId = String(row.id)
    if (excludedSet.has(sourceId)) continue
    const isReprint = Number(row.is_reprint ?? 0) === 1
    if (isReprint) reprintCollapsedCount += 1
    const groupKey = String(row.reprint_group_key ?? `${topicId}:single:${sourceId}`)
    const entry = groupMembers.get(groupKey) ?? { repId: sourceId, members: [] }
    if (!isReprint) entry.repId = sourceId
    entry.members.push(sourceId)
    groupMembers.set(groupKey, entry)

    const timeBasis = (String(row.time_basis ?? 'unknown') as TimeBasis)
    const trusted = timeBasis === 'source-published' || timeBasis === 'source-updated'
    timeline.push({
      sourceId,
      platform: String(row.platform ?? ''),
      sourceLabel: String(row.source_label ?? row.platform ?? ''),
      region: String(row.region ?? 'cn'),
      title: String(row.title ?? ''),
      url: String(row.url ?? ''),
      observedAt: String(row.captured_at ?? row.published_at ?? ''),
      publishedAt: trusted && row.published_at ? String(row.published_at) : undefined,
      timeBasis,
      provenanceKind: (String(row.provenance_kind ?? 'unknown') as ProvenanceKind),
      isReprint,
      reprintGroupKey: groupKey,
      citedOutlet: row.cited_outlet ? String(row.cited_outlet) : undefined,
      citedDomain: row.cited_domain ? String(row.cited_domain) : undefined,
      rumorSignal: (String(row.rumor_signal ?? 'none') as RumorSignal),
    })
  }

  const reprintGroups: ReprintGroupSummary[] = [...groupMembers.entries()].map(([key, g]) => ({
    reprintGroupKey: key,
    representativeSourceId: g.repId,
    reprintCount: Math.max(0, g.members.length - 1),
    memberSourceIds: g.members,
  }))

  const primaryClues = timeline.filter(
    (t) => !t.isReprint && (t.provenanceKind === 'primary_clue' || t.provenanceKind === 'earliest_observed'),
  )

  // Q8 第一优先：可引用关键数字/日期/状态差异原句 + 多方观点原句对比
  const revRows = db.prepare(`
    SELECT r.id, r.topic_id, r.source_id, r.observed_at, r.title, r.excerpt, r.url, r.published_at, r.time_basis,
           COALESCE(s.source_label, s.platform) AS label
    FROM report_revisions r
    JOIN sources s ON s.id = r.source_id
    WHERE r.topic_id = ?
    ORDER BY r.observed_at ASC, r.id ASC
    LIMIT 60
  `).all(topicId) as Array<Record<string, unknown>>

  const revs: RevisionInput[] = revRows
    .filter((r) => !excludedSet.has(String(r.source_id)))
    .map((r) => ({
      id: Number(r.id),
      topicId: String(r.topic_id),
      sourceId: String(r.source_id),
      label: String(r.label ?? ''),
      observedAt: String(r.observed_at ?? ''),
      title: String(r.title ?? ''),
      excerpt: String(r.excerpt ?? ''),
      url: String(r.url ?? ''),
      publishedAt: r.published_at ? String(r.published_at) : undefined,
      timeBasis: (String(r.time_basis ?? 'unknown') as TimeBasis),
    }))

  const verifiableDifferences: VerifiableQuoteItem[] = []
  const seenDiffKeys = new Set<string>()
  for (let i = 0; i < revs.length; i += 1) {
    for (let j = i + 1; j < revs.length; j += 1) {
      const diffs = diffRevisionPair(revs[i], revs[j])
      for (const d of diffs) {
        const dedupe = `${d.kind}|${d.key}|${d.beforeValue}|${d.afterValue}`
        if (seenDiffKeys.has(dedupe)) continue
        seenDiffKeys.add(dedupe)
        verifiableDifferences.push({
          kind: d.kind,
          key: d.key,
          beforeValue: d.beforeValue,
          afterValue: d.afterValue,
          beforeSnippet: d.beforeSnippet,
          afterSnippet: d.afterSnippet,
          beforeUrl: revs[i].url,
          afterUrl: revs[j].url,
          beforeLabel: revs[i].label,
          afterLabel: revs[j].label,
        })
      }
      if (verifiableDifferences.length >= 12) break
    }
    if (verifiableDifferences.length >= 12) break
  }

  const multiPerspectiveQuotes: VerifiableQuoteItem[] = timeline
    .filter((t) => !t.isReprint)
    .slice(0, 8)
    .map((t) => ({
      kind: 'perspective',
      key: `${t.region}:${t.platform}`,
      region: t.region,
      quote: t.title,
      url: t.url,
      label: t.sourceLabel,
    }))

  // Q8 第二优先：传闻->实锤/辟谣状态与双向证据
  const rumorRow = db.prepare('SELECT * FROM topic_rumor_state WHERE topic_id = ?').get(topicId) as Record<string, unknown> | undefined
  const findQuote = (srcId: unknown, snippet: unknown): RumorEvidenceQuote | undefined => {
    if (!srcId) return undefined
    const sid = String(srcId)
    if (excludedSet.has(sid)) return undefined
    const matched = timeline.find((t) => t.sourceId === sid)
    if (!matched) return undefined
    return {
      sourceId: sid,
      label: matched.sourceLabel,
      platform: matched.platform,
      url: matched.url,
      title: matched.title,
      snippet: String(snippet ?? matched.title),
      observedAt: matched.observedAt,
      publishedAt: matched.publishedAt,
      timeBasis: matched.timeBasis,
    }
  }

  const autoState = (String(rumorRow?.auto_state ?? 'none') as RumorState)
  const userOverrideState = rumorRow?.user_override_state ? (String(rumorRow.user_override_state) as RumorState) : undefined
  const beforeEvidence = findQuote(rumorRow?.before_source_id, rumorRow?.before_snippet)
  const afterEvidence = findQuote(rumorRow?.after_source_id, rumorRow?.after_snippet)
  // 若自动判定为 confirmed/debunked 但任一侧证据已被用户排除，自动退回 unverified
  const resolvedAutoState: RumorState =
    (autoState === 'confirmed' || autoState === 'debunked') && (!beforeEvidence || !afterEvidence)
      ? 'unverified'
      : autoState
  const effectiveState = userOverrideState ?? resolvedAutoState

  return {
    topicId,
    headline: String(topicRow.headline ?? ''),
    category: String(topicRow.category ?? 'hot'),
    updatedAt: String(topicRow.updated_at ?? ''),
    primaryAndTimeline: {
      independentSourceCount: groupMembers.size,
      totalSourceCount: timeline.length,
      reprintCollapsedCount,
      primaryClues,
      reprintGroups,
      timeline,
    },
    verifiableQuotesAndContrast: {
      verifiableDifferences,
      multiPerspectiveQuotes,
    },
    rumorVerification: {
      rumorDomain: (String(rumorRow?.rumor_domain ?? 'general') as TopicProvenancePacket['rumorVerification']['rumorDomain']),
      autoState: resolvedAutoState,
      effectiveState,
      userOverrideState,
      userOverrideNote: rumorRow?.user_override_note ? String(rumorRow.user_override_note) : undefined,
      transitionedAt: rumorRow?.transitioned_at ? String(rumorRow.transitioned_at) : undefined,
      beforeEvidence,
      afterEvidence,
    },
    coverageMeta: {
      excludedSourceIds: [...excludedSet],
      generatedAt: new Date().toISOString(),
      disclaimer: RUMOR_NEUTRAL_DISCLAIMER,
    },
  }
}
