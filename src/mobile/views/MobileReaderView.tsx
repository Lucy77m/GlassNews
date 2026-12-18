import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bookmark,
  ExternalLink,
  Headphones,
  Languages,
  Lock,
  Pin,
  RefreshCw,
  Share2,
  Sparkles,
  Type,
  Volume2,
} from 'lucide-react'
import type { TranslationTargetLang } from '@/contracts/translation'
import { normalizeArticleUrl, validatePodcastAudio } from '@/core'
import { estimateReadingMinutes } from '@/lib/article-toc'
import { cn } from '@/lib/utils'
import {
  getMobileReadingProgress,
  markItemRead,
  readMobileArticle,
  runMobileReaderAiSummary,
  saveMobileReadingProgress,
  toggleBookmark,
  toggleOfflinePin,
  translateArticleBlocks,
  type CreateMobileHighlightInput,
  type MobileArticleResult,
  type UpdateMobileHighlightInput,
} from '@/mobile/engine'
import type { useMobileAudio } from '@/mobile/hooks/useMobileAudio'
import {
  openOriginalUrl,
  shareMobileArticle,
  type MobileNetworkInfo,
} from '@/mobile/native/device-bridge'
import type {
  MobileBookmarkRow,
  MobileHighlightColor,
  MobileHighlightRow,
  MobileRepository,
  MobileSettings,
  MobileSourceRow,
} from '@/mobile/storage'
import { MobileCommentsPanel } from './MobileCommentsPanel'
import { MobileReaderBlocks, type TranslationDisplayMode } from './MobileReaderBlocks'
import { MobileReaderToolsBar } from './MobileReaderToolsBar'
import { MobileReaderLoginWall } from './MobileReaderLoginWall'
import { MobileReaderHeader } from './MobileReaderHeader'
import type { MobileTranslateFn } from './time-format'

/* i18n-exempt-start: native language endonyms for translation target selector */
const TARGET_LANGS: Array<{ id: TranslationTargetLang; label: string }> = [
  { id: 'zh-CN', label: '中文' },
  { id: 'en', label: 'EN' },
  { id: 'ja', label: '日本語' },
  { id: 'ko', label: '한국어' },
]
/* i18n-exempt-end */

type AudioControllerState = ReturnType<typeof useMobileAudio>

interface MobileReaderViewProps {
  repo: MobileRepository | null
  url: string
  title: string
  topicId?: string | null
  settings: MobileSettings
  bookmarks: MobileBookmarkRow[]
  highlights: MobileHighlightRow[]
  sources: MobileSourceRow[]
  networkInfo: MobileNetworkInfo
  audio: AudioControllerState
  t: MobileTranslateFn
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
  onCreateHighlight: (input: CreateMobileHighlightInput) => Promise<MobileHighlightRow | null>
  onUpdateHighlight: (
    id: string,
    patch: UpdateMobileHighlightInput,
  ) => Promise<MobileHighlightRow | null>
  onDeleteHighlight: (id: string) => Promise<boolean>
  onChanged: () => Promise<void>
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
  onShowToast: (msg: string) => void
}

export function MobileReaderView({
  repo,
  url,
  title,
  topicId,
  settings,
  bookmarks,
  highlights,
  sources,
  networkInfo,
  audio,
  t,
  onOpenReader,
  onCreateHighlight,
  onUpdateHighlight,
  onDeleteHighlight,
  onChanged,
  onUpdateSettings,
  onShowToast,
}: MobileReaderViewProps) {
  const [article, setArticle] = useState<MobileArticleResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [translating, setTranslating] = useState(false)
  const [displayMode, setDisplayMode] = useState<TranslationDisplayMode>('original')
  const [targetLang, setTargetLang] = useState<TranslationTargetLang>(
    settings.defaultTranslationTarget,
  )
  const [translations, setTranslations] = useState<Record<number, string>>({})
  const [scrollPercent, setScrollPercent] = useState(0)
  const [aiSummary, setAiSummary] = useState<string | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const translateAbortRef = useRef<AbortController | null>(null)
  const progressTimerRef = useRef<number | null>(null)
  const restoredUrlRef = useRef<string | null>(null)

  let normUrl = url
  try {
    normUrl = normalizeArticleUrl(url)
  } catch {
    normUrl = url.trim()
  }
  const isBookmarked = bookmarks.some((b) => b.normalized_url === normUrl)

  const articleHighlights = useMemo(
    () => highlights.filter((h) => h.normalized_url === normUrl),
    [highlights, normUrl],
  )

  const matchingPodcast = useMemo(() => {
    const src = sources.find((s) => s.normalized_url === normUrl)
    if (!src?.audio_url) return null
    const checked = validatePodcastAudio({
      url: src.audio_url,
      mime: src.audio_mime ?? undefined,
      durationSec: src.audio_duration_sec ?? undefined,
    })
    return checked
  }, [sources, normUrl])

  const ttsSegments = useMemo(() => {
    if (!article || article.blocks.length === 0) return { paragraphs: [] as string[], blockIndices: [] as number[] }
    const paragraphs: string[] = []
    const blockIndices: number[] = []
    article.blocks.forEach((b, idx) => {
      if (b.type === 'paragraph' || b.type === 'heading' || b.type === 'blockquote') {
        const clean = b.text.trim()
        if (clean) {
          paragraphs.push(clean)
          blockIndices.push(idx)
        }
      }
    })
    return { paragraphs, blockIndices }
  }, [article])

  const activeTtsBlockIndex = useMemo(() => {
    if (audio.state.mode !== 'tts' || audio.state.articleUrl !== url) return null
    return ttsSegments.blockIndices[audio.state.paragraphIndex] ?? null
  }, [audio.state, url, ttsSegments.blockIndices])

  const loadArticle = useCallback(
    async (forceRefresh = false) => {
      if (!repo) return
      setLoading(true)
      try {
        const res = await readMobileArticle(repo, { url, title, topicId, forceRefresh })
        setArticle(res)
        await markItemRead(repo, res.normalizedUrl)
        await onChanged()
      } finally {
        setLoading(false)
      }
    },
    [repo, url, title, topicId, onChanged],
  )

  useEffect(() => {
    setTranslations({})
    setDisplayMode('original')
    restoredUrlRef.current = null
    void loadArticle(false)
    return () => {
      translateAbortRef.current?.abort()
    }
  }, [loadArticle])

  useEffect(() => {
    if (!repo || loading || !article || article.status !== 'ready') return
    if (restoredUrlRef.current === normUrl) return
    restoredUrlRef.current = normUrl
    let active = true
    void getMobileReadingProgress(repo, url).then((row) => {
      if (!active || !row || row.scroll_ratio <= 0.02) return
      window.requestAnimationFrame(() => {
        const maxScroll = Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight,
        )
        if (maxScroll > 120) {
          window.scrollTo({ top: Math.round(maxScroll * row.scroll_ratio) })
          setScrollPercent(Math.round(row.scroll_ratio * 100))
        }
      })
    })
    return () => {
      active = false
    }
  }, [repo, loading, article, normUrl, url])

  useEffect(() => {
    if (!repo || !article || article.status !== 'ready') return
    const onScroll = () => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
      const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll))
      setScrollPercent(Math.round(ratio * 100))
      if (progressTimerRef.current !== null) {
        window.clearTimeout(progressTimerRef.current)
      }
      progressTimerRef.current = window.setTimeout(() => {
        void saveMobileReadingProgress(repo, url, ratio, 0)
        progressTimerRef.current = null
      }, 650)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (progressTimerRef.current !== null) {
        window.clearTimeout(progressTimerRef.current)
        progressTimerRef.current = null
      }
    }
  }, [repo, article, url])

  const handleTranslate = async (nextLang: TranslationTargetLang = targetLang) => {
    if (!repo || !article || article.blocks.length === 0) return
    translateAbortRef.current?.abort()
    const controller = new AbortController()
    translateAbortRef.current = controller
    setTargetLang(nextLang)
    setTranslating(true)
    try {
      const res = await translateArticleBlocks(repo, article.blocks, {
        targetLang: nextLang,
        networkMode: settings.networkMode,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (!res.ok) {
        onShowToast(t('mobile.reader.translationError', { error: res.errorMessage ?? '' }))
        return
      }
      setTranslations(res.translations)
      setDisplayMode('bilingual')
    } finally {
      setTranslating(false)
    }
  }

  const handleStartTts = async (fromBlockIndex?: number) => {
    if (ttsSegments.paragraphs.length === 0) return
    const startIdx =
      fromBlockIndex !== undefined
        ? Math.max(0, ttsSegments.blockIndices.indexOf(fromBlockIndex))
        : 0
    const ok = await audio.startTts({
      articleUrl: url,
      title: article?.title || title,
      paragraphs: ttsSegments.paragraphs,
      startIndex: startIdx,
      lang: settings.locale,
      rate: settings.ttsRate,
    })
    if (!ok) {
      onShowToast(t('mobile.a2.audio.unavailable'))
    }
  }

  const handleSaveHighlight = async (
    blockIndex: number,
    quoteText: string,
    color: MobileHighlightColor,
    note: string,
    existingId?: string,
  ) => {
    if (existingId) {
      await onUpdateHighlight(existingId, { color, note })
    } else {
      await onCreateHighlight({
        articleUrl: url,
        articleTitle: article?.title || title,
        platform: article?.siteName || 'web',
        blockIndex,
        quoteText,
        color,
        note,
      })
    }
    onShowToast(t('mobile.a2.reader.highlightSaved'))
  }

  const handleDeleteHighlight = async (id: string) => {
    await onDeleteHighlight(id)
    onShowToast(t('mobile.a2.reader.highlightDeleted'))
  }

  const handleCopyQuote = (text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text)
    }
    onShowToast(t('mobile.a2.reader.quoteCopied'))
  }

  const handleBookmark = async () => {
    if (!repo) return
    const res = await toggleBookmark(repo, {
      itemKey: normUrl,
      url,
      title: article?.title || title,
      platform: article?.siteName || 'web',
      topicId: topicId ?? null,
      excerpt: article?.excerpt ?? '',
    })
    await onChanged()
    onShowToast(res.bookmarked ? t('mobile.reader.bookmarked') : t('mobile.reader.bookmark'))
  }

  const handlePinOffline = async () => {
    if (!repo || !article) return
    const res = await toggleOfflinePin(repo, article.url)
    setArticle((prev) => (prev ? { ...prev, pinnedOffline: res.pinned } : prev))
    await onChanged()
    onShowToast(res.pinned ? t('mobile.reader.pinnedOffline') : t('mobile.reader.pinOffline'))
  }

  const handleShare = async () => {
    const status = await shareMobileArticle({ title: article?.title || title, url })
    if (status === 'copied') onShowToast(t('mobile.reader.copiedLink'))
  }

  const handlePlayPodcast = () => {
    if (!matchingPodcast) return
    void audio.startPodcast({ audioUrl: matchingPodcast.audioUrl, audioMime: matchingPodcast.audioMime, audioDurationSec: matchingPodcast.audioDurationSec, title: article?.title || title, articleUrl: url, rate: settings.podcastRate })
  }

  const readingMinutes = article?.status === 'ready' ? estimateReadingMinutes(article.blocks).minutes : 0

  const handleAiSummary = async () => {
    if (!repo || aiBusy || !article || article.status !== 'ready') return
    setAiBusy(true)
    try {
      const res = await runMobileReaderAiSummary(repo, {
        title: article.title,
        paragraphs: article.blocks.map((block) => ('text' in block ? block.text : '')).filter(Boolean),
      })
      if (res.ok && res.content) {
        setAiSummary(res.content)
      } else {
        onShowToast(res.errorMessage ?? t('mobile.a3.reader.aiFailed'))
      }
    } finally {
      setAiBusy(false)
    }
  }

  return (
    <article className="space-y-4" aria-label={t('mobile.reader.title')} data-testid="mobile-reader">
      {article?.status === 'ready' ? (
        <div
          className="gn-mobile-progress-track"
          role="progressbar"
          aria-valuenow={scrollPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t('mobile.a2.reader.progressLabel', { percent: scrollPercent })}
          data-testid="reader-progress-bar"
        >
          <div className="gn-mobile-progress-fill" style={{ width: `${scrollPercent}%` }} />
        </div>
      ) : null}

        <MobileReaderHeader
          article={article}
          title={title}
          settings={settings}
          isBookmarked={isBookmarked}
          readingMinutes={readingMinutes}
          translating={translating}
          aiBusy={aiBusy}
          aiSummary={aiSummary}
          translationsActive={Object.keys(translations).length > 0}
          displayMode={displayMode}
          targetLang={targetLang}
          ttsAvailable={ttsSegments.paragraphs.length > 0}
          podcast={matchingPodcast}
          t={t}
          onTranslate={handleTranslate}
          onAiSummary={handleAiSummary}
          onStartTts={handleStartTts}
          onPlayPodcast={handlePlayPodcast}
          onBookmark={handleBookmark}
          onPinOffline={handlePinOffline}
          onShare={handleShare}
          onOpenOriginal={() => void openOriginalUrl(url)}
          onSetDisplayMode={setDisplayMode}
          onUpdateSettings={onUpdateSettings}
        />

      {loading ? (
        <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
          {t('mobile.reader.loading')}
        </div>
      ) : article?.status === 'login_wall' ? (
        <MobileReaderLoginWall article={article} t={t} onOpenReader={onOpenReader} topicId={topicId} />
      ) : article?.status === 'ready' && article.blocks.length > 0 ? (
        <MobileReaderBlocks
          blocks={article.blocks}
          translations={translations}
          mode={displayMode}
          highlights={articleHighlights}
          activeTtsBlockIndex={activeTtsBlockIndex}
          wifiOnlyImages={settings.wifiOnlyImages}
          isCellular={networkInfo.isCellular}
          t={t}
          onSaveHighlight={handleSaveHighlight}
          onDeleteHighlight={handleDeleteHighlight}
          onListenFromBlock={(idx) => void handleStartTts(idx)}
          onCopyQuote={handleCopyQuote}
        />
      ) : (
        <div className="gn-mobile-card space-y-3 p-6 text-center">
          <p className="text-sm text-[var(--muted)]">
            {article?.status === 'offline_missing'
              ? t('mobile.reader.offlineMissing')
              : t('mobile.reader.loadError')}
          </p>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={() => void loadArticle(true)}
              className="gn-mobile-touch inline-flex items-center gap-1.5 rounded-full border border-[var(--rule-strong)] px-4 text-xs font-medium"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{t('mobile.reader.retry')}</span>
            </button>
            <button
              type="button"
              onClick={() => void openOriginalUrl(url)}
              className="gn-mobile-touch inline-flex items-center gap-1.5 rounded-full border border-[var(--ink)] bg-[var(--ink)] px-4 text-xs font-medium text-[var(--canvas)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{t('mobile.reader.openOriginal')}</span>
            </button>
          </div>
        </div>
      )}

      <MobileCommentsPanel
        key={`article:${url}`}
        repo={repo}
        scope="article"
        url={url}
        title={article?.title || title}
        targetLang={settings.defaultTranslationTarget}
        t={t}
        onShowToast={onShowToast}
      />
    </article>
  )
}
