export type WatchlistSavedView = 'saved' | 'history'

const WATCHLIST_SAVED_VIEW_EVENT = 'gn-watchlist-saved-view'

let pendingView: WatchlistSavedView | null = null

/** 指令台 / 外部入口请求打开「关注与收藏」的指定子视图（收藏文章 / 最近阅读）。 */
export function requestWatchlistSavedView(view: WatchlistSavedView): void {
  pendingView = view
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<WatchlistSavedView>(WATCHLIST_SAVED_VIEW_EVENT, { detail: view }))
  }
}

export function consumeWatchlistSavedView(): WatchlistSavedView | null {
  const view = pendingView
  pendingView = null
  return view
}

export function subscribeWatchlistSavedView(
  listener: (view: WatchlistSavedView) => void,
): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<WatchlistSavedView>).detail
    if (detail === 'saved' || detail === 'history') listener(detail)
  }
  window.addEventListener(WATCHLIST_SAVED_VIEW_EVENT, handler)
  return () => window.removeEventListener(WATCHLIST_SAVED_VIEW_EVENT, handler)
}
