/** Count case-insensitive substring matches for the in-page find bar. */
export function countTextMatches(text: string, query: string): number {
  const q = query.trim().toLowerCase()
  if (!q) return 0
  let count = 0
  let from = 0
  const lower = text.toLowerCase()
  while (from <= lower.length - q.length) {
    const idx = lower.indexOf(q, from)
    if (idx < 0) break
    count += 1
    from = idx + q.length
  }
  return count
}
