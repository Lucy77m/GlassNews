import { rowToHighlight } from './highlights'
import type { DbRow } from './database'
import type { DatabaseSync } from 'node:sqlite'
import type {
  HighlightReviewActInput,
  HighlightReviewActResult,
  HighlightReviewItem,
  HighlightReviewListInput,
  HighlightReviewQueueResult,
} from '../../src/contracts/r34'

type Row = DbRow

export const REVIEW_INTERVAL_DAYS = [1, 3, 7, 14, 30] as const

function str(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

function addDaysIso(baseIso: string, days: number): string {
  const baseMs = Date.parse(baseIso)
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.now()
  return new Date(safeBase + days * 86_400_000).toISOString()
}

function rowToItem(row: Row): HighlightReviewItem {
  return {
    ...rowToHighlight(row),
    reviewCount: Math.max(0, Number(row.review_count ?? 0)),
    ...(str(row.last_reviewed_at) ? { lastReviewedAt: str(row.last_reviewed_at) } : {}),
    ...(str(row.next_review_at) ? { nextReviewAt: str(row.next_review_at) } : {}),
    reviewMuted: Number(row.review_muted ?? 0) === 1,
  }
}

function scoreCandidate(item: HighlightReviewItem, nowMs: number): number {
  let score = 0
  if (item.note.trim().length > 0) score += 30
  if (item.category === 'insight') score += 20
  else if (item.category === 'fact') score += 15
  else if (item.category === 'verify') score += 10
  if (item.reviewCount === 0) score += 8
  if (item.nextReviewAt) {
    const dueMs = Date.parse(item.nextReviewAt)
    if (Number.isFinite(dueMs) && dueMs <= nowMs) {
      const overdueDays = Math.min(14, Math.floor((nowMs - dueMs) / 86_400_000))
      score += 4 + overdueDays
    }
  }
  return score
}

export function listDailyHighlightReview(
  db: DatabaseSync,
  options: HighlightReviewListInput & { now?: string } = {},
): HighlightReviewQueueResult {
  const nowIso = options.now ?? new Date().toISOString()
  const nowMs = Date.parse(nowIso) || Date.now()
  const limit = Math.max(1, Math.min(20, Math.floor(options.limit ?? 3)))
  const includeMuted = options.includeMuted === true

  const counts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN COALESCE(review_muted, 0) = 0 THEN 1 ELSE 0 END) AS active_count,
         SUM(CASE WHEN COALESCE(review_muted, 0) = 1 THEN 1 ELSE 0 END) AS muted_count,
         SUM(CASE WHEN COALESCE(review_muted, 0) = 0 AND (next_review_at IS NULL OR next_review_at <= ?) THEN 1 ELSE 0 END) AS due_count
       FROM article_highlights`,
    )
    .get(nowIso) as Row | undefined

  const totalActiveCount = Number(counts?.active_count ?? 0)
  const mutedCount = Number(counts?.muted_count ?? 0)
  const dueCount = Number(counts?.due_count ?? 0)

  const rows = includeMuted
    ? (db
        .prepare(
          `SELECT id, article_url, normalized_url, article_title, source_label, quote_text, note,
                  color, category, block_index, created_at, platform, updated_at, start_offset, end_offset, prefix_text, suffix_text,
                  COALESCE(review_count, 0) AS review_count, last_reviewed_at, next_review_at,
                  COALESCE(review_muted, 0) AS review_muted
           FROM article_highlights
           WHERE COALESCE(review_muted, 0) = 1
              OR (COALESCE(review_muted, 0) = 0 AND (next_review_at IS NULL OR next_review_at <= ?))
           ORDER BY COALESCE(review_muted, 0) ASC, created_at DESC
           LIMIT 120`,
        )
        .all(nowIso) as Row[])
    : (db
        .prepare(
          `SELECT id, article_url, normalized_url, article_title, source_label, quote_text, note,
                  color, category, block_index, created_at, platform, updated_at, start_offset, end_offset, prefix_text, suffix_text,
                  COALESCE(review_count, 0) AS review_count, last_reviewed_at, next_review_at,
                  COALESCE(review_muted, 0) AS review_muted
           FROM article_highlights
           WHERE COALESCE(review_muted, 0) = 0
             AND (next_review_at IS NULL OR next_review_at <= ?)
           ORDER BY created_at DESC
           LIMIT 120`,
        )
        .all(nowIso) as Row[])

  const scored = rows.map((row) => {
    const item = rowToItem(row)
    return {
      item,
      articleKey: (str(row.normalized_url) || item.articleUrl).toLowerCase(),
      score: scoreCandidate(item, nowMs),
    }
  })

  scored.sort(
    (a, b) =>
      Number(a.item.reviewMuted) - Number(b.item.reviewMuted) ||
      b.score - a.score ||
      a.item.createdAt.localeCompare(b.item.createdAt) ||
      a.item.id.localeCompare(b.item.id),
  )

  // Spread across distinct articles first, then fill remaining slots if needed
  const picked: HighlightReviewItem[] = []
  const usedIds = new Set<string>()
  const usedArticles = new Set<string>()
  for (const entry of scored) {
    if (picked.length >= limit) break
    if (usedArticles.has(entry.articleKey)) continue
    usedArticles.add(entry.articleKey)
    usedIds.add(entry.item.id)
    picked.push(entry.item)
  }
  for (const entry of scored) {
    if (picked.length >= limit) break
    if (usedIds.has(entry.item.id)) continue
    usedIds.add(entry.item.id)
    picked.push(entry.item)
  }

  return {
    items: picked,
    dueCount,
    totalActiveCount,
    mutedCount,
    generatedAt: nowIso,
  }
}

export function actOnHighlightReview(
  db: DatabaseSync,
  input: HighlightReviewActInput,
  nowIso = new Date().toISOString(),
): HighlightReviewActResult {
  const id = str(input.id).trim()
  const action = input.action
  if (!id) return { ok: false, id: '', action, error: 'missing-highlight-id' }

  const row = db
    .prepare(
      'SELECT id, COALESCE(review_count, 0) AS review_count, COALESCE(review_muted, 0) AS review_muted FROM article_highlights WHERE id = ?',
    )
    .get(id) as Row | undefined
  if (!row) return { ok: false, id, action, error: 'highlight-not-found' }

  const oldCount = Math.max(0, Number(row.review_count ?? 0))

  if (action === 'remembered') {
    const stepIdx = Math.min(oldCount, REVIEW_INTERVAL_DAYS.length - 1)
    const nextReviewAt = addDaysIso(nowIso, REVIEW_INTERVAL_DAYS[stepIdx]!)
    const nextCount = oldCount + 1
    db.prepare(
      `UPDATE article_highlights
       SET review_count = ?, last_reviewed_at = ?, next_review_at = ?, review_muted = 0
       WHERE id = ?`,
    ).run(nextCount, nowIso, nextReviewAt, id)
    return {
      ok: true,
      id,
      action,
      reviewCount: nextCount,
      lastReviewedAt: nowIso,
      nextReviewAt,
      reviewMuted: false,
    }
  }

  if (action === 'snooze_1d') {
    const nextReviewAt = addDaysIso(nowIso, 1)
    db.prepare(
      `UPDATE article_highlights
       SET next_review_at = ?, review_muted = 0
       WHERE id = ?`,
    ).run(nextReviewAt, id)
    return {
      ok: true,
      id,
      action,
      reviewCount: oldCount,
      nextReviewAt,
      reviewMuted: false,
    }
  }

  if (action === 'mute') {
    db.prepare('UPDATE article_highlights SET review_muted = 1 WHERE id = ?').run(id)
    return { ok: true, id, action, reviewCount: oldCount, reviewMuted: true }
  }

  if (action === 'unmute') {
    db.prepare(
      'UPDATE article_highlights SET review_muted = 0, next_review_at = NULL WHERE id = ?',
    ).run(id)
    return { ok: true, id, action, reviewCount: oldCount, reviewMuted: false }
  }

  return { ok: false, id, action, error: 'invalid-action' }
}
