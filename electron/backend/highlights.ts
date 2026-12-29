import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  ArticleHighlight,
  CreateHighlightInput,
  HighlightColor,
  ListHighlightsFilter,
  UpdateHighlightInput,
} from '../../src/contracts/r8'
import type { HighlightCategory } from '../../src/contracts/r23'
import { normalizeReadUrl } from '../../src/lib/read-state-keys'
import { getDatabase, type DbRow } from './database'

const VALID_COLORS = new Set<HighlightColor>(['amber', 'pine', 'vermilion'])
const VALID_CATEGORIES = new Set<HighlightCategory>(['fact', 'insight', 'quote', 'verify'])

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&')
}

function sanitizeColor(value: unknown): HighlightColor {
  return typeof value === 'string' && VALID_COLORS.has(value as HighlightColor)
    ? (value as HighlightColor)
    : 'amber'
}

function sanitizeCategory(value: unknown): HighlightCategory {
  return typeof value === 'string' && VALID_CATEGORIES.has(value as HighlightCategory)
    ? (value as HighlightCategory)
    : 'quote'
}

export function rowToHighlight(row: DbRow): ArticleHighlight {
  return {
    id: String(row.id ?? ''),
    articleUrl: String(row.article_url ?? ''),
    normalizedUrl: String(row.normalized_url ?? ''),
    articleTitle: String(row.article_title ?? ''),
    platform: String(row.platform ?? ''),
    sourceLabel: row.source_label == null ? undefined : String(row.source_label),
    blockIndex: Math.max(0, Number(row.block_index ?? 0)),
    startOffset: Math.max(0, Number(row.start_offset ?? 0)),
    endOffset: Math.max(0, Number(row.end_offset ?? 0)),
    quoteText: String(row.quote_text ?? ''),
    prefixText: String(row.prefix_text ?? ''),
    suffixText: String(row.suffix_text ?? ''),
    color: sanitizeColor(row.color),
    category: sanitizeCategory(row.category),
    note: String(row.note ?? ''),
    ...(row.review_count != null ? { reviewCount: Math.max(0, Number(row.review_count) || 0) } : {}),
    ...(row.last_reviewed_at != null ? { lastReviewedAt: String(row.last_reviewed_at) } : {}),
    ...(row.next_review_at != null ? { nextReviewAt: String(row.next_review_at) } : {}),
    ...(row.review_muted != null ? { reviewMuted: Number(row.review_muted) === 1 } : {}),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  }
}

export type { ListHighlightsFilter } from '../../src/contracts/r8'

export function listHighlights(
  filter?: ListHighlightsFilter,
  dbInstance?: DatabaseSync,
): ArticleHighlight[] {
  const db = dbInstance ?? getDatabase()
  const where: string[] = []
  const params: Array<string | number> = []

  if (filter?.highlightId !== undefined) {
    if (typeof filter.highlightId !== 'string' || !filter.highlightId.trim() || filter.highlightId.length > 200) return []
    where.push('id = ?')
    params.push(filter.highlightId.trim())
  }

  if (filter?.articleUrl) {
    const normalized = normalizeReadUrl(filter.articleUrl) || filter.articleUrl.trim()
    if (normalized) {
      where.push('normalized_url = ?')
      params.push(normalized)
    }
  }

  if (filter?.color && VALID_COLORS.has(filter.color)) {
    where.push('color = ?')
    params.push(filter.color)
  }

  if (filter?.category && VALID_CATEGORIES.has(filter.category)) {
    where.push('category = ?')
    params.push(filter.category)
  }

  const trimmedQuery = filter?.query?.trim()
  if (trimmedQuery) {
    const pattern = `%${escapeLikePattern(trimmedQuery.toLowerCase())}%`
    where.push(
      "(gn_casefold(quote_text) LIKE ? ESCAPE '\\' OR gn_casefold(note) LIKE ? ESCAPE '\\' OR gn_casefold(article_title) LIKE ? ESCAPE '\\')",
    )
    params.push(pattern, pattern, pattern)
  }

  const limit =
    typeof filter?.limit === 'number' && Number.isFinite(filter.limit)
      ? Math.min(500, Math.max(1, Math.round(filter.limit)))
      : 200

  const sql = `
    SELECT id, article_url, normalized_url, article_title, platform, source_label,
           block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
           color, category, note, review_count, last_reviewed_at, next_review_at, review_muted,
           created_at, updated_at
    FROM article_highlights
    ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY created_at DESC
    LIMIT ?
  `

  const rows = db.prepare(sql).all(...params, limit) as DbRow[]
  return rows.map(rowToHighlight)
}

export function createHighlight(
  input: CreateHighlightInput,
  dbInstance?: DatabaseSync,
  nowIso: string = new Date().toISOString(),
): ArticleHighlight {
  const articleUrl = String(input.articleUrl ?? '').trim()
  const normalizedUrl = normalizeReadUrl(articleUrl) || articleUrl
  const quoteText = String(input.quoteText ?? '').trim().slice(0, 4000)
  if (!articleUrl || !quoteText) {
    throw new Error('高亮内容与文章链接不能为空')
  }

  const startOffset = Math.max(0, Math.floor(Number(input.startOffset ?? 0)))
  const endOffset = Math.max(startOffset + 1, Math.floor(Number(input.endOffset ?? startOffset + quoteText.length)))
  const blockIndex = Math.max(0, Math.floor(Number(input.blockIndex ?? 0)))
  const color = sanitizeColor(input.color)
  const category = sanitizeCategory(input.category)
  const note = String(input.note ?? '').trim().slice(0, 4000)
  const prefixText = String(input.prefixText ?? '').slice(-80)
  const suffixText = String(input.suffixText ?? '').slice(0, 80)
  const articleTitle = String(input.articleTitle ?? '').trim().slice(0, 300) || articleUrl
  const platform = String(input.platform ?? '').trim().slice(0, 64)
  const sourceLabel = input.sourceLabel ? String(input.sourceLabel).trim().slice(0, 80) : null
  const id = `hl_${randomUUID().replace(/-/g, '').slice(0, 16)}`

  const db = dbInstance ?? getDatabase()
  db.prepare(
    `INSERT INTO article_highlights (
      id, article_url, normalized_url, article_title, platform, source_label,
      block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
      color, category, note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    articleUrl,
    normalizedUrl,
    articleTitle,
    platform,
    sourceLabel,
    blockIndex,
    startOffset,
    endOffset,
    quoteText,
    prefixText,
    suffixText,
    color,
    category,
    note,
    nowIso,
    nowIso,
  )

  return {
    id,
    articleUrl,
    normalizedUrl,
    articleTitle,
    platform,
    sourceLabel: sourceLabel ?? undefined,
    blockIndex,
    startOffset,
    endOffset,
    quoteText,
    prefixText,
    suffixText,
    color,
    category,
    note,
    createdAt: nowIso,
    updatedAt: nowIso,
  }
}

export function updateHighlight(
  input: UpdateHighlightInput,
  dbInstance?: DatabaseSync,
  nowIso: string = new Date().toISOString(),
): ArticleHighlight | null {
  const id = String(input.id ?? '').trim()
  if (!id) return null
  const db = dbInstance ?? getDatabase()
  const existing = db
    .prepare(
      `SELECT id, article_url, normalized_url, article_title, platform, source_label,
              block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
              color, category, note, review_count, last_reviewed_at, next_review_at, review_muted,
              created_at, updated_at
       FROM article_highlights WHERE id = ?`,
    )
    .get(id) as DbRow | undefined
  if (!existing) return null

  const nextColor = input.color !== undefined ? sanitizeColor(input.color) : sanitizeColor(existing.color)
  const nextCategory = input.category !== undefined ? sanitizeCategory(input.category) : sanitizeCategory(existing.category)
  const nextNote = input.note !== undefined ? String(input.note).trim().slice(0, 4000) : String(existing.note ?? '')

  db.prepare(
    'UPDATE article_highlights SET color = ?, category = ?, note = ?, updated_at = ? WHERE id = ?',
  ).run(nextColor, nextCategory, nextNote, nowIso, id)

  return {
    ...rowToHighlight(existing),
    color: nextColor,
    category: nextCategory,
    note: nextNote,
    updatedAt: nowIso,
  }
}

export function deleteHighlight(id: string, dbInstance?: DatabaseSync): boolean {
  const trimmed = String(id ?? '').trim()
  if (!trimmed) return false
  const db = dbInstance ?? getDatabase()
  const res = db.prepare('DELETE FROM article_highlights WHERE id = ?').run(trimmed)
  return Number(res.changes ?? 0) > 0
}
