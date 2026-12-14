import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { ReadingProgress } from '@/contracts/r8'
import { getPlatformAdapter } from '@/platform'

export function useReadingProgress(
  articleUrl: string,
  scrollRef: RefObject<HTMLDivElement | null>,
  enabled: boolean,
) {
  const [scrollRatio, setScrollRatio] = useState(0)
  const [savedProgress, setSavedProgress] = useState<ReadingProgress | null>(null)
  const [resumeDismissed, setResumeDismissed] = useState(false)
  const saveTimerRef = useRef<number | null>(null)
  const lastSavedRatioRef = useRef(-1)

  useEffect(() => {
    setScrollRatio(0)
    setSavedProgress(null)
    setResumeDismissed(false)
    lastSavedRatioRef.current = -1
    if (!enabled || !articleUrl.trim()) return

    let active = true
    const adapter = getPlatformAdapter()
    void adapter.readingProgress
      .get(articleUrl)
      .then((progress) => {
        if (!active) return
        if (progress && progress.scrollRatio >= 0.08 && progress.scrollRatio < 0.96) {
          setSavedProgress(progress)
        }
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [articleUrl, enabled])

  useEffect(() => {
    const el = scrollRef.current
    if (!enabled || !el || !articleUrl.trim()) return

    const computeRatio = () => {
      const maxScroll = el.scrollHeight - el.clientHeight
      if (maxScroll <= 24) return 0
      return Math.min(1, Math.max(0, el.scrollTop / maxScroll))
    }

    const detectBlockIndex = () => {
      const nodes = el.querySelectorAll<HTMLElement>('[data-block-index]')
      const containerTop = el.getBoundingClientRect().top
      let current = 0
      for (const node of nodes) {
        const rect = node.getBoundingClientRect()
        if (rect.top - containerTop <= 80) {
          const parsed = Number(node.dataset.blockIndex)
          if (Number.isFinite(parsed)) current = parsed
        } else {
          break
        }
      }
      return current
    }

    const persistNow = () => {
      const ratio = computeRatio()
      if (Math.abs(ratio - lastSavedRatioRef.current) < 0.02 && ratio < 0.98) return
      lastSavedRatioRef.current = ratio
      const adapter = getPlatformAdapter()
      void adapter.readingProgress.save({
        articleUrl,
        scrollRatio: ratio,
        blockIndex: detectBlockIndex(),
        scrollTop: Math.round(el.scrollTop),
      })
    }

    const handleScroll = () => {
      const ratio = computeRatio()
      setScrollRatio(ratio)
      if (ratio > 0.06) {
        setResumeDismissed(true)
      }
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
      }
      saveTimerRef.current = window.setTimeout(persistNow, 600)
    }

    el.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', handleScroll)
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
    }
  }, [articleUrl, enabled, scrollRef])

  const resumeReading = useCallback(() => {
    const el = scrollRef.current
    if (!el || !savedProgress) return
    const targetBlock = el.querySelector<HTMLElement>(
      `[data-block-index="${savedProgress.blockIndex}"]`,
    )
    if (targetBlock && savedProgress.blockIndex > 0) {
      targetBlock.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else {
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
      const targetTop =
        savedProgress.scrollTop > 0
          ? Math.min(maxScroll, savedProgress.scrollTop)
          : Math.round(maxScroll * savedProgress.scrollRatio)
      el.scrollTo({ top: targetTop, behavior: 'smooth' })
    }
    setResumeDismissed(true)
  }, [savedProgress, scrollRef])

  const dismissResume = useCallback(() => {
    setResumeDismissed(true)
  }, [])

  return {
    scrollRatio,
    canResume: Boolean(savedProgress && !resumeDismissed),
    savedPercent: savedProgress ? Math.round(savedProgress.scrollRatio * 100) : 0,
    resumeReading,
    dismissResume,
  }
}
