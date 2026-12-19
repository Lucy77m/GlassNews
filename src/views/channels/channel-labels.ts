import type { Platform, SourceItem } from '@/contracts/glassnews'
import { tr } from '@/i18n/runtime'

export const getTitle = (item: SourceItem) => item.title
export const getKey = (item: SourceItem) => item.id

export function previewKey(platform: Platform, sourceLabel?: string): string {
  return `${platform}::${sourceLabel ?? ''}`
}

export function heatLabel(item: SourceItem): string {
  const raw = item.heatRaw?.trim()
  if (raw) return raw
  if (item.engagementScore <= 0) return ''
  return item.engagementScore >= 10000
    ? tr('channels.million', { v0: (item.engagementScore / 10000).toFixed(1) })
    : String(Math.round(item.engagementScore))
}
