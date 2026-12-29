import type { Platform, SourceItem } from '@/contracts/glassnews'
import type { ReadingProgress } from '@/contracts/r8'
import type { ReadingHistoryEntry } from '@/contracts/r23'
import { ALL_ADAPTER_CATALOG } from '@/contracts/desktop-adapter-catalog'
import { normalizeReadUrl } from '@/lib/read-state-keys'

export const CONTINUE_READING_LIMIT = 5
export type ReadingResumeIntent = { progress: ReadingProgress; nonce: number }
export type ContinueReadingEntry = { progress: ReadingProgress; source: SourceItem; topicId?: string }
const knownPlatforms = new Set<string>([...ALL_ADAPTER_CATALOG.map(({ id }) => id), 'rss', 'manual', 'reddit', 'x', 'hf_papers', 'polymarket', 'zhihu_daily'])

function parseArticleUrl(raw: string): URL | undefined {
  try {
    const url = new URL(raw)
    return /^(http|https):$/.test(url.protocol) && !url.username && !url.password ? url : undefined
  } catch {
    return undefined
  }
}

function partialProgress(progress: ReadingProgress) {
  return Number.isFinite(progress.scrollRatio) && progress.scrollRatio >= 0.05 && progress.scrollRatio <= 0.9
}

export function matchingResumeProgress(intent: ReadingResumeIntent | undefined, url: string): ReadingProgress | undefined {
  const key = normalizeReadUrl(url)
  const progress = intent?.progress
  return key && progress && partialProgress(progress) && normalizeReadUrl(progress.articleUrl) === key &&
    progress.normalizedUrl === key && parseArticleUrl(progress.articleUrl) ? progress : undefined
}

export function selectContinueReading(entries: readonly ReadingProgress[], history: readonly ReadingHistoryEntry[] = []): ContinueReadingEntry[] {
  const recent = entries.filter((entry) => partialProgress(entry) && Number.isFinite(Date.parse(entry.updatedAt)))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.normalizedUrl.localeCompare(b.normalizedUrl))
  const metadata = new Map(history.map((row) => [row.normalizedUrl, row]))
  const selected = new Map<string, ContinueReadingEntry>()
  for (const progress of recent) {
    const url = parseArticleUrl(progress.articleUrl)
    const key = normalizeReadUrl(progress.articleUrl)
    if (!url || !key || key !== progress.normalizedUrl || selected.has(key)) continue
    const match = metadata.get(key)
    const platform = match && knownPlatforms.has(match.platform) ? match.platform as Platform : 'manual'
    const title = match?.title.trim() || (url.hostname + (url.pathname === '/' ? '' : url.pathname))
    selected.set(key, {
      progress,
      ...(match?.topicId ? { topicId: match.topicId } : {}),
      source: {
        id: 'reading-progress:' + url.host + url.pathname, url: progress.articleUrl, title, excerpt: '',
        platform, region: 'global', ...(match?.sourceLabel ? { sourceLabel: match.sourceLabel } : {}),
        publishedAt: '', timeBasis: 'unknown', engagementScore: 0, sentiment: 'neutral',
      },
    })
    if (selected.size === CONTINUE_READING_LIMIT) break
  }
  return [...selected.values()]
}

export function resolveResumeOffset(progress: ReadingProgress, maxScroll: number, blockTop?: number): number {
  const max = Number.isFinite(maxScroll) ? Math.max(0, maxScroll) : 0
  const fallback = progress.scrollTop > 0 ? progress.scrollTop : Math.round(max * progress.scrollRatio)
  const target = blockTop !== undefined && Number.isFinite(blockTop) ? blockTop : fallback
  return Math.max(0, Math.min(max, Number.isFinite(target) ? target : 0))
}
