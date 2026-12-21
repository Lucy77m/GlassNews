import { useEffect, type RefObject } from 'react'
import type { SourceItem } from '@/contracts/glassnews'
import type { ReaderWebState, ArticleDocument } from '@/contracts/backend'
import type { ReadingResumeIntent } from '@/lib/continue-reading'
import { displaySourceName } from '@/lib/format'
import { useReadingHistoryRecorder } from '@/lib/use-reading-history-recorder'
import { useReadingProgress } from '@/lib/use-reading-progress'
import { welcomeProgress } from '@/lib/welcome-progress'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'

export function useArticleReadingActivity({
  activeSource, bodyScrollRef, doc, inWebMode, loading, resumeIntent, fallbackSummary,
  webState, effectiveWebViewSuppressed, settings, displayTitle,
}: {
  activeSource: SourceItem
  bodyScrollRef: RefObject<HTMLDivElement | null>
  doc: ArticleDocument | null
  inWebMode: boolean
  loading: boolean
  resumeIntent?: ReadingResumeIntent
  fallbackSummary: string | null
  webState: ReaderWebState | null
  effectiveWebViewSuppressed: boolean
  settings?: SettingsV1
  displayTitle: string
}) {
  const { scrollRatio, canResume, savedPercent, resumeReading, dismissResume } = useReadingProgress(
    activeSource.url,
    bodyScrollRef,
    !inWebMode && !loading && Boolean(doc && doc.blocks.length > 0),
    resumeIntent,
  )

  const readable = inWebMode ? Boolean(webState?.visible && !webState.loading && !webState.error)
    : !loading && Boolean(doc?.blocks.length || fallbackSummary?.trim())
  useEffect(() => {
    if (effectiveWebViewSuppressed || !readable || !activeSource.url) return
    const timer = window.setTimeout(() => welcomeProgress.article(activeSource.url), 1200)
    return () => window.clearTimeout(timer)
  }, [activeSource.url, readable, effectiveWebViewSuppressed])

  useReadingHistoryRecorder({
    url: activeSource.url,
    title: displayTitle || activeSource.title,
    platform: activeSource.platform,
    sourceLabel: displaySourceName(activeSource),
    progressRatio: scrollRatio,
    enabled: settings?.reading.recordHistory !== false && !inWebMode && !loading,
  })
  return { scrollRatio, canResume, savedPercent, resumeReading, dismissResume }
}
