import { hashUrl, normalizeArticleUrl, sha256Hex } from '@/core'
import type {
  MobileHighlightColor,
  MobileHighlightRow,
  MobileReadingProgressRow,
  MobileRepository,
} from '@/mobile/storage'

export interface CreateMobileHighlightInput {
  articleUrl: string
  articleTitle: string
  platform: string
  sourceLabel?: string | null
  blockIndex: number
  startOffset?: number
  endOffset?: number
  quoteText: string
  prefixText?: string
  suffixText?: string
  color?: MobileHighlightColor
  note?: string
}

export interface UpdateMobileHighlightInput {
  color?: MobileHighlightColor
  note?: string
}

function safeNormUrl(raw: string): string {
  try {
    return normalizeArticleUrl(raw)
  } catch {
    return raw.trim()
  }
}

export async function createMobileHighlight(
  repo: MobileRepository,
  input: CreateMobileHighlightInput,
): Promise<MobileHighlightRow> {
  const quoteText = input.quoteText.trim()
  if (!quoteText) {
    throw new Error('Highlight quoteText cannot be empty')
  }
  const normalizedUrl = safeNormUrl(input.articleUrl)
  const nowIso = new Date().toISOString()
  const startOffset = Math.max(0, Math.floor(input.startOffset ?? 0))
  const endOffset = Math.max(startOffset, Math.floor(input.endOffset ?? quoteText.length))
  const blockIndex = Math.max(0, Math.floor(input.blockIndex))
  const id = `hl-${sha256Hex(`${normalizedUrl}|${blockIndex}|${startOffset}|${quoteText.slice(0, 120)}`).slice(0, 20)}`

  const row: MobileHighlightRow = {
    id,
    article_url: input.articleUrl,
    normalized_url: normalizedUrl,
    article_title: input.articleTitle.trim() || input.articleUrl,
    platform: input.platform || 'rss',
    source_label: input.sourceLabel ?? null,
    block_index: blockIndex,
    start_offset: startOffset,
    end_offset: endOffset,
    quote_text: quoteText.slice(0, 2000),
    prefix_text: (input.prefixText ?? '').slice(0, 200),
    suffix_text: (input.suffixText ?? '').slice(0, 200),
    color: input.color ?? 'amber',
    note: (input.note ?? '').trim().slice(0, 2000),
    created_at: nowIso,
    updated_at: nowIso,
  }

  await repo.upsertHighlight(row)
  await repo.clearTombstone('highlight', row.id)
  return row
}

export async function updateMobileHighlight(
  repo: MobileRepository,
  id: string,
  patch: UpdateMobileHighlightInput,
): Promise<MobileHighlightRow | null> {
  const all = await repo.listHighlights()
  const existing = all.find((h) => h.id === id)
  if (!existing) return null

  const next: MobileHighlightRow = {
    ...existing,
    ...(patch.color ? { color: patch.color } : {}),
    ...(patch.note !== undefined ? { note: patch.note.trim().slice(0, 2000) } : {}),
    updated_at: new Date().toISOString(),
  }
  await repo.upsertHighlight(next)
  return next
}

export async function deleteMobileHighlight(
  repo: MobileRepository,
  id: string,
): Promise<boolean> {
  const all = await repo.listHighlights()
  const existing = all.find((h) => h.id === id)
  if (!existing) return false

  const deviceId = await repo.getOrCreateDeviceId()
  await repo.deleteHighlight(id)
  await repo.recordTombstone({
    entity_kind: 'highlight',
    entity_id: id,
    deleted_at: new Date().toISOString(),
    device_id: deviceId,
  })
  return true
}

export async function listMobileHighlights(
  repo: MobileRepository,
  articleUrl?: string,
): Promise<MobileHighlightRow[]> {
  if (!articleUrl) return repo.listHighlights()
  return repo.listHighlights(safeNormUrl(articleUrl))
}

export async function saveMobileReadingProgress(
  repo: MobileRepository,
  articleUrl: string,
  scrollRatio: number,
  blockIndex = 0,
): Promise<MobileReadingProgressRow> {
  const normalizedUrl = safeNormUrl(articleUrl)
  const urlHash = hashUrl(normalizedUrl)
  const clampedRatio = Number.isFinite(scrollRatio)
    ? Math.min(1, Math.max(0, Math.round(scrollRatio * 1000) / 1000))
    : 0
  const row: MobileReadingProgressRow = {
    url_hash: urlHash,
    normalized_url: normalizedUrl,
    scroll_ratio: clampedRatio,
    block_index: Math.max(0, Math.floor(blockIndex)),
    updated_at: new Date().toISOString(),
  }
  await repo.upsertReadingProgress(row)
  return row
}

export async function getMobileReadingProgress(
  repo: MobileRepository,
  articleUrl: string,
): Promise<MobileReadingProgressRow | null> {
  const normalizedUrl = safeNormUrl(articleUrl)
  return repo.getReadingProgress(hashUrl(normalizedUrl))
}
