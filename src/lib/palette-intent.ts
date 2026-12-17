let pendingQuery: string | null = null

/** 深度链接 `search` / `entity` 只登记预填检索词，由指令台打开时消费一次。 */
export function setPaletteIntent(query: string | null): void {
  const trimmed = typeof query === 'string' ? query.trim() : ''
  pendingQuery = trimmed || null
}

export function consumePaletteIntent(): string | null {
  const value = pendingQuery
  pendingQuery = null
  return value
}
