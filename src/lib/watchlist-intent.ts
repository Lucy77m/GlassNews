import type { LocalDocPassageTarget } from '@/lib/library-passage-jump'

export type WatchlistSavedView = 'saved' | 'local' | 'history'

const WATCHLIST_SAVED_VIEW_EVENT = 'gn-watchlist-saved-view'
const OPEN_LOCAL_DOC_EVENT = 'gn-open-local-doc'
const OPEN_SAVED_ARTICLE_EVENT = 'gn-open-saved-article'
const OPEN_HIGHLIGHT_EVENT = 'gn-open-highlight'
const OPEN_DOSSIER_EVENT = 'gn-open-dossier'
const OPEN_TOPIC_EVENT = 'gn-open-topic'

export interface OpenHighlightPayload {
  highlightId: string
  articleUrl?: string
}

export interface OpenLocalDocOptions {
  findTerm?: string
}

let pendingView: WatchlistSavedView | null = null
let pendingLocalDocTarget: LocalDocPassageTarget | null = null
let pendingDossierId: string | null = null
let localDocRequestSeq = 0

/** 指令台 / 外部入口请求打开「关注与收藏」的指定子视图（收藏文章 / 本地文档 / 最近阅读）。 */
export function requestWatchlistSavedView(view: WatchlistSavedView): void {
  pendingView = view
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<WatchlistSavedView>(WATCHLIST_SAVED_VIEW_EVENT, { detail: view }))
  }
}

/**
 * 只读待办意图，供 useState 初始化使用：React 可能丢弃并重跑首次渲染，
 * 初始化里若直接取走，重跑时就只剩默认页。挂载完成或事件送达后再 consume。
 */
export const peekWatchlistSavedView = (): WatchlistSavedView | null => pendingView
export const peekPendingLocalDocId = (): string | null => pendingLocalDocTarget?.docId ?? null
export const peekPendingLocalDocTarget = (): LocalDocPassageTarget | null => pendingLocalDocTarget
export const peekPendingDossierId = (): string | null => pendingDossierId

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

/** 请求在「关注与收藏 → 本地文档」中以完整精读舱打开指定本地文档，正文命中时附带查找词。 */
export function requestOpenLocalDoc(docId: string, options?: OpenLocalDocOptions): void {
  const cleanId = String(docId ?? '').trim().replace(/^local-doc:\/\//i, '')
  if (!cleanId) return
  const cleanTerm = options?.findTerm?.trim()
  const target: LocalDocPassageTarget = {
    docId: cleanId,
    ...(cleanTerm ? { findTerm: cleanTerm } : {}),
    requestId: ++localDocRequestSeq,
  }
  pendingView = 'local'
  pendingLocalDocTarget = target
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<LocalDocPassageTarget>(OPEN_LOCAL_DOC_EVENT, { detail: target }))
  }
}

export function consumePendingLocalDocId(): string | null {
  const id = pendingLocalDocTarget?.docId ?? null
  pendingLocalDocTarget = null
  return id
}

export function consumePendingLocalDocTarget(): LocalDocPassageTarget | null {
  const target = pendingLocalDocTarget
  pendingLocalDocTarget = null
  return target
}

export function subscribeOpenLocalDoc(
  listener: (docId: string, target: LocalDocPassageTarget) => void,
): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<LocalDocPassageTarget | string>).detail
    if (typeof detail === 'string') {
      const id = detail.trim()
      if (id) listener(id, { docId: id, requestId: ++localDocRequestSeq })
      return
    }
    const id = String(detail?.docId ?? '').trim()
    if (id) listener(id, { ...detail, docId: id })
  }
  window.addEventListener(OPEN_LOCAL_DOC_EVENT, handler)
  return () => window.removeEventListener(OPEN_LOCAL_DOC_EVENT, handler)
}

/** A saved citation opens its workspace record, never a browser tab. */
export function requestOpenSavedArticle(url: string): void {
  if (typeof window === 'undefined' || !url.trim()) return
  window.dispatchEvent(new CustomEvent<string>(OPEN_SAVED_ARTICLE_EVENT, { detail: url.trim() }))
}

export function subscribeOpenSavedArticle(listener: (url: string) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (event: Event) => {
    const url = (event as CustomEvent<unknown>).detail
    if (typeof url === 'string' && url.trim()) listener(url.trim())
  }
  window.addEventListener(OPEN_SAVED_ARTICLE_EVENT, handler)
  return () => window.removeEventListener(OPEN_SAVED_ARTICLE_EVENT, handler)
}

/** 请求应用内跳往指定划词高亮（或高亮列表顶部）。 */
export function requestOpenHighlight(highlightId = '', articleUrl?: string): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent<OpenHighlightPayload>(OPEN_HIGHLIGHT_EVENT, {
      detail: { highlightId: highlightId.trim(), ...(articleUrl ? { articleUrl } : {}) },
    }),
  )
}

export function subscribeOpenHighlight(listener: (payload: OpenHighlightPayload) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<OpenHighlightPayload>).detail
    if (detail) listener(detail)
  }
  window.addEventListener(OPEN_HIGHLIGHT_EVENT, handler)
  return () => window.removeEventListener(OPEN_HIGHLIGHT_EVENT, handler)
}

/** 请求应用内跳往指定选题单。 */
export function requestOpenDossier(dossierId: string): void {
  const cleanId = String(dossierId ?? '').trim()
  if (!cleanId) return
  pendingDossierId = cleanId
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<string>(OPEN_DOSSIER_EVENT, { detail: cleanId }))
  }
}

export function consumePendingDossierId(): string | null {
  const id = pendingDossierId
  pendingDossierId = null
  return id
}

export function subscribeOpenDossier(listener: (dossierId: string) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (event: Event) => {
    const id = String((event as CustomEvent<string>).detail ?? '').trim()
    if (id) listener(id)
  }
  window.addEventListener(OPEN_DOSSIER_EVENT, handler)
  return () => window.removeEventListener(OPEN_DOSSIER_EVENT, handler)
}

/** 请求应用内跳往实时热点指定议题。 */
export function requestOpenTopic(topicId: string): void {
  const cleanId = String(topicId ?? '').trim()
  if (!cleanId || typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<string>(OPEN_TOPIC_EVENT, { detail: cleanId }))
}

export function subscribeOpenTopic(listener: (topicId: string) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (event: Event) => {
    const id = String((event as CustomEvent<string>).detail ?? '').trim()
    if (id) listener(id)
  }
  window.addEventListener(OPEN_TOPIC_EVENT, handler)
  return () => window.removeEventListener(OPEN_TOPIC_EVENT, handler)
}

const OPEN_TRACKS_EVENT = 'gn-open-watch-tracks'
let pendingTracks = false

/** 请求打开「关注与追踪 → 个人追踪轨」。页面未挂载时先记下，挂载后取走。 */
export function requestWatchlistTracks(): void {
  pendingTracks = true
  if (typeof window !== 'undefined') window.dispatchEvent(new window.Event(OPEN_TRACKS_EVENT))
}

export const peekWatchlistTracks = (): boolean => pendingTracks
export function consumeWatchlistTracks(): void { pendingTracks = false }

export function subscribeWatchlistTracks(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(OPEN_TRACKS_EVENT, listener)
  return () => window.removeEventListener(OPEN_TRACKS_EVENT, listener)
}
