import type { SourceItem } from '@/contracts/glassnews'
import type { SavedArticleItem } from '@/contracts/workspace'

export function savedToSourceItem(item: SavedArticleItem): SourceItem {
  return {
    id: item.id,
    platform: item.platform,
    sourceLabel: item.sourceLabel,
    region: 'cn',
    title: item.title,
    excerpt: item.excerpt || item.title,
    url: item.url,
    publishedAt: item.publishedAt,
    engagementScore: 0,
    sentiment: 'neutral',
  }
}
