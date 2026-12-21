/** Renderer-only numbers must describe observed state; an untested source is not healthy. */
export function sourceHealthState(total: number, synced: number, healthy: number): 'waiting' | 'all' | 'partial' | 'unavailable' {
  return total <= 0 || synced <= 0 ? 'waiting' : healthy === total ? 'all' : healthy > 0 ? 'partial' : 'unavailable'
}
export function topicHeatScore(heatIndex: number): number | undefined {
  return Number.isFinite(heatIndex) ? Math.max(0, Math.min(100, Math.round(heatIndex))) : undefined
}
export function readerTopicHeat(url: string, topic?: {heatIndex: number; sourceUrls: readonly string[]}): number | undefined {
  return topic?.sourceUrls.includes(url) ? topicHeatScore(topic.heatIndex) : undefined
}
