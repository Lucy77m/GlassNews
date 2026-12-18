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
  Volume2,
} from 'lucide-react'
import type { TranslationTargetLang } from '@/contracts/translation'
import { normalizeArticleUrl, validatePodcastAudio } from '@/core'
import { cn } from '@/lib/utils'
import {
  getMobileReadingProgress,
  markItemRead,
  readMobileArticle,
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

      <div className="gn-mobile-card space-y-2.5 p-4">
        <h2 className="gn-mobile-masthead-title text-xl font-semibold leading-snug">
          {article?.title || title}
        </h2>
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
          {article?.siteName ? <span>{article.siteName}</span> : null}
          {article?.byline ? <span>· {article.byline}</span> : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <button
            type="button"
            disabled={translating || !article || article.blocks.length === 0}
            onClick={() => void handleTranslate()}
            className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium disabled:opacity-50"
          >
            <Languages className="h-3.5 w-3.5" />
            <span>{translating ? t('mobile.reader.translating') : t('mobile.reader.translate')}</span>
          </button>

          {ttsSegments.paragraphs.length > 0 ? (
            <button
              type="button"
              onClick={() => void handleStartTts()}
              className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium"
              data-testid="reader-tts-btn"
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span>{t('mobile.a2.audio.listen')}</span>
            </button>
          ) : null}

          {matchingPodcast ? (
            <button
              type="button"
              onClick={() =>
                void audio.startPodcast({
                  audioUrl: matchingPodcast.audioUrl,
                  audioMime: matchingPodcast.audioMime,
                  audioDurationSec: matchingPodcast.audioDurationSec,
                  title: article?.title || title,
                  articleUrl: url,
                  rate: settings.podcastRate,
                })
              }
              className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium"
              data-testid="reader-podcast-btn"
            >
              <Headphones className="h-3.5 w-3.5" />
              <span>{t('mobile.a2.audio.playPodcast')}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void handleBookmark()}
            className={cn(
              'gn-mobile-touch inline-flex items-center gap-1 rounded-full border px-3 text-xs font-medium',
              isBookmarked
                ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                : 'border-[var(--rule-strong)] text-[var(--ink)]',
            )}
          >
            <Bookmark className={cn('h-3.5 w-3.5', isBookmarked && 'fill-current')} />
            <span>{isBookmarked ? t('mobile.reader.bookmarked') : t('mobile.reader.bookmark')}</span>
          </button>

          {article?.status === 'ready' ? (
            <button
              type="button"
              onClick={() => void handlePinOffline()}
              className={cn(
                'gn-mobile-touch inline-flex items-center gap-1 rounded-full border px-3 text-xs font-medium',
                article.pinnedOffline
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                  : 'border-[var(--rule-strong)] text-[var(--ink)]',
              )}
            >
              <Pin className="h-3.5 w-3.5" />
              <span>
                {article.pinnedOffline
                  ? t('mobile.reader.pinnedOffline')
                  : t('mobile.reader.pinOffline')}
              </span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void handleShare()}
            className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>{t('mobile.reader.share')}</span>
          </button>

          <button
            type="button"
            onClick={() => void openOriginalUrl(url)}
            className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{t('mobile.reader.openOriginal')}</span>
          </button>
        </div>

        {Object.keys(translations).length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--rule)] pt-2">
            {(
              [
                { id: 'original', key: 'mobile.reader.showOriginal' },
                { id: 'bilingual', key: 'mobile.reader.showBilingual' },
                { id: 'translated', key: 'mobile.reader.showTranslatedOnly' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setDisplayMode(m.id)}
                className={cn(
                  'gn-mobile-touch rounded-full border px-3 text-xs',
                  displayMode === m.id
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                    : 'border-[var(--rule)] text-[var(--muted)]',
                )}
              >
                {t(m.key)}
              </button>
            ))}
            <div className="ml-auto flex gap-1">
              {TARGET_LANGS.map((lang) => (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => void handleTranslate(lang.id)}
                  className={cn(
                    'gn-mobile-touch rounded border px-2 text-xs',
                    targetLang === lang.id
                      ? 'border-[var(--ink)] font-semibold text-[var(--ink)]'
                      : 'border-[var(--rule)] text-[var(--muted)]',
                  )}
                >
                  {lang.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {loading ? (
        <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
          {t('mobile.reader.loading')}
        </div>
      ) : article?.status === 'login_wall' ? (
        <div className="gn-mobile-card space-y-3 p-4" data-testid="reader-login-wall">
          <div className="flex items-center gap-2 font-semibold text-[var(--ink)]">
            <Lock className="h-4 w-4 shrink-0" />
            <span>{t('mobile.reader.loginWallTitle')}</span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--muted)]">
            {t('mobile.reader.loginWallDesc')}
          </p>
          {article.excerpt ? (
            <p className="rounded-lg bg-[var(--canvas)] p-3 text-sm leading-relaxed">
              {article.excerpt}
            </p>
          ) : null}
          {article.relatedFullTextSources.length > 0 ? (
            <div className="space-y-2 pt-2">
              <p className="text-xs font-semibold text-[var(--muted)]">
                {t('mobile.reader.relatedFullText')}
              </p>
              {article.relatedFullTextSources.map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => onOpenReader(src.url, src.title, topicId)}
                  className="gn-mobile-touch block w-full rounded-lg border border-[var(--rule)] p-3 text-left text-sm font-medium text-[var(--ink)]"
                >
                  <span className="block text-xs text-[var(--muted)]">
                    {src.source_label || src.platform}
                  </span>
                  {src.title}
                </button>
              ))}
            </div>
          ) : null}
        </div>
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
