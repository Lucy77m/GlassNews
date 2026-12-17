import { randomUUID } from 'node:crypto'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import type { TimeBasis } from '../../src/contracts/glassnews'
import type { ProvenanceKind, RumorSignal, VerifiableQuoteItem } from '../../src/contracts/provenance'
import type {
  AddDossierItemInput,
  CreateDossierInput,
  DossierDraftMode,
  DossierDraftRecord,
  DossierDraftStatus,
  DossierEvidencePacket,
  DossierItem,
  DossierItemKind,
  DossierListFilter,
  DossierPacketHighlight,
  DossierPacketNote,
  DossierPacketRumorSummary,
  DossierPacketSource,
  DossierPlatform,
  DossierStatus,
  DossierSummary,
  TopicDossier,
  UpdateDossierInput,
} from '../../src/contracts/dossier'
import { buildTopicProvenancePacket, RUMOR_NEUTRAL_DISCLAIMER } from './provenance'
import { canonicalizeReferenceUrl } from './clustering'

const VALID_PLATFORMS = new Set<DossierPlatform>(['wechat', 'bilibili', 'xiaohongshu', 'research'])
const VALID_STATUSES = new Set<DossierStatus>(['inbox', 'researching', 'drafting', 'published'])
const VALID_ITEM_KINDS = new Set<DossierItemKind>(['topic', 'saved', 'highlight', 'note'])

function safeParseTags(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return Array.from(
      new Set(
        parsed
          .map((item) => (typeof item === 'string' ? item.trim().slice(0, 32) : ''))
          .filter(Boolean),
      ),
    ).slice(0, 20)
  } catch {
    return []
  }
}

function sanitizeTags(tags?: string[]): string[] {
  if (!Array.isArray(tags)) return []
  return Array.from(
    new Set(
      tags
        .map((item) => (typeof item === 'string' ? item.trim().slice(0, 32) : ''))
        .filter(Boolean),
    ),
  ).slice(0, 20)
}

function normalizePlatform(raw: unknown): DossierPlatform {
  return typeof raw === 'string' && VALID_PLATFORMS.has(raw as DossierPlatform)
    ? (raw as DossierPlatform)
    : 'wechat'
}

function normalizeStatus(raw: unknown): DossierStatus {
  return typeof raw === 'string' && VALID_STATUSES.has(raw as DossierStatus)
    ? (raw as DossierStatus)
    : 'inbox'
}

function normalizeItemKind(raw: unknown): DossierItemKind {
  return typeof raw === 'string' && VALID_ITEM_KINDS.has(raw as DossierItemKind)
    ? (raw as DossierItemKind)
    : 'note'
}

function mapDossierRow(row: Record<string, unknown>): TopicDossier {
  return {
    id: String(row.id ?? ''),
    title: String(row.title ?? ''),
    angleNote: String(row.angle_note ?? ''),
    targetPlatform: normalizePlatform(row.target_platform),
    status: normalizeStatus(row.status),
    tags: safeParseTags(row.tags_json),
    draftMarkdown: String(row.draft_markdown ?? ''),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  }
}

function mapItemRow(row: Record<string, unknown>): DossierItem {
  return {
    id: String(row.id ?? ''),
    dossierId: String(row.dossier_id ?? ''),
    itemKind: normalizeItemKind(row.item_kind),
    entityId: String(row.entity_id ?? ''),
    title: String(row.title ?? ''),
    url: row.url ? String(row.url) : undefined,
    excerpt: String(row.excerpt ?? ''),
    userNote: String(row.user_note ?? ''),
    sortOrder: Number(row.sort_order ?? 0),
    addedAt: String(row.added_at ?? ''),
  }
}

function mapDraftRow(row: Record<string, unknown>): DossierDraftRecord {
  return {
    id: String(row.id ?? ''),
    dossierId: String(row.dossier_id ?? ''),
    mode: (String(row.mode ?? 'ai_outline') === 'ai_fact_check' ? 'ai_fact_check' : 'ai_outline') as DossierDraftMode,
    targetPlatform: normalizePlatform(row.target_platform),
    providerId: String(row.provider_id ?? ''),
    providerKind: String(row.provider_kind ?? ''),
    model: String(row.model ?? ''),
    status: String(row.status ?? 'failed') as DossierDraftStatus,
    tokenBudget: Number(row.token_budget ?? 0),
    tokensUsed: Number(row.tokens_used ?? 0),
    usageEstimated: Number(row.usage_estimated ?? 0) === 1,
    payloadJson: row.payload_json ? String(row.payload_json) : undefined,
    errorCode: row.error_code ? String(row.error_code) : undefined,
    errorMessage: row.error_message ? String(row.error_message) : undefined,
    startedAt: String(row.started_at ?? ''),
    completedAt: row.completed_at ? String(row.completed_at) : undefined,
    durationMs: typeof row.duration_ms === 'number' ? row.duration_ms : undefined,
  }
}

export function listDossiers(db: DatabaseSync, filter: DossierListFilter = {}): DossierSummary[] {
  const where: string[] = []
  const params: SQLInputValue[] = []

  if (filter.status && filter.status !== 'all') {
    where.push('d.status = ?')
    params.push(filter.status)
  }
  if (filter.targetPlatform && filter.targetPlatform !== 'all') {
    where.push('d.target_platform = ?')
    params.push(filter.targetPlatform)
  }
  if (filter.query && filter.query.trim()) {
    const like = `%${filter.query.trim().toLowerCase()}%`
    where.push('(LOWER(d.title) LIKE ? OR LOWER(d.angle_note) LIKE ? OR LOWER(d.tags_json) LIKE ?)')
    params.push(like, like, like)
  }

  const limit = Math.max(1, Math.min(200, Math.floor(filter.limit ?? 100)))
  params.push(limit)

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
  const rows = db
    .prepare(
      `SELECT d.*,
              COUNT(DISTINCT i.id) AS item_count,
              SUM(CASE WHEN i.item_kind = 'topic' THEN 1 ELSE 0 END) AS topic_count,
              SUM(CASE WHEN i.item_kind = 'saved' THEN 1 ELSE 0 END) AS saved_count,
              SUM(CASE WHEN i.item_kind = 'highlight' THEN 1 ELSE 0 END) AS highlight_count,
              SUM(CASE WHEN i.item_kind = 'note' THEN 1 ELSE 0 END) AS note_count,
              (SELECT COUNT(*) FROM dossier_drafts dr WHERE dr.dossier_id = d.id) AS draft_count
       FROM topic_dossiers d
       LEFT JOIN dossier_items i ON i.dossier_id = d.id
       ${whereClause}
       GROUP BY d.id
       ORDER BY d.updated_at DESC
       LIMIT ?`,
    )
    .all(...params) as Array<Record<string, unknown>>

  return rows.map((row) => ({
    ...mapDossierRow(row),
    itemCount: Number(row.item_count ?? 0),
    topicCount: Number(row.topic_count ?? 0),
    savedCount: Number(row.saved_count ?? 0),
    highlightCount: Number(row.highlight_count ?? 0),
    noteCount: Number(row.note_count ?? 0),
    draftCount: Number(row.draft_count ?? 0),
  }))
}

export function getDossier(db: DatabaseSync, dossierId: string): TopicDossier | null {
  const row = db
    .prepare('SELECT * FROM topic_dossiers WHERE id = ?')
    .get(dossierId) as Record<string, unknown> | undefined
  return row ? mapDossierRow(row) : null
}

export function createDossier(db: DatabaseSync, input: CreateDossierInput): TopicDossier {
  const title = (input.title ?? '').trim().slice(0, 160)
  if (!title) {
    throw new Error('选题单标题不能为空')
  }
  const now = new Date().toISOString()
  const id = `dos_${randomUUID().replace(/-/g, '').slice(0, 12)}`
  const angleNote = (input.angleNote ?? '').trim().slice(0, 2000)
  const targetPlatform = normalizePlatform(input.targetPlatform)
  const status = normalizeStatus(input.status)
  const tags = sanitizeTags(input.tags)
  const draftMarkdown = typeof input.draftMarkdown === 'string' ? input.draftMarkdown : ''

  db.prepare(
    `INSERT INTO topic_dossiers (
       id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, title, angleNote, targetPlatform, status, JSON.stringify(tags), draftMarkdown, now, now)

  return {
    id,
    title,
    angleNote,
    targetPlatform,
    status,
    tags,
    draftMarkdown,
    createdAt: now,
    updatedAt: now,
  }
}

export function updateDossier(
  db: DatabaseSync,
  dossierId: string,
  patch: UpdateDossierInput,
): TopicDossier | null {
  const existing = getDossier(db, dossierId)
  if (!existing) return null

  const title =
    patch.title !== undefined ? patch.title.trim().slice(0, 160) || existing.title : existing.title
  const angleNote =
    patch.angleNote !== undefined ? patch.angleNote.trim().slice(0, 2000) : existing.angleNote
  const targetPlatform =
    patch.targetPlatform !== undefined
      ? normalizePlatform(patch.targetPlatform)
      : existing.targetPlatform
  const status = patch.status !== undefined ? normalizeStatus(patch.status) : existing.status
  const tags = patch.tags !== undefined ? sanitizeTags(patch.tags) : existing.tags
  const draftMarkdown =
    patch.draftMarkdown !== undefined ? patch.draftMarkdown : existing.draftMarkdown
  const updatedAt = new Date().toISOString()

  db.prepare(
    `UPDATE topic_dossiers
     SET title = ?, angle_note = ?, target_platform = ?, status = ?, tags_json = ?, draft_markdown = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    title,
    angleNote,
    targetPlatform,
    status,
    JSON.stringify(tags),
    draftMarkdown,
    updatedAt,
    dossierId,
  )

  return {
    ...existing,
    title,
    angleNote,
    targetPlatform,
    status,
    tags,
    draftMarkdown,
    updatedAt,
  }
}

export function deleteDossier(db: DatabaseSync, dossierId: string): boolean {
  const result = db.prepare('DELETE FROM topic_dossiers WHERE id = ?').run(dossierId)
  return Number(result.changes ?? 0) > 0
}

export function addDossierItem(
  db: DatabaseSync,
  dossierId: string,
  input: AddDossierItemInput,
): DossierItem {
  const dossier = getDossier(db, dossierId)
  if (!dossier) {
    throw new Error(`选题单不存在：${dossierId}`)
  }
  const itemKind = normalizeItemKind(input.itemKind)
  const entityId = (input.entityId ?? '').trim() || `note_${randomUUID().slice(0, 8)}`
  const title = (input.title ?? '').trim().slice(0, 240) || entityId
  const url = input.url?.trim() || null
  const excerpt = (input.excerpt ?? '').trim().slice(0, 2000)
  const userNote = (input.userNote ?? '').trim().slice(0, 2000)
  const now = new Date().toISOString()

  const existing = db
    .prepare(
      'SELECT * FROM dossier_items WHERE dossier_id = ? AND item_kind = ? AND entity_id = ?',
    )
    .get(dossierId, itemKind, entityId) as Record<string, unknown> | undefined

  if (existing) {
    if (userNote && userNote !== String(existing.user_note ?? '')) {
      db.prepare('UPDATE dossier_items SET user_note = ?, title = ?, excerpt = ? WHERE id = ?').run(
        userNote,
        title,
        excerpt || String(existing.excerpt ?? ''),
        String(existing.id),
      )
    }
    db.prepare('UPDATE topic_dossiers SET updated_at = ? WHERE id = ?').run(now, dossierId)
    const updated = db
      .prepare('SELECT * FROM dossier_items WHERE id = ?')
      .get(String(existing.id)) as Record<string, unknown>
    return mapItemRow(updated)
  }

  const maxSortRow = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_sort FROM dossier_items WHERE dossier_id = ?')
    .get(dossierId) as Record<string, unknown> | undefined
  const sortOrder = Number(maxSortRow?.max_sort ?? -1) + 1
  const id = `di_${randomUUID().replace(/-/g, '').slice(0, 12)}`

  db.prepare(
    `INSERT INTO dossier_items (
       id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, dossierId, itemKind, entityId, title, url, excerpt, userNote, sortOrder, now)

  db.prepare('UPDATE topic_dossiers SET updated_at = ? WHERE id = ?').run(now, dossierId)

  return {
    id,
    dossierId,
    itemKind,
    entityId,
    title,
    url: url ?? undefined,
    excerpt,
    userNote,
    sortOrder,
    addedAt: now,
  }
}

export function removeDossierItem(db: DatabaseSync, dossierId: string, itemId: string): boolean {
  const result = db
    .prepare('DELETE FROM dossier_items WHERE dossier_id = ? AND id = ?')
    .run(dossierId, itemId)
  if (Number(result.changes ?? 0) > 0) {
    db.prepare('UPDATE topic_dossiers SET updated_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      dossierId,
    )
    return true
  }
  return false
}

export function reorderDossierItems(
  db: DatabaseSync,
  dossierId: string,
  orderedItemIds: string[],
): DossierItem[] {
  const stmt = db.prepare(
    'UPDATE dossier_items SET sort_order = ? WHERE dossier_id = ? AND id = ?',
  )
  db.exec('BEGIN')
  try {
    orderedItemIds.forEach((itemId, index) => {
      stmt.run(index, dossierId, itemId)
    })
    db.prepare('UPDATE topic_dossiers SET updated_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      dossierId,
    )
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  const rows = db
    .prepare(
      'SELECT * FROM dossier_items WHERE dossier_id = ? ORDER BY sort_order ASC, added_at ASC',
    )
    .all(dossierId) as Array<Record<string, unknown>>
  return rows.map(mapItemRow)
}

export function updateDossierItemNote(
  db: DatabaseSync,
  dossierId: string,
  itemId: string,
  userNote: string,
): DossierItem | null {
  const trimmed = userNote.trim().slice(0, 2000)
  const result = db
    .prepare('UPDATE dossier_items SET user_note = ? WHERE dossier_id = ? AND id = ?')
    .run(trimmed, dossierId, itemId)
  if (Number(result.changes ?? 0) === 0) return null
  db.prepare('UPDATE topic_dossiers SET updated_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    dossierId,
  )
  const row = db
    .prepare('SELECT * FROM dossier_items WHERE id = ?')
    .get(itemId) as Record<string, unknown> | undefined
  return row ? mapItemRow(row) : null
}

export function listDossierDrafts(db: DatabaseSync, dossierId: string): DossierDraftRecord[] {
  const rows = db
    .prepare('SELECT * FROM dossier_drafts WHERE dossier_id = ? ORDER BY started_at DESC LIMIT 30')
    .all(dossierId) as Array<Record<string, unknown>>
  return rows.map(mapDraftRow)
}

function provenanceRank(kind: ProvenanceKind): number {
  switch (kind) {
    case 'primary_clue':
      return 0
    case 'earliest_observed':
      return 1
    case 'secondary_attribution':
      return 2
    case 'unknown':
      return 3
    case 'syndicated_reprint':
      return 4
  }
}

/**
 * 组装选题单脱敏证据包（DossierEvidencePacket），供桌面 UI、三平台导出、学术引用、零 AI 自检、可选 AI 与 MCP 共享。
 */
export function buildDossierPacket(
  db: DatabaseSync,
  dossierId: string,
): DossierEvidencePacket | null {
  const dossier = getDossier(db, dossierId)
  if (!dossier) return null

  const itemRows = db
    .prepare(
      'SELECT * FROM dossier_items WHERE dossier_id = ? ORDER BY sort_order ASC, added_at ASC',
    )
    .all(dossierId) as Array<Record<string, unknown>>
  const items = itemRows.map(mapItemRow)
  const drafts = listDossierDrafts(db, dossierId)

  return assembleEvidencePacket(db, dossier, items, drafts)
}

/**
 * 为单个议题按需构造临时只读证据包（供 MCP `build_creator_brief` 传 `topicId` 时使用）。
 */
export function buildDossierPacketForTopic(
  db: DatabaseSync,
  topicId: string,
  targetPlatform: DossierPlatform = 'wechat',
): DossierEvidencePacket | null {
  const topicRow = db
    .prepare('SELECT id, headline, neutral_summary, updated_at FROM topics WHERE id = ?')
    .get(topicId) as Record<string, unknown> | undefined
  if (!topicRow) return null

  const now = new Date().toISOString()
  const virtualDossier: TopicDossier = {
    id: `topic:${topicId}`,
    title: String(topicRow.headline ?? topicId),
    angleNote: String(topicRow.neutral_summary ?? ''),
    targetPlatform,
    status: 'researching',
    tags: [],
    draftMarkdown: '',
    createdAt: String(topicRow.updated_at ?? now),
    updatedAt: String(topicRow.updated_at ?? now),
  }
  const virtualItems: DossierItem[] = [
    {
      id: `virtual_${topicId}`,
      dossierId: virtualDossier.id,
      itemKind: 'topic',
      entityId: topicId,
      title: virtualDossier.title,
      excerpt: virtualDossier.angleNote,
      userNote: '',
      sortOrder: 0,
      addedAt: now,
    },
  ]

  return assembleEvidencePacket(db, virtualDossier, virtualItems, [])
}

function assembleEvidencePacket(
  db: DatabaseSync,
  dossier: TopicDossier,
  items: DossierItem[],
  drafts: DossierDraftRecord[],
): DossierEvidencePacket {
  const sourceByKey = new Map<string, Omit<DossierPacketSource, 'refIndex'>>()
  const verifiableDifferences: VerifiableQuoteItem[] = []
  const multiPerspectiveQuotes: VerifiableQuoteItem[] = []
  const highlights: DossierPacketHighlight[] = []
  const notes: DossierPacketNote[] = []
  const rumorAlerts: DossierPacketRumorSummary[] = []

  const seenDiffKeys = new Set<string>()
  const seenPerspectiveKeys = new Set<string>()
  const seenHighlightIds = new Set<string>()
  let reprintCollapsedCount = 0

  const sourceExtraStmt = db.prepare(
    'SELECT id, excerpt, author_handle, platform, source_label, region, title, url, published_at, captured_at, time_basis FROM sources WHERE id = ?',
  )
  const sourceByUrlStmt = db.prepare(
    'SELECT id, excerpt, author_handle, platform, source_label, region, title, url, published_at, captured_at, time_basis FROM sources WHERE url = ? LIMIT 1',
  )
  const highlightStmt = db.prepare(
    'SELECT id, article_url, article_title, quote_text, note, color, source_label, created_at FROM article_highlights WHERE id = ?',
  )

  const addSourceCandidate = (candidate: Omit<DossierPacketSource, 'refIndex'>): void => {
    const canonUrl = candidate.url ? canonicalizeReferenceUrl(candidate.url) : ''
    const key = canonUrl || candidate.sourceId
    const existing = sourceByKey.get(key)
    if (!existing) {
      sourceByKey.set(key, candidate)
      return
    }
    if (provenanceRank(candidate.provenanceKind) < provenanceRank(existing.provenanceKind)) {
      sourceByKey.set(key, candidate)
    }
  }

  for (const item of items) {
    if (item.itemKind === 'topic') {
      const prov = buildTopicProvenancePacket(db, item.entityId)
      if (!prov) continue
      reprintCollapsedCount += prov.primaryAndTimeline.reprintCollapsedCount

      for (const entry of prov.primaryAndTimeline.timeline) {
        if (entry.isReprint) continue
        const rawSrc = sourceExtraStmt.get(entry.sourceId) as Record<string, unknown> | undefined
        addSourceCandidate({
          sourceId: entry.sourceId,
          platform: entry.platform,
          sourceLabel: entry.sourceLabel,
          region: entry.region,
          title: entry.title,
          url: entry.url,
          excerpt: String(rawSrc?.excerpt ?? ''),
          authorHandle: rawSrc?.author_handle ? String(rawSrc.author_handle) : undefined,
          observedAt: entry.observedAt,
          publishedAt: entry.publishedAt,
          timeBasis: entry.timeBasis,
          provenanceKind: entry.provenanceKind,
          isReprint: false,
          citedOutlet: entry.citedOutlet,
          citedDomain: entry.citedDomain,
          rumorSignal: entry.rumorSignal,
        })
      }

      for (const diff of prov.verifiableQuotesAndContrast.verifiableDifferences) {
        const key = `${diff.kind}|${diff.key}|${diff.beforeValue}|${diff.afterValue}`
        if (seenDiffKeys.has(key)) continue
        seenDiffKeys.add(key)
        verifiableDifferences.push(diff)
      }

      for (const quote of prov.verifiableQuotesAndContrast.multiPerspectiveQuotes) {
        const key = `${quote.label}|${quote.quote}`
        if (seenPerspectiveKeys.has(key)) continue
        seenPerspectiveKeys.add(key)
        multiPerspectiveQuotes.push(quote)
      }

      if (prov.rumorVerification.effectiveState !== 'none') {
        rumorAlerts.push({
          topicId: prov.topicId,
          headline: prov.headline,
          rumorDomain: prov.rumorVerification.rumorDomain,
          effectiveState: prov.rumorVerification.effectiveState,
          beforeEvidence: prov.rumorVerification.beforeEvidence,
          afterEvidence: prov.rumorVerification.afterEvidence,
          disclaimer: RUMOR_NEUTRAL_DISCLAIMER,
        })
      }
    } else if (item.itemKind === 'saved') {
      const row =
        (sourceExtraStmt.get(item.entityId) as Record<string, unknown> | undefined) ??
        (item.url
          ? (sourceByUrlStmt.get(item.url) as Record<string, unknown> | undefined)
          : undefined)
      if (row) {
        const timeBasis = String(row.time_basis ?? 'unknown') as TimeBasis
        const trusted = timeBasis === 'source-published' || timeBasis === 'source-updated'
        addSourceCandidate({
          sourceId: String(row.id),
          platform: String(row.platform ?? 'rss'),
          sourceLabel: String(row.source_label ?? row.platform ?? '收藏文章'),
          region: String(row.region ?? 'cn'),
          title: String(row.title ?? item.title),
          url: String(row.url ?? item.url ?? ''),
          excerpt: String(row.excerpt ?? item.excerpt),
          authorHandle: row.author_handle ? String(row.author_handle) : undefined,
          observedAt: String(row.captured_at ?? row.published_at ?? item.addedAt),
          publishedAt: trusted && row.published_at ? String(row.published_at) : undefined,
          timeBasis,
          provenanceKind: 'unknown',
          isReprint: false,
          rumorSignal: 'none',
        })
      } else {
        addSourceCandidate({
          sourceId: item.entityId,
          platform: 'saved',
          sourceLabel: '收藏文章',
          region: 'cn',
          title: item.title,
          url: item.url ?? '',
          excerpt: item.excerpt,
          observedAt: item.addedAt,
          publishedAt: undefined,
          timeBasis: 'unknown',
          provenanceKind: 'unknown',
          isReprint: false,
          rumorSignal: 'none',
        })
      }
    } else if (item.itemKind === 'highlight') {
      const hlRow = highlightStmt.get(item.entityId) as Record<string, unknown> | undefined
      const hlId = hlRow ? String(hlRow.id) : item.entityId
      if (!seenHighlightIds.has(hlId)) {
        seenHighlightIds.add(hlId)
        const articleUrl = hlRow ? String(hlRow.article_url ?? '') : (item.url ?? '')
        const articleTitle = hlRow ? String(hlRow.article_title ?? item.title) : item.title
        const quoteText = hlRow ? String(hlRow.quote_text ?? item.excerpt) : item.excerpt
        const note = hlRow ? String(hlRow.note ?? item.userNote) : item.userNote
        const sourceLabel = hlRow?.source_label ? String(hlRow.source_label) : undefined
        highlights.push({
          id: hlId,
          articleUrl,
          articleTitle,
          quoteText,
          note: item.userNote || note,
          color: hlRow ? String(hlRow.color ?? 'amber') : 'amber',
          sourceLabel,
          createdAt: hlRow ? String(hlRow.created_at ?? item.addedAt) : item.addedAt,
        })
        if (articleUrl) {
          addSourceCandidate({
            sourceId: `hl_src_${hlId}`,
            platform: 'highlight',
            sourceLabel: sourceLabel ?? '划词原文',
            region: 'cn',
            title: articleTitle,
            url: articleUrl,
            excerpt: quoteText,
            observedAt: hlRow ? String(hlRow.created_at ?? item.addedAt) : item.addedAt,
            publishedAt: undefined,
            timeBasis: 'unknown',
            provenanceKind: 'unknown',
            isReprint: false,
            rumorSignal: 'none',
          })
        }
      }
    } else if (item.itemKind === 'note') {
      notes.push({
        id: item.id,
        title: item.title,
        content: item.userNote || item.excerpt,
        createdAt: item.addedAt,
      })
    }
  }

  const orderedSources = [...sourceByKey.values()].sort((a, b) => {
    const rankDiff = provenanceRank(a.provenanceKind) - provenanceRank(b.provenanceKind)
    if (rankDiff !== 0) return rankDiff
    const ta = Date.parse(a.publishedAt ?? a.observedAt) || 0
    const tb = Date.parse(b.publishedAt ?? b.observedAt) || 0
    if (ta !== tb) return ta - tb
    return a.sourceId.localeCompare(b.sourceId)
  })

  const sources: DossierPacketSource[] = orderedSources.map((src, idx) => ({
    ...src,
    refIndex: idx + 1,
  }))

  const timeline = [...sources].sort((a, b) => {
    const ta = Date.parse(a.publishedAt ?? a.observedAt) || 0
    const tb = Date.parse(b.publishedAt ?? b.observedAt) || 0
    return ta - tb
  })

  const hasUnverifiedOrDebunked = rumorAlerts.some(
    (r) => r.effectiveState === 'unverified' || r.effectiveState === 'debunked',
  )

  return {
    dossier,
    items,
    sources,
    reprintCollapsedCount,
    timeline,
    verifiableDifferences: verifiableDifferences.slice(0, 16),
    multiPerspectiveQuotes: multiPerspectiveQuotes.slice(0, 12),
    highlights,
    notes,
    rumorAlerts,
    hasUnverifiedOrDebunked,
    drafts,
    generatedAt: new Date().toISOString(),
    disclaimer: RUMOR_NEUTRAL_DISCLAIMER,
  }
}
