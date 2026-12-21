import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { ReadingProgress } from '@/contracts/r8'
import { getPlatformAdapter } from '@/platform'
import { matchingResumeProgress, resolveResumeOffset, type ReadingResumeIntent } from '@/lib/continue-reading'

function savedOffset(el: HTMLDivElement, progress: ReadingProgress): number {
  const blockIndex = Number.isSafeInteger(progress.blockIndex) && progress.blockIndex > 0 ? progress.blockIndex : 0
  const block = blockIndex ? el.querySelector<HTMLElement>(`[data-block-index="${blockIndex}"]`) : undefined
  const blockTop = block ? el.scrollTop + block.getBoundingClientRect().top - el.getBoundingClientRect().top : undefined
  return resolveResumeOffset(progress, el.scrollHeight - el.clientHeight, blockTop)
}

export function useReadingProgress(
  articleUrl: string,
  scrollRef: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  explicitResume?: ReadingResumeIntent,
) {
  const [scrollRatio, setScrollRatio] = useState(0)
  const [savedProgress, setSavedProgress] = useState<ReadingProgress | null>(null)
  const [resumeDismissed, setResumeDismissed] = useState(false)
  const saveTimerRef = useRef<number | null>(null)
  const lastSavedRatioRef = useRef(-1)
  const appliedResume = useRef<number | undefined>(undefined)
  const programmaticRatio = useRef<number | undefined>(undefined)
  const explicitProgress = matchingResumeProgress(explicitResume, articleUrl)

  useEffect(() => {
    setScrollRatio(0)
    setSavedProgress(null)
    setResumeDismissed(false)
    lastSavedRatioRef.current = -1
    programmaticRatio.current = undefined
    if (!enabled || !articleUrl.trim() || explicitProgress) return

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
  }, [articleUrl, enabled, explicitProgress])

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
      }).catch(() => {})
    }

    const handleScroll = () => {
      const ratio = computeRatio()
      setScrollRatio(ratio)
      if (programmaticRatio.current !== undefined) {
        const programmatic = Math.abs(ratio - programmaticRatio.current) < 0.002
        programmaticRatio.current = undefined
        if (programmatic) return
      }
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

  useEffect(() => {
    const nonce = explicitResume?.nonce
    if (!enabled || !explicitProgress || nonce === undefined || appliedResume.current === nonce) return
    const frame = window.requestAnimationFrame(() => {
      const el = scrollRef.current
      if (!el) return
      const max = Math.max(0, el.scrollHeight - el.clientHeight)
      const top = savedOffset(el, explicitProgress)
      const ratio = max > 24 ? top / max : 0
      appliedResume.current = nonce
      programmaticRatio.current = ratio
      lastSavedRatioRef.current = ratio
      el.scrollTop = top
      setScrollRatio(ratio)
      setResumeDismissed(true)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [enabled, explicitProgress, explicitResume?.nonce, scrollRef])

  const resumeReading = useCallback(() => {
    const el = scrollRef.current
    if (!el || !savedProgress) return
    el.scrollTo({ top: savedOffset(el, savedProgress), behavior: 'smooth' })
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
