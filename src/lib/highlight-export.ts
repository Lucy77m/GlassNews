import type { ArticleHighlight } from '@/contracts/r8'
import type { HighlightCategory } from '@/contracts/r23'

export interface HighlightExportRecord {
  id: string
  articleTitle: string
  articleUrl: string
  platform: string
  sourceLabel?: string
  quoteText: string
  note: string
  color: ArticleHighlight['color']
  category: HighlightCategory
  blockIndex: number
  startOffset: number
  endOffset: number
  createdAt: string
  updatedAt: string
}

export function normalizeHighlightCategory(raw: unknown): HighlightCategory {
  return raw === 'fact' || raw === 'insight' || raw === 'quote' || raw === 'verify' ? raw : 'quote'
}

/** 将批注列表序列化为受控字段 JSON，便于科研/写作归档与回归校验。 */
export function buildHighlightsJsonExport(
  list: ArticleHighlight[],
  exportedAt: string = new Date().toISOString(),
): string {
  const records: HighlightExportRecord[] = list.map((item) => ({
    id: String(item.id ?? ''),
    articleTitle: String(item.articleTitle ?? ''),
    articleUrl: String(item.articleUrl ?? ''),
    platform: String(item.platform ?? ''),
    ...(item.sourceLabel ? { sourceLabel: String(item.sourceLabel) } : {}),
    quoteText: String(item.quoteText ?? ''),
    note: String(item.note ?? ''),
    color: item.color === 'pine' || item.color === 'vermilion' ? item.color : 'amber',
    category: normalizeHighlightCategory(item.category),
    blockIndex: Math.max(0, Math.floor(Number(item.blockIndex ?? 0) || 0)),
    startOffset: Math.max(0, Math.floor(Number(item.startOffset ?? 0) || 0)),
    endOffset: Math.max(0, Math.floor(Number(item.endOffset ?? 0) || 0)),
    createdAt: String(item.createdAt ?? ''),
    updatedAt: String(item.updatedAt ?? ''),
  }))
  return `${JSON.stringify({ version: 1, exportedAt, count: records.length, highlights: records }, null, 2)}\n`
}
