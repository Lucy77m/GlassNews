// Persist only rule identity; a displayed title or URL never becomes a source key.
// The custom prefix and ID limits mirror sanitizeNavigationSettings.
export const MAX_CATEGORY_EXCLUSIONS = 300
const MAX_CUSTOM_BUCKETS = 30
const MAX_SOURCE_RULES = 2_048
const CATEGORY_KEYS = new Set(['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'])

export function isCurationCategoryKey(key: unknown): key is string {
  return typeof key === 'string' && (CATEGORY_KEYS.has(key) || /^custom:[A-Za-z0-9_-]{1,100}$/.test(key))
}

export function isCurationSourceKey(key: unknown): key is string {
  return typeof key === 'string' && /^(?:adapter|feed):[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(key)
}

function orderedRecent(values: unknown, limit: number, allow: (item: string) => boolean): string[] {
  if (!Array.isArray(values)) return []
  const seen = new Set<string>()
  for (let i = values.length - 1; i >= 0 && seen.size < limit; i--) {
    const value: unknown = values[i]
    if (typeof value !== 'string') continue
    const item = value.trim()
    if (allow(item)) seen.add(item)
  }
  return Array.from(seen).reverse()
}

export function sanitizeCurationSourceKeys(value: unknown): string[] {
  return orderedRecent(value, MAX_SOURCE_RULES, isCurationSourceKey)
}

export function sanitizeCategoryExclusions(value: unknown): Record<string, string[]> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: Record<string, string[]> = {}
  let custom = 0
  for (const [key, items] of Object.entries(value)) {
    if (!isCurationCategoryKey(key)) continue
    const customKey = !CATEGORY_KEYS.has(key)
    if (customKey && custom >= MAX_CUSTOM_BUCKETS) continue
    const ids = orderedRecent(items, MAX_CATEGORY_EXCLUSIONS, (id) => id.length > 0 && id.length <= 256 && !/[\u0000-\u001f\u007f]/.test(id))
    if (ids.length) {
      result[key] = ids
      if (customKey) custom += 1
    }
  }
  return result
}
