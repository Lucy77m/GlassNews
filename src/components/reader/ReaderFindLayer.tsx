import { useEffect, useRef, useState } from 'react'
import type { ReaderWebFindResult } from '@/contracts/r20'
import { ArticleFindBar } from './ArticleFindBar'

interface ReaderWebFindApi {
  findInPage(query: string, options?: { forward?: boolean; findNext?: boolean }): Promise<number>
  stopFind?(action?: 'clearSelection' | 'keepSelection' | 'activateSelection'): Promise<boolean>
  onFindResult?(callback: (result: ReaderWebFindResult) => void): () => void
}

export interface ReaderFindLayerProps {
  open: boolean
  inWebMode: boolean
  webApi?: ReaderWebFindApi
  query: string
  matchCount: number
  activeIndex: number
  focusNonce?: number
  onQueryChange(next: string): void
  onNext(): void
  onPrev(): void
  onClose(): void
}

/**
 * 统一查找条：纯文本阅读走本地高亮，原貌网页模式复用同一 ArticleFindBar 驱动主进程原生 findInPage。
 * 通过 requestId 单调过滤过期结果，避免快速输入时旧查询覆盖新查询匹配数。
 */
export function ReaderFindLayer(props: ReaderFindLayerProps) {
  const { open, inWebMode, webApi, query } = props
  const [webState, setWebState] = useState({ matches: 0, activeIndex: 0 })
  const latestRequestRef = useRef(0)

  useEffect(() => {
    if (!inWebMode || !webApi?.onFindResult) return
    return webApi.onFindResult((result) => {
      if (result.requestId < latestRequestRef.current) return
      setWebState({
        matches: Math.max(0, result.matches),
        activeIndex: Math.max(0, result.activeMatchOrdinal - 1),
      })
    })
  }, [inWebMode, webApi])

  useEffect(() => {
    if (!inWebMode || !webApi || !open) return
    const text = query.trim()
    if (!text) {
      latestRequestRef.current = 0
      setWebState({ matches: 0, activeIndex: 0 })
      void webApi.stopFind?.('clearSelection').catch(() => {})
      return
    }
    let cancelled = false
    void webApi
      .findInPage(text, { forward: true, findNext: false })
      .then((requestId) => {
        if (cancelled) return
        if (typeof requestId === 'number' && requestId > latestRequestRef.current) {
          latestRequestRef.current = requestId
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [inWebMode, webApi, open, query])

  useEffect(() => {
    if (!inWebMode || !webApi || open) return
    latestRequestRef.current = 0
    setWebState({ matches: 0, activeIndex: 0 })
    void webApi.stopFind?.('clearSelection').catch(() => {})
  }, [inWebMode, webApi, open])

  useEffect(
    () => () => {
      if (inWebMode) void webApi?.stopFind?.('clearSelection').catch(() => {})
    },
    [inWebMode, webApi],
  )

  if (!open) return null

  const go = (forward: boolean) => {
    if (!inWebMode) return
    void webApi
      ?.findInPage(query.trim(), { forward, findNext: true })
      .then((requestId) => {
        if (typeof requestId === 'number' && requestId > latestRequestRef.current) {
          latestRequestRef.current = requestId
        }
      })
      .catch(() => {})
  }

  return (
    <ArticleFindBar
      query={query}
      matchCount={inWebMode ? webState.matches : props.matchCount}
      activeIndex={inWebMode ? webState.activeIndex : props.activeIndex}
      focusNonce={props.focusNonce}
      onQueryChange={props.onQueryChange}
      onNext={inWebMode ? () => go(true) : props.onNext}
      onPrev={inWebMode ? () => go(false) : props.onPrev}
      onClose={props.onClose}
    />
  )
}
