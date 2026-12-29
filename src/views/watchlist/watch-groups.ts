import type { WatchTab } from './WatchlistView'

/** 侧栏四组。旧目标值全部保留，组内由列表栏顶的分段切换。 */
export type WatchGroup = 'topics' | 'saved' | 'local' | 'highlights'

export function watchGroupOf(tab: WatchTab): WatchGroup {
  if (tab === 'history') return 'saved'
  if (tab === 'dossiers') return 'highlights'
  return tab
}
