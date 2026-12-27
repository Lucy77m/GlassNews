export type WatchlistSavedView = 'saved' | 'local' | 'history'

const WATCHLIST_SAVED_VIEW_EVENT = 'gn-watchlist-saved-view'
const OPEN_LOCAL_DOC_EVENT = 'gn-open-local-doc'

let pendingView: WatchlistSavedView | null = null
let pendingLocalDocId: string | null = null

/** 指令台 / 外部入口请求打开「关注与收藏」的指定子视图（收藏文章 / 本地文档 / 最近阅读）。 */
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
    if (detail === 'saved' || detail === 'local' || detail === 'history') listener(detail)
  }
  window.addEventListener(WATCHLIST_SAVED_VIEW_EVENT, handler)
  return () => window.removeEventListener(WATCHLIST_SAVED_VIEW_EVENT, handler)
}

/** 请求在「关注与收藏 → 本地文档」中以完整精读舱打开指定本地文档。 */
export function requestOpenLocalDoc(docId: string): void {
  const cleanId = String(docId ?? '').trim().replace(/^local-doc:\/\//i, '')
  if (!cleanId) return
  pendingView = 'local'
  pendingLocalDocId = cleanId
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<string>(OPEN_LOCAL_DOC_EVENT, { detail: cleanId }))
  }
}

export function consumePendingLocalDocId(): string | null {
  const id = pendingLocalDocId
  pendingLocalDocId = null
  return id
}

export function subscribeOpenLocalDoc(listener: (docId: string) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (event: Event) => {
    const id = String((event as CustomEvent<string>).detail ?? '').trim()
    if (id) listener(id)
  }
  window.addEventListener(OPEN_LOCAL_DOC_EVENT, handler)
  return () => window.removeEventListener(OPEN_LOCAL_DOC_EVENT, handler)
}
