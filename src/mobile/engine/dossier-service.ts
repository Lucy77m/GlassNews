/**
 * Stage A3 D3 — R19 cross-device dossiers + zero-AI self-check + academic citations + 3:4 cards
 * for GlassNews Mobile. Reuses `src/lib/` pure modules; no AI required for any path here.
 */
import { mapWithConcurrency } from '@/core/map-with-concurrency'
import { RUMOR_NEUTRAL_DISCLAIMER } from '@/core'
import type {
  AddDossierItemInput,
  CreateDossierInput,
  DossierEvidencePacket,
  DossierItemKind,
  DossierListFilter,
  DossierPacketSource,
  DossierPacketRumorSummary,
  DossierSummary,
  SelfCheckReport,
  TopicDossier,
  UpdateDossierInput,
  CitationFormat,
} from '@/contracts/dossier'
import type { CitationExportOutput } from '@/lib/citation-export'
import { buildCitationExport } from '@/lib/citation-export'
import { runDossierSelfCheck } from '@/lib/dossier-self-check'
import { buildXhsCardSpecs, renderAllXhsCards, renderXhsCardDataUrl, type RenderedXhsCard } from '@/lib/export-xhs-cards'
import type { VerifiableQuoteItem } from '@/contracts/provenance'
import { getMobileTopicDifferences } from './front-page-diff-service'
import type {
  MobileDossierItemRow,
  MobileDossierRow,
  MobileRepository,
  MobileRumorStateValue,
} from '@/mobile/storage'

function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function toTopicDossier(row: MobileDossierRow): TopicDossier {
  return {
    id: row.id,
    title: row.title,
    angleNote: row.angle,
    targetPlatform: row.target_platform,
    status: row.status,
    tags: [],
    draftMarkdown: '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function countsFor(items: MobileDossierItemRow[]): Record<DossierItemKind, number> {
  const counts: Record<DossierItemKind, number> = { topic: 0, saved: 0, highlight: 0, note: 0 }
  for (const item of items) counts[item.item_kind] += 1
  return counts
}

export async function listMobileDossiers(
  repo: MobileRepository,
  filter: DossierListFilter = {},
): Promise<DossierSummary[]> {
  const [dossiers, allItems] = await Promise.all([repo.listTopicDossiers(), repo.listDossierItems()])
  const itemsByDossier = new Map<string, MobileDossierItemRow[]>()
  for (const item of allItems) {
    const list = itemsByDossier.get(item.dossier_id) ?? []
    list.push(item)
    itemsByDossier.set(item.dossier_id, list)
  }
  const out: DossierSummary[] = []
  for (const dossier of dossiers) {
    if (filter.status && filter.status !== 'all' && dossier.status !== filter.status) continue
    if (filter.targetPlatform && filter.targetPlatform !== 'all' && dossier.target_platform !== filter.targetPlatform) continue
    if (filter.query && !dossier.title.toLowerCase().includes(filter.query.toLowerCase())) continue
    const items = itemsByDossier.get(dossier.id) ?? []
    const counts = countsFor(items)
    out.push({
      ...toTopicDossier(dossier),
      itemCount: items.length,
      topicCount: counts.topic,
      savedCount: counts.saved,
      highlightCount: counts.highlight,
      noteCount: counts.note,
      draftCount: 0,
    })
  }
  return out.slice(0, Math.max(1, Math.min(500, filter.limit ?? 200)))
}

export async function getMobileDossier(repo: MobileRepository, id: string): Promise<TopicDossier | null> {
  const row = await repo.getTopicDossier(id)
  return row ? toTopicDossier(row) : null
}

export async function createMobileDossier(
  repo: MobileRepository,
  input: CreateDossierInput,
  nowIso: string = new Date().toISOString(),
): Promise<TopicDossier> {
  const row: MobileDossierRow = {
    id: newId('dossier'),
    title: input.title.trim().slice(0, 240) || '未命名选题单',
    angle: (input.angleNote ?? '').slice(0, 2000),
    status: input.status ?? 'inbox',
    target_platform: input.targetPlatform ?? 'wechat',
    created_at: nowIso,
    updated_at: nowIso,
  }
  await repo.upsertTopicDossier(row)
  return toTopicDossier(row)
}

export async function updateMobileDossier(
  repo: MobileRepository,
  id: string,
  patch: UpdateDossierInput,
  nowIso: string = new Date().toISOString(),
): Promise<TopicDossier | null> {
  const existing = await repo.getTopicDossier(id)
  if (!existing) return null
  const next: MobileDossierRow = {
    ...existing,
    title: patch.title !== undefined ? patch.title.trim().slice(0, 240) || existing.title : existing.title,
    angle: patch.angleNote !== undefined ? patch.angleNote.slice(0, 2000) : existing.angle,
    status: patch.status ?? existing.status,
    target_platform: patch.targetPlatform ?? existing.target_platform,
    updated_at: nowIso,
  }
  await repo.upsertTopicDossier(next)
  return toTopicDossier(next)
}

export async function deleteMobileDossier(repo: MobileRepository, id: string): Promise<{ ok: boolean }> {
  await repo.deleteTopicDossier(id)
  await repo.recordTombstone({ entity_kind: 'dossier', entity_id: id, deleted_at: new Date().toISOString(), device_id: await repo.getOrCreateDeviceId() })
  return { ok: true }
}

export async function addMobileDossierItem(
  repo: MobileRepository,
  dossierId: string,
  input: AddDossierItemInput,
  nowIso: string = new Date().toISOString(),
): Promise<MobileDossierItemRow | null> {
  const dossier = await repo.getTopicDossier(dossierId)
  if (!dossier) return null
  const existing = await repo.listDossierItems(dossierId)
  const row: MobileDossierItemRow = {
    id: newId('item'),
    dossier_id: dossierId,
    item_kind: input.itemKind,
    entity_id: input.entityId.trim().slice(0, 300),
    url: input.url ? input.url.slice(0, 2000) : null,
    title: (input.title ?? '').slice(0, 300),
    excerpt: (input.excerpt ?? '').slice(0, 2000),
    user_note: (input.userNote ?? '').slice(0, 2000),
    sort_order: existing.length,
    added_at: nowIso,
  }
  await repo.upsertDossierItem(row)
  await repo.upsertTopicDossier({ ...dossier, updated_at: nowIso })
  return row
}

export async function removeMobileDossierItem(
  repo: MobileRepository,
  dossierId: string,
  itemId: string,
): Promise<{ ok: boolean }> {
  await repo.deleteDossierItem(itemId)
  await repo.recordTombstone({ entity_kind: 'dossier_item', entity_id: itemId, deleted_at: new Date().toISOString(), device_id: await repo.getOrCreateDeviceId() })
  return { ok: true }
}

export async function reorderMobileDossierItems(
  repo: MobileRepository,
  dossierId: string,
  itemIds: string[],
): Promise<{ ok: boolean }> {
  const items = await repo.listDossierItems(dossierId)
  const byId = new Map(items.map((i) => [i.id, i]))
  let order = 0
  for (const id of itemIds) {
    const item = byId.get(id)
    if (!item) continue
    await repo.upsertDossierItem({ ...item, sort_order: order })
    order += 1
  }
  return { ok: true }
}

export async function updateMobileDossierItemNote(
  repo: MobileRepository,
  dossierId: string,
  itemId: string,
  userNote: string,
): Promise<MobileDossierItemRow | null> {
  const items = await repo.listDossierItems(dossierId)
  const item = items.find((i) => i.id === itemId)
  if (!item) return null
  const next = { ...item, user_note: userNote.slice(0, 2000) }
  await repo.upsertDossierItem(next)
  return next
}

/**
 * Assemble a `DossierEvidencePacket` from local sources, revisions, highlights, notes and rumour
 * states. Honest time handling is preserved via `timeBasis` and `publishedAt` absence.
 */
export async function buildMobileDossierPacket(
  repo: MobileRepository,
  dossierId: string,
): Promise<DossierEvidencePacket | null> {
  const dossier = await repo.getTopicDossier(dossierId)
  if (!dossier) return null
  const [items, sources, topicLinks, rumorStates, highlights] = await Promise.all([
    repo.listDossierItems(dossierId),
    repo.listSources(),
    repo.listTopicSources(),
    repo.listTopicRumorStates(),
    repo.listHighlights(),
  ])
  const sourceByNormUrl = new Map(sources.map((s) => [s.normalized_url, s]))
  const sourceById = new Map(sources.map((s) => [s.id, s]))
  const rumorByTopic = new Map(rumorStates.map((r) => [r.topic_id, r]))

  const topicIds = items.filter((i) => i.item_kind === 'topic').map((i) => i.entity_id)
  const gatheredSourceIds = new Set<string>()
  for (const topicId of topicIds) {
    for (const link of topicLinks.filter((l) => l.topic_id === topicId)) {
      gatheredSourceIds.add(link.source_id)
    }
  }
  for (const item of items) {
    if (item.item_kind === 'saved' && item.url) {
      try {
        const norm = new URL(item.url).toString()
        const src = sourceByNormUrl.get(norm)
        if (src) gatheredSourceIds.add(src.id)
      } catch {
        // ignore malformed url
      }
    }
  }

  const packetSources: DossierPacketSource[] = []
  let refIndex = 1
  const timeline: DossierPacketSource[] = []
  for (const sourceId of gatheredSourceIds) {
    const source = sourceById.get(sourceId)
    if (!source) continue
    const packetSource: DossierPacketSource = {
      refIndex,
      sourceId: source.id,
      platform: source.platform,
      sourceLabel: source.source_label,
      region: source.region,
      title: source.title,
      url: source.url,
      excerpt: source.excerpt,
      ...(source.author_handle ? { authorHandle: source.author_handle } : {}),
      observedAt: source.captured_at,
      ...(source.published_at ? { publishedAt: source.published_at } : {}),
      timeBasis:
        source.time_basis === 'published'
          ? 'source-published'
          : source.time_basis === 'source_updated'
            ? 'source-updated'
            : 'unknown',
      provenanceKind: 'unknown',
      isReprint: false,
      rumorSignal: 'none',
    }
    packetSources.push(packetSource)
    timeline.push(packetSource)
    refIndex += 1
  }
  timeline.sort((a, b) => a.observedAt.localeCompare(b.observedAt))

  const verifiableDifferences: VerifiableQuoteItem[] = []
  const differences = await mapWithConcurrency(topicIds, 4, (id) => getMobileTopicDifferences(repo, id))
  for (const diffs of differences) {
    for (const d of diffs) {
      verifiableDifferences.push({
        kind: d.kind,
        key: d.key,
        beforeValue: d.before.value,
        afterValue: d.after.value,
        beforeSnippet: d.before.snippet,
        afterSnippet: d.after.snippet,
        beforeUrl: d.before.url,
        afterUrl: d.after.url,
        beforeLabel: d.before.label,
        afterLabel: d.after.label,
      })
    }
  }

  const rumorAlerts: DossierPacketRumorSummary[] = []
  for (const topicId of topicIds) {
    const state = rumorByTopic.get(topicId)
    if (!state || state.effective_state === 'none') continue
    rumorAlerts.push({
      topicId,
      headline: items.find((i) => i.item_kind === 'topic' && i.entity_id === topicId)?.title ?? topicId,
      rumorDomain: (state.rumor_domain as DossierPacketRumorSummary['rumorDomain']) ?? 'general',
      effectiveState: state.effective_state as DossierPacketRumorSummary['effectiveState'],
      ...(state.before_source_id && sourceById.get(state.before_source_id)
        ? {
            beforeEvidence: {
              sourceId: state.before_source_id,
              label: sourceById.get(state.before_source_id)!.source_label,
              platform: sourceById.get(state.before_source_id)!.platform,
              url: sourceById.get(state.before_source_id)!.url,
              title: sourceById.get(state.before_source_id)!.title,
              snippet: (state.before_snippet ?? '').slice(0, 200),
              observedAt: sourceById.get(state.before_source_id)!.captured_at,
              timeBasis: 'unknown',
            },
          }
        : {}),
      ...(state.after_source_id && sourceById.get(state.after_source_id)
        ? {
            afterEvidence: {
              sourceId: state.after_source_id,
              label: sourceById.get(state.after_source_id)!.source_label,
              platform: sourceById.get(state.after_source_id)!.platform,
              url: sourceById.get(state.after_source_id)!.url,
              title: sourceById.get(state.after_source_id)!.title,
              snippet: (state.after_snippet ?? '').slice(0, 200),
              observedAt: sourceById.get(state.after_source_id)!.captured_at,
              timeBasis: 'unknown',
            },
          }
        : {}),
      disclaimer: RUMOR_NEUTRAL_DISCLAIMER,
    })
  }

  const hasUnverifiedOrDebunked = rumorAlerts.some((r) =>
    ['unverified', 'debunked', 'disputed'].includes(r.effectiveState),
  )

  const packetHighlights = highlights
    .filter((h) => items.some((i) => i.item_kind === 'highlight' && i.entity_id === h.id))
    .map((h) => ({
      id: h.id,
      articleUrl: h.article_url,
      articleTitle: h.article_title,
      quoteText: h.quote_text,
      note: h.note,
      color: h.color,
      ...(h.source_label ? { sourceLabel: h.source_label } : {}),
      createdAt: h.created_at,
    }))

  const packetNotes = items
    .filter((i) => i.item_kind === 'note')
    .map((i) => ({ id: i.id, title: i.title, content: i.excerpt, createdAt: i.added_at }))

  return {
    dossier: toTopicDossier(dossier),
    items: items.map((i) => ({
      id: i.id,
      dossierId: i.dossier_id,
      itemKind: i.item_kind,
      entityId: i.entity_id,
      title: i.title,
      ...(i.url ? { url: i.url } : {}),
      excerpt: i.excerpt,
      userNote: i.user_note,
      sortOrder: i.sort_order,
      addedAt: i.added_at,
    })),
    sources: packetSources,
    reprintCollapsedCount: 0,
    timeline,
    verifiableDifferences,
    multiPerspectiveQuotes: [],
    highlights: packetHighlights,
    notes: packetNotes,
    rumorAlerts,
    hasUnverifiedOrDebunked,
    drafts: [],
    generatedAt: new Date().toISOString(),
    disclaimer: RUMOR_NEUTRAL_DISCLAIMER,
  }
}

/** Zero-AI deterministic self-check on the dossier draft markdown. */
export async function runMobileDossierSelfCheck(
  repo: MobileRepository,
  dossierId: string,
  draftMarkdown?: string,
): Promise<SelfCheckReport | null> {
  const packet = await buildMobileDossierPacket(repo, dossierId)
  if (!packet) return null
  return runDossierSelfCheck(draftMarkdown ?? '', packet)
}

/** Academic / research citations (CSL-JSON / BibTeX / RIS / GB/T 7714 / APA 7), R17 time honest. */
export async function exportMobileDossierCitations(
  repo: MobileRepository,
  dossierId: string,
  format: CitationFormat,
): Promise<CitationExportOutput | null> {
  const packet = await buildMobileDossierPacket(repo, dossierId)
  if (!packet) return null
  return buildCitationExport(packet, format)
}

/** Render 3:4 (1080×1440) paper-themed dossier cards (rumor/debunk banner automatically included). */
export async function renderMobileDossierCards(
  repo: MobileRepository,
  dossierId: string,
  paperTheme: Parameters<typeof renderAllXhsCards>[1] = 'studio-white',
): Promise<RenderedXhsCard[]> {
  const packet = await buildMobileDossierPacket(repo, dossierId)
  if (!packet) return []
  return renderAllXhsCards(packet, paperTheme)
}

/** Expose card specs without canvas rendering (for preview / tests). */
export async function buildMobileDossierCardSpecs(repo: MobileRepository, dossierId: string) {
  const packet = await buildMobileDossierPacket(repo, dossierId)
  return packet ? buildXhsCardSpecs(packet) : []
}

/** Render a single 3:4 quote card from a reader highlight / selected quote (zero-AI, 2D Canvas). */
export async function renderMobileQuoteCard(input: {
  title?: string
  quote: string
  attribution?: string
  paperTheme?: Parameters<typeof renderAllXhsCards>[1]
}): Promise<RenderedXhsCard | null> {
  const quote = input.quote.trim()
  if (!quote) return null
  const spec = {
    index: 1,
    total: 1,
    kind: 'contrast' as const,
    kicker: 'GLASSNEWS · 金句图卡',
    title: (input.title ?? '金句摘录').slice(0, 120),
    subtitle: input.attribution?.slice(0, 160),
    sections: [
      {
        eyebrow: input.attribution?.slice(0, 80) ?? '',
        heading: '「原文摘录」',
        body: quote.slice(0, 320),
        accent: 'default' as const,
      },
    ],
    footerLeft: '基于原文摘录 · 零 AI 生成',
    footerRight: 'GlassNews',
    filename: `quote-card-${newId('q')}.png`,
  }
  const dataUrl = renderXhsCardDataUrl(spec, input.paperTheme ?? 'studio-white')
  if (!dataUrl) return null
  return { index: 1, total: 1, kind: 'contrast', title: spec.title, filename: spec.filename, dataUrl }
}

/** Build a plain Markdown export of a dossier (title/angle/items), zero AI. */
export async function buildMobileDossierMarkdown(
  repo: MobileRepository,
  dossierId: string,
): Promise<string | null> {
  const dossier = await repo.getTopicDossier(dossierId)
  if (!dossier) return null
  const items = (await repo.listDossierItems(dossierId)).sort((a, b) => a.sort_order - b.sort_order)
  const lines: string[] = [`# ${dossier.title}`]
  if (dossier.angle) lines.push('', dossier.angle)
  lines.push('', `## 素材（${items.length}）`)
  items.forEach((item, i) => {
    lines.push('', `### ${i + 1}. ${item.title || item.entity_id}`)
    if (item.url) lines.push(`- 链接：${item.url}`)
    if (item.excerpt) lines.push(`- 摘录：${item.excerpt}`)
    if (item.user_note) lines.push(`- 批注：${item.user_note}`)
  })
  lines.push('', '---', '由 GlassNews Mobile 本地生成 · 零 AI')
  return lines.join('\n')
}

/** Convenience: create a dossier and immediately collect a topic into it. */
export async function collectTopicIntoNewDossier(
  repo: MobileRepository,
  topicId: string,
  headline: string,
  summary: string,
): Promise<TopicDossier> {
  const dossier = await createMobileDossier(repo, { title: headline.slice(0, 120) || '新选题单' })
  await addMobileDossierItem(repo, dossier.id, {
    itemKind: 'topic',
    entityId: topicId,
    title: headline,
    excerpt: summary,
  })
  return dossier
}

/** Map a rumor state value to a neutral Chinese risk label used in card banners (non-AI). */
export function rumorRiskLabel(state: MobileRumorStateValue): string {
  switch (state) {
    case 'unverified':
      return '传闻待证'
    case 'debunked':
      return '已辟谣'
    case 'disputed':
      return '存在争议'
    case 'confirmed':
      return '已实锤'
    case 'market_signal':
      return '市场信号'
    default:
      return ''
  }
}
