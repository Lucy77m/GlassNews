import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ArticleBlock } from '@/contracts/backend'
import type { TranslationTargetLang } from '@/contracts/translation'
import { normalizeArticleUrl, validatePodcastAudio } from '@/core'
import { estimateReadingMinutes, extractArticleToc } from '@/lib/article-toc'
import {
  getMobileReadingProgress,
  markItemRead,
  readMobileArticle,
  renderMobileQuoteCard,
  runMobileReaderAiSummary,
  runMobileReaderAiTranslate,
  saveMobileReadingProgress,
  toggleBookmark,
  toggleOfflinePin,
  translateArticleBlocks,
  type CreateMobileHighlightInput,
  type MobileArticleResult,
  type UpdateMobileHighlightInput,
} from '@/mobile/engine'
import type { useMobileAudio } from '@/mobile/hooks/useMobileAudio'
import { shareMobileArticle } from '@/mobile/native/device-bridge'
import { shareRenderedCard } from '@/mobile/native/card-share'
import type {
  MobileHighlightColor,
  MobileHighlightRow,
  MobileRepository,
  MobileSettings,
  MobileSourceRow,
} from '@/mobile/storage'
import type { TranslationDisplayMode } from '@/mobile/views/MobileReaderBlocks'
import { countTextMatches } from '@/mobile/views/MobileReaderBlocks'
import type { MobileTranslateFn } from '@/mobile/views/time-format'

type AudioControllerState = ReturnType<typeof useMobileAudio>

export interface ReaderDossierDraft {
  itemKind: 'topic' | 'saved' | 'highlight' | 'note'
  entityId: string
  title: string
  excerpt?: string
  url?: string
}

function blockPlainText(block: ArticleBlock): string {
  if (block.type === 'image') return ''
  if (block.type === 'list') return block.items.join('\n')
  return block.text
}

export interface UseMobileReaderControllerInput {
  repo: MobileRepository | null
  url: string
  title: string
  topicId?: string | null
  settings: MobileSettings
  highlights: MobileHighlightRow[]
  sources: MobileSourceRow[]
  audio: AudioControllerState
  t: MobileTranslateFn
  onCreateHighlight: (input: CreateMobileHighlightInput) => Promise<MobileHighlightRow | null>
  onUpdateHighlight: (id: string, patch: UpdateMobileHighlightInput) => Promise<MobileHighlightRow | null>
  onDeleteHighlight: (id: string) => Promise<boolean>
  onChanged: () => Promise<void>
  onShowToast: (msg: string) => void
}

/** Stage A4 W1 — reader controller: reading progress, TTS segmentation, find/TOC, AI tools and quote cards. */
export function useMobileReaderController({
  repo,
  url,
  title,
  topicId,
  settings,
  highlights,
  sources,
  audio,
  t,
  onCreateHighlight,
  onUpdateHighlight,
  onDeleteHighlight,
  onChanged,
  onShowToast,
}: UseMobileReaderControllerInput) {
  const [articleResult, setArticle] = useState<MobileArticleResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [translating, setTranslating] = useState(false)
  const [displayMode, setDisplayMode] = useState<TranslationDisplayMode>('original')
  const [targetLang, setTargetLang] = useState<TranslationTargetLang>(settings.defaultTranslationTarget)
  const [translations, setTranslations] = useState<Record<number, string>>({})
  const [scrollPercent, setScrollPercent] = useState(0)
  const [aiSummary, setAiSummary] = useState<string | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiTranslate, setAiTranslate] = useState<string | null>(null)
  const [aiTranslateBusy, setAiTranslateBusy] = useState(false)
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [findActive, setFindActive] = useState(0)
  const [tocOpen, setTocOpen] = useState(false)
  const [dossierItem, setDossierItem] = useState<ReaderDossierDraft | null>(null)
  const translateAbortRef = useRef<AbortController | null>(null)
  const progressTimerRef = useRef<number | null>(null)
  const restoredUrlRef = useRef<string | null>(null)

  let normUrl = url
  try {
    normUrl = normalizeArticleUrl(url)
  } catch {
    normUrl = url.trim()
  }

  const article = articleResult?.normalizedUrl === normUrl ? articleResult : null
  const scope = useMemo(() => ({ repo, normUrl }), [repo, normUrl])
  const activeScopeRef = useRef<typeof scope | null>(null)
  const readVersionRef = useRef(0)
  useLayoutEffect(() => {
    activeScopeRef.current = scope
    return () => {
      activeScopeRef.current = null
      readVersionRef.current += 1
      translateAbortRef.current?.abort()
    }
  }, [scope])
  const isCurrentRead = useCallback((version: number) => {
    return activeScopeRef.current === scope && readVersionRef.current === version
  }, [scope])

  const articleHighlights = useMemo(
    () => highlights.filter((h) => h.normalized_url === normUrl),
    [highlights, normUrl],
  )

  const matchingPodcast = useMemo(() => {
    const src = sources.find((s) => s.normalized_url === normUrl)
    if (!src?.audio_url) return null
    return validatePodcastAudio({
      url: src.audio_url,
      mime: src.audio_mime ?? undefined,
      durationSec: src.audio_duration_sec ?? undefined,
    })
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

  const tocItems = useMemo(
    () => (article?.status === 'ready' ? extractArticleToc(article.blocks) : []),
    [article],
  )

  const findHits = useMemo(() => {
    if (!findQuery.trim() || !article) return 0
    return article.blocks.reduce((sum, b) => sum + countTextMatches(blockPlainText(b), findQuery), 0)
  }, [article, findQuery])

  const activeTtsBlockIndex = useMemo(() => {
    if (audio.state.mode !== 'tts' || audio.state.articleUrl !== url) return null
    return ttsSegments.blockIndices[audio.state.paragraphIndex] ?? null
  }, [audio.state, url, ttsSegments.blockIndices])

  const loadArticle = useCallback(
    async (forceRefresh = false) => {
      if (!repo || activeScopeRef.current !== scope) return
      const version = ++readVersionRef.current
      translateAbortRef.current?.abort()
      setLoading(true)
      setArticle(null)
      setTranslating(false)
      setTranslations({})
      setDisplayMode('original')
      setAiSummary(null)
      setAiBusy(false)
      setAiTranslate(null)
      setAiTranslateBusy(false)
      let result: MobileArticleResult
      try {
        result = await readMobileArticle(repo, { url, title, topicId: topicId ?? null, forceRefresh })
        if (!isCurrentRead(version) || result.normalizedUrl !== normUrl) return
        setArticle(result)
      } catch {
        // The active view will show the existing honest retry state. Stale reads
        // may have populated their own cache, but have no effect on the current view.
        if (isCurrentRead(version)) setArticle(null)
        return
      } finally {
        if (isCurrentRead(version)) setLoading(false)
      }
      try {
        if (!isCurrentRead(version)) return
        await markItemRead(repo, result.normalizedUrl)
        if (isCurrentRead(version)) await onChanged()
      } catch {
        // Failure to record reading history must not hide an article we loaded.
      }
    },
    [repo, scope, url, normUrl, title, topicId, onChanged, isCurrentRead],
  )

  useEffect(() => {
    setFindQuery('')
    setFindActive(0)
    setFindOpen(false)
    setTocOpen(false)
    setDossierItem(null)
    setScrollPercent(0)
    restoredUrlRef.current = null
    void loadArticle(false)
  }, [loadArticle])

  useEffect(() => {
    if (!repo || loading || !article || article.status !== 'ready') return
    if (restoredUrlRef.current === normUrl) return
    restoredUrlRef.current = normUrl
    let active = true
    void getMobileReadingProgress(repo, url).then((row) => {
      if (!active || !row || row.scroll_ratio <= 0.02) return
      window.requestAnimationFrame(() => {
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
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
      if (progressTimerRef.current !== null) window.clearTimeout(progressTimerRef.current)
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

  // Immersive scroll: hide top/bottom bars while scrolling down, restore on scroll up or leave.
  useEffect(() => {
    let lastY = window.scrollY
    let ticking = false
    const onScroll = () => {
      if (ticking) return
      ticking = true
      window.requestAnimationFrame(() => {
        const y = window.scrollY
        const delta = y - lastY
        if (Math.abs(delta) > 18) {
          if (delta > 0 && y > 120) {
            document.documentElement.dataset.readerImmersive = 'true'
          } else if (delta < 0) {
            delete document.documentElement.dataset.readerImmersive
          }
          lastY = y
        }
        ticking = false
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      delete document.documentElement.dataset.readerImmersive
    }
  }, [])

  useEffect(() => {
    if (!findOpen || findHits === 0) return
    const el = document.getElementById(`reader-match-${findActive}`)
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [findActive, findHits, findQuery, findOpen])

  const handleTranslate = useCallback(
    async (nextLang: TranslationTargetLang = targetLang) => {
      if (!repo || !article || article.blocks.length === 0) return
      const version = readVersionRef.current
      if (!isCurrentRead(version)) return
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
        if (!isCurrentRead(version) || controller.signal.aborted) return
        if (!res.ok) {
          onShowToast(t('mobile.reader.translationError', { error: res.errorMessage ?? '' }))
          return
        }
        setTranslations(res.translations)
        setDisplayMode('bilingual')
      } catch {
        if (isCurrentRead(version) && !controller.signal.aborted) {
          onShowToast(t('mobile.reader.translationError', { error: '' }))
        }
      } finally {
        if (isCurrentRead(version) && translateAbortRef.current === controller) setTranslating(false)
      }
    },
    [repo, article, settings.networkMode, targetLang, t, onShowToast, isCurrentRead],
  )

  const handleAiTranslate = useCallback(async () => {
    if (!repo || !article || article.status !== 'ready' || aiTranslateBusy) return
    const version = readVersionRef.current
    if (!isCurrentRead(version)) return
    setAiTranslateBusy(true)
    try {
      const text = ttsSegments.paragraphs.join('\n').slice(0, 8000)
      const res = await runMobileReaderAiTranslate(repo, text, targetLang)
      if (!isCurrentRead(version)) return
      if (res.ok && res.content) {
        setAiTranslate(res.content)
        onShowToast(t('mobile.a3.reader.aiTranslateDone'))
      } else {
        onShowToast(res.errorMessage ?? t('mobile.a3.reader.aiFailed'))
      }
    } catch {
      if (isCurrentRead(version)) onShowToast(t('mobile.a3.reader.aiFailed'))
    } finally {
      if (isCurrentRead(version)) setAiTranslateBusy(false)
    }
  }, [repo, article, aiTranslateBusy, ttsSegments.paragraphs, targetLang, t, onShowToast, isCurrentRead])

  const handleStartTts = useCallback(
    async (fromBlockIndex?: number) => {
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
      if (!ok) onShowToast(t('mobile.a2.audio.unavailable'))
    },
    [ttsSegments, audio, url, article, title, settings.locale, settings.ttsRate, t, onShowToast],
  )

  const handleSaveHighlight = useCallback(
    async (blockIndex: number, quoteText: string, color: MobileHighlightColor, note: string, existingId?: string) => {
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
    },
    [onUpdateHighlight, onCreateHighlight, url, article, title, t, onShowToast],
  )

  const handleDeleteHighlight = useCallback(
    async (id: string) => {
      await onDeleteHighlight(id)
      onShowToast(t('mobile.a2.reader.highlightDeleted'))
    },
    [onDeleteHighlight, t, onShowToast],
  )

  const handleCopyQuote = useCallback(
    (text: string) => {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(text)
      }
      onShowToast(t('mobile.a2.reader.quoteCopied'))
    },
    [t, onShowToast],
  )

  const handleQuoteCard = useCallback(
    async (text: string) => {
      const card = await renderMobileQuoteCard({
        title: article?.title || title,
        quote: text,
        attribution: article?.siteName || title,
        paperTheme: settings.paperTheme,
      })
      if (!card) {
        onShowToast(t('mobile.a3.dossier.quoteCardFailed'))
        return
      }
      const ok = await shareRenderedCard(card, t('mobile.a3.dossier.quoteCardTitle'))
      onShowToast(ok ? t('mobile.a3.dossier.shareCard') : t('mobile.a3.dossier.quoteCardFailed'))
    },
    [article, title, settings.paperTheme, t, onShowToast],
  )

  const handleBookmark = useCallback(async () => {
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
  }, [repo, normUrl, url, article, title, topicId, onChanged, t, onShowToast])

  const handlePinOffline = useCallback(async () => {
    if (!repo || !article) return
    const version = readVersionRef.current
    const res = await toggleOfflinePin(repo, article.url)
    if (!isCurrentRead(version)) return
    setArticle((prev) => (prev ? { ...prev, pinnedOffline: res.pinned } : prev))
    await onChanged()
    onShowToast(res.pinned ? t('mobile.reader.pinnedOffline') : t('mobile.reader.pinOffline'))
  }, [repo, article, onChanged, t, onShowToast, isCurrentRead])

  const handleShare = useCallback(async () => {
    const status = await shareMobileArticle({ title: article?.title || title, url })
    if (status === 'copied') onShowToast(t('mobile.reader.copiedLink'))
  }, [article, title, url, t, onShowToast])

  const handlePlayPodcast = useCallback(() => {
    if (!matchingPodcast) return
    void audio.startPodcast({
      audioUrl: matchingPodcast.audioUrl,
      audioMime: matchingPodcast.audioMime,
      audioDurationSec: matchingPodcast.audioDurationSec,
      title: article?.title || title,
      articleUrl: url,
      rate: settings.podcastRate,
    })
  }, [matchingPodcast, audio, article, title, url, settings.podcastRate])

  const handleAiSummary = useCallback(async () => {
    if (!repo || aiBusy || !article || article.status !== 'ready') return
    const version = readVersionRef.current
    if (!isCurrentRead(version)) return
    setAiBusy(true)
    try {
      const res = await runMobileReaderAiSummary(repo, {
        title: article.title,
        paragraphs: article.blocks.map((block) => ('text' in block ? block.text : '')).filter(Boolean),
      })
      if (!isCurrentRead(version)) return
      if (res.ok && res.content) setAiSummary(res.content)
      else onShowToast(res.errorMessage ?? t('mobile.a3.reader.aiFailed'))
    } catch {
      if (isCurrentRead(version)) onShowToast(t('mobile.a3.reader.aiFailed'))
    } finally {
      if (isCurrentRead(version)) setAiBusy(false)
    }
  }, [repo, aiBusy, article, t, onShowToast, isCurrentRead])

  const readingMinutes = article?.status === 'ready' ? estimateReadingMinutes(article.blocks).minutes : 0

  return {
    normUrl,
    article,
    loading,
    loadArticle,
    translating,
    displayMode,
    setDisplayMode,
    targetLang,
    translations,
    scrollPercent,
    aiSummary: article ? aiSummary : null,
    aiBusy,
    aiTranslate: article ? aiTranslate : null,
    setAiTranslate,
    aiTranslateBusy,
    findOpen,
    setFindOpen,
    findQuery,
    setFindQuery,
    findHits,
    findActive,
    setFindActive,
    tocOpen,
    setTocOpen,
    tocItems,
    activeTtsBlockIndex,
    matchingPodcast,
    ttsSegments,
    articleHighlights,
    dossierItem,
    setDossierItem,
    readingMinutes,
    handleTranslate,
    handleAiTranslate,
    handleStartTts,
    handleSaveHighlight,
    handleDeleteHighlight,
    handleCopyQuote,
    handleQuoteCard,
    handleBookmark,
    handlePinOffline,
    handleShare,
    handlePlayPodcast,
    handleAiSummary,
  }
}
