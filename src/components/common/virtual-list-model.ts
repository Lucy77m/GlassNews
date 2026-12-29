export type VisibleRange = { start: number; end: number }
export const EMPTY_VISIBLE_RANGE: VisibleRange = { start: 0, end: -1 }
export const RAIL_ROW_HEIGHT = 76
export const FALLBACK_ROWS = 20

export function getVisibleRange(count: number, height: number, top: number, rowHeight: number): VisibleRange {
  if (height <= 0) return { start: 0, end: Math.min(count, FALLBACK_ROWS) - 1 }
  const safeTop = Math.max(0, top)
  const start = Math.min(count, Math.max(0, Math.floor(safeTop / rowHeight)))
  const end = Math.min(count - 1, Math.ceil((safeTop + height) / rowHeight) - 1)
  return end >= start ? { start, end } : EMPTY_VISIBLE_RANGE
}

/** The row that covers y, by binary search over row tops. */
export function rowAt(offsets: number[], y: number) {
  let lo = 0
  let hi = offsets.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (offsets[mid + 1] <= y) lo = mid + 1
    else hi = mid
  }
  return lo
}
