import { useEffect, useRef } from 'react'
import { getR23Bridge } from '@/platform/r23-bridge'

/** 最近阅读防抖时长：避免滚动逐帧写入与进度抖动。 */
export const READING_HISTORY_DEBOUNCE_MS = 1200

export interface ReadingHistoryRecorderInput {
  url: string
  title: string
  platform?: string
  sourceLabel?: string
  topicId?: string
  progressRatio?: number
  enabled?: boolean
}

function isRecordableUrl(raw: string): boolean {
  return /^(https?:\/\/|local-doc:\/\/)/i.test(raw.trim())
}

/**
 * 文章精读时防抖记录最近阅读历史与进度：每次进入记一次访问，
 * 同一篇后续进度更新只刷新进度不重复累加访问次数；卸载/变更时清理定时器。
 */
export function useReadingHistoryRecorder(input: ReadingHistoryRecorderInput): void {
  const latestRef = useRef(input)
  useEffect(() => {
    latestRef.current = input
  })
  const timerRef = useRef<number | null>(null)
  const lastKeyRef = useRef('')
  const visitedRef = useRef<Set<string>>(new Set())

  const {
    url, title, platform, sourceLabel, topicId, progressRatio, enabled,
  } = input

  useEffect(() => {
    if (enabled === false) return
    const cleanUrl = String(url ?? '').trim()
    if (!isRecordableUrl(cleanUrl)) return
    const bridge = getR23Bridge()
    if (!bridge?.readingHistory?.record) return
    const ratioRaw = Number(progressRatio ?? 0)
    const ratio = Number.isFinite(ratioRaw)
      ? Math.min(1, Math.max(0, Math.round(ratioRaw * 100) / 100))
      : 0
    const key = `${cleanUrl}|${String(title ?? '').trim()}|${ratio}`
    if (key === lastKeyRef.current) return
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      const current = latestRef.current
      if (current.enabled === false) return
      const targetUrl = String(current.url ?? '').trim()
      if (!isRecordableUrl(targetUrl)) return
      const countVisit = !visitedRef.current.has(targetUrl)
      lastKeyRef.current = key
      visitedRef.current.add(targetUrl)
      const curRatioRaw = Number(current.progressRatio ?? 0)
      const curRatio = Number.isFinite(curRatioRaw)
        ? Math.min(1, Math.max(0, Math.round(curRatioRaw * 100) / 100))
        : 0
      void bridge.readingHistory
        .record({
          url: targetUrl,
          title: String(current.title ?? '').trim().slice(0, 300),
          ...(current.platform ? { platform: String(current.platform).slice(0, 64) } : {}),
          ...(current.sourceLabel ? { sourceLabel: String(current.sourceLabel).slice(0, 80) } : {}),
          ...(current.topicId ? { topicId: String(current.topicId).slice(0, 80) } : {}),
          progressRatio: curRatio,
          countVisit,
        })
        .catch(() => {})
    }, READING_HISTORY_DEBOUNCE_MS)
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [url, title, platform, sourceLabel, topicId, progressRatio, enabled])
}
