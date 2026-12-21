import type { ChannelEntry } from './channel-directory'
import type { BackendChannelPreview } from '@/contracts/backend'

/** A successful poll is not a newly published article. Prefer cached story evidence when available. */
export function newsstandUpdatedAt(entry: ChannelEntry, preview?: BackendChannelPreview): string | null {
  const times = preview
    ? [preview.lastUpdatedAt, ...preview.items.flatMap(item => [item.sourceUpdatedAt, item.publishedAt])]
    : [entry.lastUpdatedAt]
  let latest = Number.NEGATIVE_INFINITY
  let stamp: string | null = null
  for (const time of times) {
    const value = time ? Date.parse(time) : NaN
    if (time && value > latest) { latest = value; stamp = time }
  }
  return stamp
}

export function groupNewsstandEntries(entries: ChannelEntry[], pinnedKeys: string[], previews: Record<string, BackendChannelPreview>) {
  const entriesByKey = new Map(entries.map(entry => [entry.key, entry]))
  const pinned: ChannelEntry[] = []
  for (const key of pinnedKeys) {
    const entry = entriesByKey.get(key)
    if (entry) { pinned.push(entry); entriesByKey.delete(key) }
  }
  const latest = Array.from(entriesByKey.values(), entry => ({
    entry, time: Date.parse(newsstandUpdatedAt(entry, previews[entry.key]) ?? '') || 0,
  })).sort((a, b) => b.time - a.time || a.entry.key.localeCompare(b.entry.key)).map(({ entry }) => entry)
  return { pinned, latest }
}
