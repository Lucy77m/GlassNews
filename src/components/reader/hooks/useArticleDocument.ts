import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import { resolveDistinctSummary } from '@/lib/editorial-display'
import type { ArticleDocument } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import type { TranslationEngineKind, TranslationUnitInput } from '@/contracts/translation'
import { needsTranslation } from '@/lib/translation-lang'
import { shouldAutoTranslate, translateUnits, setSessionDisplayMode, useHasFreeTranslation, useTranslationKeySnapshot } from '@/lib/translation-store'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'

function formatDurationClock(sec?: number): string | null {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return null
  const total = Math.round(sec)
  const mins = Math.floor(total / 60)
  const rem = total % 60
  return `${mins}:${String(rem).padStart(2, '0')}`
}

export function useArticleDocument(
  activeSource: SourceItem,
  settings?: SettingsV1,
  onToast?: ToastFn,
  onOpenTranslationSettings?: () => void,
) {
  const { t } = useI18n()
  
  const [doc, setDoc] = useState<ArticleDocument | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshToken, setRefreshToken] = useState(0)
  const forceRefresh = useRef(false)
  const [translatingArticle, setTranslatingArticle] = useState(false)
  const [translationExpanded, setTranslationExpanded] = useState(false)
  useEffect(() => {
    let active = true
    setLoading(true)
    const fallbackExcerpt = resolveDistinctSummary(activeSource.title, activeSource.excerpt)
    const refreshRequested = forceRefresh.current
    void getPlatformAdapter()
      .backend.readArticle({
        url: activeSource.url,
        title: activeSource.title,
        fallbackExcerpt: fallbackExcerpt || activeSource.title,
        forceRefresh: refreshRequested,
      })
      .then((result) => {
        if (!active) return
        setDoc(result)
      })
      .catch((error) => {
        if (!active) return
        setDoc({
          urlHash: activeSource.id,
          url: activeSource.url,
          status: 'failed',
          contentSource: 'fallback',
          title: activeSource.title,
          blocks: [],
          plainText: activeSource.excerpt || activeSource.title,
          fallbackExcerpt: activeSource.excerpt || activeSource.title,
          error: error instanceof Error ? error.message : t('common.textReadingFailed'),
          fetchedAt: new Date().toISOString(),
        })
      })
      .finally(() => {
        if (active) {
          setLoading(false)
          forceRefresh.current = false
        }
      })

    return () => {
      active = false
    }
  }, [
    activeSource.excerpt,
    activeSource.id,
    activeSource.title,
    activeSource.url,
    refreshToken,
    t,
  ])
  const handleForceRefresh = () => {
    forceRefresh.current = true
    setRefreshToken((n) => n + 1)
    onToast?.(t('common.reCrawlingTheText'), 'info')
  }
  const displayTitle = doc?.title?.trim() || activeSource.title
  const byline = doc?.byline || doc?.richMeta?.author || activeSource.authorHandle
  const siteName = doc?.siteName
  const durationLabel = formatDurationClock(doc?.richMeta?.durationSec)

  const isForeignArticle = Boolean(
    settings && (needsTranslation(displayTitle, settings.translation.targetLang) ||
      doc?.blocks.some(b => 'text' in b && needsTranslation(b.text, settings.translation.targetLang))),
  )
  const { entry: titleTranslation, mode: displayMode } = useTranslationKeySnapshot(displayTitle, settings)
  const showOriginal = displayMode === 'original'
  const bilingualActive = Boolean(
    settings && isForeignArticle && !showOriginal && (translationExpanded || titleTranslation),
  )

  const articleTexts = useMemo(() => [displayTitle, ...(
    doc?.blocks.slice(0, 24).flatMap((block) =>
      block.type === 'heading' || block.type === 'paragraph' || block.type === 'blockquote' ? [block.text] : [],
    ) ?? []
  )], [displayTitle, doc?.blocks])
  const hasFreeOrSampleInArticle = useHasFreeTranslation(articleTexts, settings)

  const handleTranslateArticle = async (engineOverride?: TranslationEngineKind, signal?: AbortSignal) => {
    if (!settings || translatingArticle) return
    if (!signal && showOriginal) setSessionDisplayMode('bilingual')
    setTranslationExpanded(true)
    const units: TranslationUnitInput[] = []
    if (needsTranslation(displayTitle, settings.translation.targetLang)) {
      units.push({
        unitId: `article:${activeSource.id}:title`,
        text: displayTitle,
        fieldKind: 'title',
        contextHeadline: displayTitle,
      })
    }
    if (doc?.blocks) {
      let textBlockCount = 0
      for (const [idx, block] of doc.blocks.entries()) {
        if (!signal && textBlockCount >= 24) break
        if (block.type === 'heading' || block.type === 'paragraph' || block.type === 'blockquote') {
          if (needsTranslation(block.text, settings.translation.targetLang)) {
            units.push({
              unitId: `article:${activeSource.id}:block:${idx}`,
              text: block.text,
              fieldKind: block.type === 'blockquote' ? 'quote' : 'excerpt',
              contextHeadline: displayTitle,
            })
            textBlockCount += 1
          }
        }
      }
    }
    if (units.length === 0) return

    setTranslatingArticle(true)
    try {
      const res = await translateUnits(units, settings, {
        signal,
        force: Boolean(engineOverride),
        engineOverride,
      })
      if (signal?.aborted) return
      if (res.errorMessage) {
        if (res.errorCode === 'missing_credential' && onOpenTranslationSettings) {
          onOpenTranslationSettings()
        }
        onToast?.(res.errorMessage, 'error')
      } else if (res.translatedCount > 0) {
        onToast?.(
          engineOverride === 'byok-llm'
            ? t('common.paragraphTextHasBeenUpdated', { translatedCount: res.translatedCount })
            : t('common.completedTranslationOfParagraphs', { translatedCount: res.translatedCount }), 'success',
        )
      }
    } finally {
      if (!signal?.aborted) setTranslatingArticle(false)
    }
  }

  const fallbackSummary = resolveDistinctSummary(displayTitle, doc?.fallbackExcerpt || activeSource.excerpt)
  const relatedSources = doc?.relatedSources ?? []
  const resetDocument = () => {
    setDoc(null)
    forceRefresh.current = false
    setRefreshToken(0)
    setTranslationExpanded(false)
  }
  return {
    doc, loading, displayTitle, byline, siteName, durationLabel, fallbackSummary, relatedSources,
    isForeignArticle, titleTranslation, displayMode, showOriginal, bilingualActive,
    hasFreeOrSampleInArticle, translatingArticle, translationExpanded, setTranslationExpanded,
    handleTranslateArticle, handleForceRefresh, resetDocument, setTranslatingArticle,
  }
}

export function useArticleAutoTranslation(
  settings: SettingsV1 | undefined,
  suppressed: boolean,
  article: ReturnType<typeof useArticleDocument>,
) {
  const { doc, loading, isForeignArticle, handleTranslateArticle, setTranslatingArticle } = article
  const translate = useRef(handleTranslateArticle)
  useLayoutEffect(() => {
    translate.current = handleTranslateArticle
  })
  const enabled = Boolean(settings && shouldAutoTranslate(settings)) && !suppressed
  const translationSettings = settings?.translation
  useEffect(() => {
    if (!enabled || !translationSettings || loading || !doc || !isForeignArticle) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void translate.current(undefined, controller.signal).catch(() => {})
    }, 100)
    return () => {
      clearTimeout(timer)
      controller.abort()
      setTranslatingArticle(false)
    }
  }, [doc, enabled, isForeignArticle, loading, setTranslatingArticle, translationSettings])
}
