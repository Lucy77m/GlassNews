import type { TranslationTargetLang } from '@/contracts/translation'
import type { MobileArticleResult } from '@/mobile/engine'
import type { MobileSettings } from '@/mobile/storage'
import type { TranslationDisplayMode } from './MobileReaderBlocks'
import { MobileReaderToolsBar, type MobileReaderPodcastInfo } from './MobileReaderToolsBar'
import type { MobileTranslateFn } from './time-format'

interface MobileReaderHeaderProps {
  article: MobileArticleResult | null
  title: string
  settings: MobileSettings
  isBookmarked: boolean
  readingMinutes: number
  translating: boolean
  aiBusy: boolean
  aiSummary: string | null
  translationsActive: boolean
  displayMode: TranslationDisplayMode
  targetLang: TranslationTargetLang
  ttsAvailable: boolean
  podcast: MobileReaderPodcastInfo | null
  t: MobileTranslateFn
  onTranslate: (lang?: TranslationTargetLang) => void
  onAiSummary: () => void
  onStartTts: () => void
  onPlayPodcast: () => void
  onBookmark: () => void
  onPinOffline: () => void
  onShare: () => void
  onOpenOriginal: () => void
  onSetDisplayMode: (mode: TranslationDisplayMode) => void
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
}

/** Reader header card: masthead title + honest meta line + deep-water tools bar. */
export function MobileReaderHeader(props: MobileReaderHeaderProps) {
  const { article, title, readingMinutes, t } = props
  return (
    <div className="gn-mobile-card space-y-2.5 p-4">
      <h2 className="gn-mobile-masthead-title text-xl font-semibold leading-snug">
        {article?.title || title}
      </h2>
      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
        {article?.siteName ? <span>{article.siteName}</span> : null}
        {article?.byline ? <span>· {article.byline}</span> : null}
        {readingMinutes > 0 ? (
          <span>· {t('mobile.a3.reader.minutes', { minutes: readingMinutes })}</span>
        ) : null}
      </div>
      <MobileReaderToolsBar
        article={props.article}
        settings={props.settings}
        isBookmarked={props.isBookmarked}
        translating={props.translating}
        aiBusy={props.aiBusy}
        aiSummary={props.aiSummary}
        translationsActive={props.translationsActive}
        displayMode={props.displayMode}
        targetLang={props.targetLang}
        ttsAvailable={props.ttsAvailable}
        podcast={props.podcast}
        t={props.t}
        onTranslate={props.onTranslate}
        onAiSummary={props.onAiSummary}
        onStartTts={props.onStartTts}
        onPlayPodcast={props.onPlayPodcast}
        onBookmark={props.onBookmark}
        onPinOffline={props.onPinOffline}
        onShare={props.onShare}
        onOpenOriginal={props.onOpenOriginal}
        onSetDisplayMode={props.onSetDisplayMode}
        onUpdateSettings={props.onUpdateSettings}
      />
    </div>
  )
}
