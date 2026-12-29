import { DEFAULT_CN_RSS_PRESETS as cn, DEFAULT_GLOBAL_RSS_PRESETS as global, type GlobalRssPreset } from './rss-catalog'
import { desktopEnabled, desktopFeeds } from './desktop-feed-policy'
export type { GlobalRssPreset } from './rss-catalog'

function presets(rows: GlobalRssPreset[]) {
  return desktopFeeds(rows).map(row => ({ ...row, enabled: desktopEnabled(row.id, row.enabled) }))
}
export const DEFAULT_CN_RSS_PRESETS = presets(cn)
export const DEFAULT_GLOBAL_RSS_PRESETS = presets(global)
