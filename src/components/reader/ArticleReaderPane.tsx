import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassTabs } from '@/components/liquid-glass'
import { decodeDisplayEntities } from '@/lib/editorial-display'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Clock,
  ExternalLink,
  Languages,
  ListTree,
  RotateCw,
  Search,
  ShieldAlert,
} from 'lucide-react'
import { MoreActions } from '@/components/common/MoreActions'
import { resolveDistinctSummary } from '@/lib/editorial-display'
import { BilingualText } from '@/components/common/BilingualText'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import type {
  ArticleBlock,
  ArticleDocument,
  ReaderWebState,
} from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import type { ArticleHighlight, HighlightColor } from '@/contracts/r8'
import type { TranslationEngineKind, TranslationUnitInput } from '@/contracts/translation'
import { estimateReadingMinutes, extractArticleToc, type ArticleTocItem } from '@/lib/article-toc'
import { buildArticleMarkdown } from '@/lib/export-markdown'
import { displaySourceName, formatDateZh, formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import {
  buildAnnotatedSegments,
  findMatchesInBlocks,
  formatCitationQuote,
  type FindMatchSpan,
} from '@/lib/highlight-anchor'
import { loadProxiedImage } from '@/lib/image-proxy'
import { needsTranslation } from '@/lib/translation-lang'
import {
  resolveTranslationEntry,
  shouldAutoTranslate,
  translateUnits,
  setSessionDisplayMode,
  useHasFreeTranslation,
  useTranslationKeySnapshot,
} from '@/lib/translation-store'
import { useArticleHighlights } from '@/lib/use-article-highlights'
import { useReadingProgress } from '@/lib/use-reading-progress'
import { cn } from '@/lib/utils'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { ArticleFindBar } from './ArticleFindBar'
import { ArticleNotesPanel } from './ArticleNotesPanel'
import { ArticleTocPopover } from './ArticleTocPopover'
import { HighlightToolbar } from './HighlightToolbar'
import { ImageLightbox, type LightboxImageItem } from './ImageLightbox'

type ArticleReaderPaneProps = {
  source: SourceItem
  settings?: SettingsV1
  webViewSuppressed?: boolean
  extraActions?: ReactNode
  startInPureMode?: boolean
  onBack?: () => void
  backLabel?: string
  isSaved: boolean
  savedUrls?: Set<string>
  onToggleSave: (source: SourceItem) => void
  onOpenAiDesk?: (source: SourceItem) => void
  onOpenTranslationSettings?: () => void
  onToast?: (message: string) => void
  savedNote?: string
  savedTags?: string[]
  scrollToHighlightId?: string | null
  onHighlightScrolled?: () => void
}

function formatDurationClock(sec?: number): string | null {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return null
  const total = Math.round(sec)
  const mins = Math.floor(total / 60)
  const rem = total % 60
  return `${mins}:${String(rem).padStart(2, '0')}`
}

export function ProxiedArticleImage({
  proxyUrl,
  originalUrl,
  alt,
  compact = false,
  onOpenLightbox,
  onImageResolved,
}: {
  proxyUrl: string
  originalUrl: string
  alt?: string
  compact?: boolean
  onOpenLightbox?: (item: LightboxImageItem) => void
  onImageResolved?: (item: LightboxImageItem) => void
}) {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() =>
    proxyUrl.startsWith('data:image/') ? proxyUrl : null,
  )
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (proxyUrl.startsWith('data:image/')) {
      setResolvedUrl(proxyUrl)
      setFailed(false)
      onImageResolved?.({ src: proxyUrl, originalUrl, alt })
      return
    }
    if (!/^https?:\/\//i.test(originalUrl)) {
      setFailed(true)
      return
    }
    let active = true
    setResolvedUrl(null)
    setFailed(false)
    void loadProxiedImage(originalUrl)
      .then((dataUrl) => {
        if (!active) return
        if (dataUrl && dataUrl.startsWith('data:image/')) {
          setResolvedUrl(dataUrl)
          onImageResolved?.({ src: dataUrl, originalUrl, alt })
        } else {
          setFailed(true)
        }
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [alt, onImageResolved, originalUrl, proxyUrl])

  if (failed) {
    return (
      <figure className={cn(compact ? 'my-3' : 'my-5', 'rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3')}>
        <figcaption className="gn-meta text-[var(--ink-subtle)]">
          插图暂未能通过本地代理加载{alt ? `（${alt}）` : ''}，可切换「原貌网页」或在浏览器打开原文查看。
        </figcaption>
      </figure>
    )
  }

  if (!resolvedUrl) {
    return (
      <div
        aria-hidden
        className={cn(
          compact ? 'my-3 h-36' : 'my-5 h-44',
          'w-full animate-pulse rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)]',
        )}
      />
    )
  }

  return (
    <figure className={cn(compact ? 'my-3' : 'my-5', 'space-y-2')}>
      <button
        type="button"
        onClick={() => onOpenLightbox?.({ src: resolvedUrl, originalUrl, alt })}
        disabled={!onOpenLightbox}
        aria-label={onOpenLightbox ? `放大查看图片${alt ? `：${alt}` : ''}` : undefined}
        className={cn(
          'block max-w-full rounded-[var(--r-md)] text-left',
          onOpenLightbox ? 'cursor-zoom-in' : 'cursor-default',
        )}
      >
        <img
          src={resolvedUrl}
          alt={alt ?? '新闻正文配图'}
          className={cn(
            compact ? 'max-h-[300px]' : 'max-h-[460px]',
            'w-auto max-w-full rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] object-contain',
          )}
        />
      </button>
      {alt && (
        <figcaption className="gn-meta text-[var(--ink-subtle)]">{alt}</figcaption>
      )}
    </figure>
  )
}

function AnnotatedText({
  text,
  highlights,
  findSpans,
  flashHighlightId,
  onClickHighlight,
}: {
  text: string
  highlights: ArticleHighlight[]
  findSpans: FindMatchSpan[]
  flashHighlightId: string | null
  onClickHighlight: (hl: ArticleHighlight, rect: DOMRect) => void
}) {
  const segments = useMemo(
    () => buildAnnotatedSegments(text, highlights, findSpans),
    [text, highlights, findSpans],
  )

  return (
    <>
      {segments.map((seg, i) => {
        if (seg.highlight) {
          const hl = seg.highlight
          const inner = seg.findMatch ? (
            <mark
              className="gn-mark-find"
              data-active={seg.findActive ? 'true' : undefined}
              data-find-match-index={seg.findMatchIndex}
            >
              {seg.text}
            </mark>
          ) : (
            seg.text
          )
          return (
            <mark
              key={`${seg.start}-${seg.end}-${i}`}
              className="gn-mark-hl"
              data-color={hl.color}
              data-highlight-id={hl.id}
              data-flash={flashHighlightId === hl.id ? 'true' : undefined}
              title={hl.note ? `批注：${hl.note}` : '点击编辑高亮或批注'}
              onClick={(event) => {
                event.stopPropagation()
                onClickHighlight(hl, event.currentTarget.getBoundingClientRect())
              }}
            >
              {inner}
            </mark>
          )
        }
        if (seg.findMatch) {
          return (
            <mark
              key={`${seg.start}-${seg.end}-${i}`}
              className="gn-mark-find"
              data-active={seg.findActive ? 'true' : undefined}
              data-find-match-index={seg.findMatchIndex}
            >
              {seg.text}
            </mark>
          )
        }
        return <span key={`${seg.start}-${seg.end}-${i}`}>{seg.text}</span>
      })}
    </>
  )
}

function ArticleBlockRenderer({
  block,
  blockIndex,
  unitIdPrefix,
  articleTitle,
  settings,
  bilingualActive,
  highlights,
  findSpans,
  listFindSpans,
  flashHighlightId,
  onClickHighlight,
  onOpenLightbox,
  onImageResolved,
  onOpenTranslationSettings,
  onToast,
}: {
  block: ArticleBlock
  blockIndex: number
  unitIdPrefix: string
  articleTitle: string
  settings?: SettingsV1
  bilingualActive: boolean
  highlights: ArticleHighlight[]
  findSpans: FindMatchSpan[]
  listFindSpans?: Map<number, FindMatchSpan[]>
  flashHighlightId: string | null
  onClickHighlight: (hl: ArticleHighlight, rect: DOMRect) => void
  onOpenLightbox: (item: LightboxImageItem) => void
  onImageResolved: (item: LightboxImageItem) => void
  onOpenTranslationSettings?: () => void
  onToast?: (message: string) => void
}) {
  const renderText = (
    raw: string,
    spans: FindMatchSpan[] = findSpans,
    itemHighlights: ArticleHighlight[] = highlights,
  ) => (
    <AnnotatedText
      text={decodeDisplayEntities(raw)}
      highlights={itemHighlights}
      findSpans={spans}
      flashHighlightId={flashHighlightId}
      onClickHighlight={onClickHighlight}
    />
  )

  if (block.type === 'heading') {
    const headingId = `gn-heading-${blockIndex}`
    if (block.level === 2) {
      return (
        <h2
          id={headingId}
          data-block-index={blockIndex}
          className="font-editorial gn-section-title mt-7 mb-3 font-semibold tracking-[-0.015em] text-[var(--ink)]"
        >
          {bilingualActive && settings ? (
            <BilingualText
              text={decodeDisplayEntities(block.text)}
              unitId={unitIdPrefix}
              fieldKind="excerpt"
              contextHeadline={articleTitle}
              settings={settings}
              variant="title"
              compact
              renderOriginal={(raw) => renderText(raw)}
              renderTranslated={(raw) => renderText(raw, [])}
              onOpenSettings={onOpenTranslationSettings}
              onToast={onToast}
            />
          ) : (
            renderText(block.text)
          )}
        </h2>
      )
    }
    return (
      <h3
        id={headingId}
        data-block-index={blockIndex}
        className="font-editorial gn-lead mt-5 mb-2 font-semibold text-[var(--ink)]"
      >
        {bilingualActive && settings ? (
          <BilingualText
            text={decodeDisplayEntities(block.text)}
            unitId={unitIdPrefix}
            fieldKind="excerpt"
            contextHeadline={articleTitle}
            settings={settings}
            variant="title"
            compact
            renderOriginal={(raw) => renderText(raw)}
            renderTranslated={(raw) => renderText(raw, [])}
            onOpenSettings={onOpenTranslationSettings}
            onToast={onToast}
          />
        ) : (
          renderText(block.text)
        )}
      </h3>
    )
  }

  if (block.type === 'paragraph') {
    if (bilingualActive && settings) {
      return (
        <div data-block-index={blockIndex} className="my-3.5">
          <BilingualText
            text={decodeDisplayEntities(block.text)}
            unitId={unitIdPrefix}
            fieldKind="excerpt"
            contextHeadline={articleTitle}
            settings={settings}
            variant="excerpt"
            renderOriginal={(raw) => renderText(raw)}
            renderTranslated={(raw) => renderText(raw, [])}
            onOpenSettings={onOpenTranslationSettings}
            onToast={onToast}
          />
        </div>
      )
    }
    return (
      <p
        data-block-index={blockIndex}
        className="gn-body my-3.5 leading-[var(--leading-body)] text-[var(--ink)]"
      >
        {renderText(block.text)}
      </p>
    )
  }

  if (block.type === 'blockquote') {
    return (
      <blockquote
        data-block-index={blockIndex}
        className="gn-body my-4 border-l-2 border-[var(--accent-border)] bg-[var(--surface-tint)]/55 py-2 pr-3 pl-4 leading-[var(--leading-body)] text-[var(--ink-muted)]"
      >
        {bilingualActive && settings ? (
          <BilingualText
            text={decodeDisplayEntities(block.text)}
            unitId={unitIdPrefix}
            fieldKind="quote"
            contextHeadline={articleTitle}
            settings={settings}
            variant="quote"
            compact
            renderOriginal={(raw) => renderText(raw)}
            renderTranslated={(raw) => renderText(raw, [])}
            onOpenSettings={onOpenTranslationSettings}
            onToast={onToast}
          />
        ) : (
          renderText(block.text)
        )}
      </blockquote>
    )
  }

  if (block.type === 'list') {
    const ListTag = block.ordered ? 'ol' : 'ul'
    let cursor = 0
    const itemBounds = block.items.map((item) => {
      const decoded = decodeDisplayEntities(item)
      const start = cursor
      const end = start + decoded.length
      cursor = end + 1
      return { decoded, start, end }
    })
    return (
      <ListTag
        data-block-index={blockIndex}
        className={cn(
          'gn-body my-4 space-y-1.5 pl-6 leading-[var(--leading-body)] text-[var(--ink)]',
          block.ordered ? 'list-decimal' : 'list-disc',
        )}
      >
        {block.items.map((item, idx) => {
          const bound = itemBounds[idx]!
          const scopedHighlights: ArticleHighlight[] = []
          for (const hl of highlights) {
            if (hl.startOffset >= bound.start && hl.endOffset <= bound.end) {
              scopedHighlights.push({
                ...hl,
                startOffset: hl.startOffset - bound.start,
                endOffset: hl.endOffset - bound.start,
              })
            } else {
              const matchedAnyBound = itemBounds.some(
                (b) => hl.startOffset >= b.start && hl.endOffset <= b.end,
              )
              if (!matchedAnyBound && bound.decoded.includes(hl.quoteText)) {
                scopedHighlights.push(hl)
              }
            }
          }
          return (
            <li key={`${idx}-${item.slice(0, 16)}`} data-list-item-index={idx}>
              {renderText(item, listFindSpans?.get(idx) ?? [], scopedHighlights)}
            </li>
          )
        })}
      </ListTag>
    )
  }

  if (block.type === 'code') {
    return (
      <pre
        data-block-index={blockIndex}
        className="gn-caption my-4 overflow-x-auto rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3.5 font-mono leading-[1.55] text-[var(--ink)]"
      >
        <code>{renderText(block.text)}</code>
      </pre>
    )
  }

  return (
    <div data-block-index={blockIndex}>
      <ProxiedArticleImage
        proxyUrl={block.proxyUrl}
        originalUrl={block.originalUrl}
        alt={block.alt}
        onOpenLightbox={onOpenLightbox}
        onImageResolved={onImageResolved}
      />
    </div>
  )
}

type SelectionToolbarState = {
  top: number
  left: number
  blockIndex: number
  startOffset: number
  endOffset: number
  quoteText: string
  prefixText: string
  suffixText: string
  existing?: ArticleHighlight | null
}

export function ArticleReaderPane({
  source,
  settings,
  webViewSuppressed = false,
  extraActions,
  startInPureMode = false,
  onBack,
  backLabel = '返回',
  isSaved,
  savedUrls,
  onToggleSave,
  onOpenAiDesk,
  onOpenTranslationSettings,
  onToast,
  savedNote,
  savedTags,
  scrollToHighlightId,
  onHighlightScrolled,
}: ArticleReaderPaneProps) {
  const [sourceStack, setSourceStack] = useState<SourceItem[]>([source])
  const [doc, setDoc] = useState<ArticleDocument | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshToken, setRefreshToken] = useState(0)
  const forceRefresh = useRef(false)
  const [translatingArticle, setTranslatingArticle] = useState(false)
  const [translationExpanded, setTranslationExpanded] = useState(false)
  const [readerMenuOpen, setReaderMenuOpen] = useState(false)
  const [tocOpen, setTocOpen] = useState(false)
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [findActiveIndex, setFindActiveIndex] = useState(0)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [resolvedImages, setResolvedImages] = useState<LightboxImageItem[]>([])
  const [toolbarState, setToolbarState] = useState<SelectionToolbarState | null>(null)
  const [flashHighlightId, setFlashHighlightId] = useState<string | null>(null)
  const lastBounds = useRef<{ x: number; y: number; width: number; height: number } | null>(null)
  const openedWebUrl = useRef<string | null>(null)
  const [readerMode, setReaderMode] = useState<'pure' | 'web'>('pure')
  const [userPickedPure, setUserPickedPure] = useState(false)
  const [webState, setWebState] = useState<ReaderWebState | null>(null)
  const webHostRef = useRef<HTMLDivElement | null>(null)
  const bodyScrollRef = useRef<HTMLDivElement | null>(null)
  const articleRootRef = useRef<HTMLElement | null>(null)
  const flashTimerRef = useRef<number | null>(null)

  const activeSource = sourceStack[sourceStack.length - 1] ?? source
  const activeSaved = savedUrls ? savedUrls.has(activeSource.url) : isSaved
  const readerWebApi = getPlatformAdapter().desktop?.readerWeb
  const effectiveWebViewSuppressed =
    webViewSuppressed || readerMenuOpen || tocOpen || findOpen || lightboxIndex !== null

  const {
    highlights,
    create: createHighlight,
    update: updateHighlight,
    remove: removeHighlight,
  } = useArticleHighlights(activeSource.url)

  useEffect(() => {
    setSourceStack([source])
    setDoc(null)
    setReaderMenuOpen(false)
    setTocOpen(false)
    setFindOpen(false)
    setFindQuery('')
    setFindActiveIndex(0)
    setLightboxIndex(null)
    setResolvedImages([])
    setToolbarState(null)
    setFlashHighlightId(null)
    forceRefresh.current = false
    setRefreshToken(0)
    setTranslationExpanded(false)
    setReaderMode('pure')
    setUserPickedPure(false)
    setWebState(null)
  }, [source.url, source.id])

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
          error: error instanceof Error ? error.message : '正文读取失败',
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
  ])

  const hasValidExternalUrl = /^https?:\/\//i.test(activeSource.url)

  useEffect(() => {
    if (startInPureMode || !settings?.reading.autoWebViewOnFallback || !readerWebApi || !hasValidExternalUrl) return
    if (userPickedPure || loading || !doc) return
    const isVideoOrFailed =
      doc.status === 'login_wall' ||
      doc.status === 'failed' ||
      activeSource.platform === 'bilibili' ||
      activeSource.platform === 'douyin'
    if (isVideoOrFailed) {
      setReaderMode('web')
    }
  }, [
    activeSource.platform,
    doc,
    hasValidExternalUrl,
    loading,
    readerWebApi,
    settings?.reading.autoWebViewOnFallback,
    userPickedPure,
    startInPureMode,
  ])

  const measureWebBounds = useCallback(() => {
    const el = webHostRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    return {
      x: Math.max(0, Math.round(rect.left)),
      y: Math.max(0, Math.round(rect.top)),
      width: Math.max(0, Math.round(rect.width)),
      height: Math.max(0, Math.round(rect.height)),
    }
  }, [])

  useEffect(() => {
    if (!readerWebApi) return
    const unsub = readerWebApi.onState((nextState) => {
      setWebState(nextState)
    })
    return unsub
  }, [readerWebApi])

  useEffect(() => {
    if (!readerWebApi) return
    if (readerMode !== 'web' || !hasValidExternalUrl) {
      lastBounds.current = null
      openedWebUrl.current = null
      void readerWebApi.close()
      return
    }

    if (effectiveWebViewSuppressed) {
      void readerWebApi.setVisible(false)
      return
    }

    let rafId = 0
    const syncBounds = () => {
      const bounds = measureWebBounds()
      const previous = lastBounds.current
      if (!bounds || (previous && previous.x === bounds.x && previous.y === bounds.y &&
        previous.width === bounds.width && previous.height === bounds.height)) return
      lastBounds.current = bounds
      void readerWebApi.setBounds(bounds)
    }

    const openFrame = window.requestAnimationFrame(() => {
      const bounds = measureWebBounds()
      if (!bounds) return
      if (openedWebUrl.current === activeSource.url) {
        syncBounds()
        void readerWebApi.setVisible(true)
      } else {
        lastBounds.current = bounds
        openedWebUrl.current = activeSource.url
        void readerWebApi.open(activeSource.url, bounds)
      }
    })

    const hostEl = webHostRef.current
    const observer =
      hostEl && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            window.cancelAnimationFrame(rafId)
            rafId = window.requestAnimationFrame(syncBounds)
          })
        : null
    if (hostEl && observer) {
      observer.observe(hostEl)
    }
    const onResize = () => {
      window.cancelAnimationFrame(rafId)
      rafId = window.requestAnimationFrame(syncBounds)
    }
    window.addEventListener('resize', onResize)

    return () => {
      window.cancelAnimationFrame(openFrame)
      window.cancelAnimationFrame(rafId)
      observer?.disconnect()
      window.removeEventListener('resize', onResize)
    }
  }, [
    activeSource.url,
    hasValidExternalUrl,
    measureWebBounds,
    readerMode,
    readerWebApi,
    effectiveWebViewSuppressed,
  ])

  useEffect(
    () => () => {
      if (readerWebApi) {
        void readerWebApi.close()
      }
    },
    [readerWebApi],
  )

  const handleForceRefresh = () => {
    forceRefresh.current = true
    setRefreshToken((n) => n + 1)
    onToast?.('正在重新抓取正文…')
  }

  const switchToMode = (nextMode: 'pure' | 'web') => {
    if (nextMode === 'pure') {
      setUserPickedPure(true)
      setReaderMode('pure')
      void readerWebApi?.close()
    } else {
      setUserPickedPure(false)
      setReaderMode('web')
    }
  }

  const openRelatedArticle = (item: SourceItem) => {
    setDoc(null)
    setSourceStack((prev) => [...prev, item])
    setReaderMode('pure')
    setUserPickedPure(false)
    forceRefresh.current = false
    setRefreshToken(0)
    setTranslationExpanded(false)
    void readerWebApi?.close()
  }

  const handleBackNavigation = () => {
    if (sourceStack.length > 1) {
      setDoc(null)
      setSourceStack((prev) => prev.slice(0, -1))
      setReaderMode('pure')
      setUserPickedPure(false)
      setTranslationExpanded(false)
      void readerWebApi?.close()
      return
    }
    void readerWebApi?.close()
    onBack?.()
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
        onToast?.(res.errorMessage)
      } else if (res.translatedCount > 0) {
        onToast?.(
          engineOverride === 'byok-llm'
            ? `已使用 AI 精译更新 ${res.translatedCount} 段正文`
            : `已完成 ${res.translatedCount} 段正文翻译`,
        )
      }
    } finally {
      if (!signal?.aborted) setTranslatingArticle(false)
    }
  }

  useEffect(() => {
    if (!settings || !shouldAutoTranslate(settings) || readerMode !== 'pure' || loading ||
        !doc || !isForeignArticle) return
    const controller = new AbortController()
    const timer = setTimeout(() => void handleTranslateArticle(undefined, controller.signal), 100)
    return () => {
      clearTimeout(timer)
      controller.abort()
      setTranslatingArticle(false)
    }
  }, [doc, loading, activeSource.id, readerMode, isForeignArticle, settings?.translation])

  const fallbackSummary = resolveDistinctSummary(displayTitle, doc?.fallbackExcerpt || activeSource.excerpt)
  const relatedSources = doc?.relatedSources ?? []

  const inWebMode = readerMode === 'web' && Boolean(readerWebApi) && hasValidExternalUrl
  const { scrollRatio, canResume, savedPercent, resumeReading, dismissResume } = useReadingProgress(
    activeSource.url,
    bodyScrollRef,
    !inWebMode && !loading && Boolean(doc && doc.blocks.length > 0),
  )

  const tocItems = useMemo(() => extractArticleToc(doc?.blocks ?? []), [doc?.blocks])
  const readingStats = useMemo(
    () => estimateReadingMinutes(doc?.blocks ?? [], fallbackSummary ?? undefined),
    [doc?.blocks, fallbackSummary],
  )
  const readingMinutes = readingStats.minutes

  const findMatches = useMemo(
    () => (findOpen && findQuery.trim() && doc?.blocks ? findMatchesInBlocks(doc.blocks, findQuery) : []),
    [doc?.blocks, findOpen, findQuery],
  )
  const safeFindActiveIndex =
    findMatches.length > 0 ? ((findActiveIndex % findMatches.length) + findMatches.length) % findMatches.length : 0

  const { findSpansByBlock, listFindSpansByBlock } = useMemo(() => {
    const blockMap = new Map<number, FindMatchSpan[]>()
    const listMap = new Map<number, Map<number, FindMatchSpan[]>>()
    findMatches.forEach((match, idx) => {
      const span: FindMatchSpan = {
        start: match.start,
        end: match.end,
        matchIndex: match.matchIndex,
        active: idx === safeFindActiveIndex,
      }
      if (match.listItemIndex !== undefined) {
        let perBlock = listMap.get(match.blockIndex)
        if (!perBlock) {
          perBlock = new Map<number, FindMatchSpan[]>()
          listMap.set(match.blockIndex, perBlock)
        }
        const existing = perBlock.get(match.listItemIndex) ?? []
        existing.push(span)
        perBlock.set(match.listItemIndex, existing)
      } else {
        const existing = blockMap.get(match.blockIndex) ?? []
        existing.push(span)
        blockMap.set(match.blockIndex, existing)
      }
    })
    return { findSpansByBlock: blockMap, listFindSpansByBlock: listMap }
  }, [findMatches, safeFindActiveIndex])

  const highlightsByBlock = useMemo(() => {
    const map = new Map<number, ArticleHighlight[]>()
    for (const hl of highlights) {
      const list = map.get(hl.blockIndex) ?? []
      list.push(hl)
      map.set(hl.blockIndex, list)
    }
    return map
  }, [highlights])

  useEffect(() => {
    setFindActiveIndex(0)
  }, [findQuery])

  useEffect(() => {
    if (!findOpen || findMatches.length === 0) return
    const activeMark = bodyScrollRef.current?.querySelector<HTMLElement>('[data-find-active="true"]')
    activeMark?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [findOpen, findMatches.length, safeFindActiveIndex])

  useEffect(() => {
    if (inWebMode) return
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        setTocOpen(false)
        setFindOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [inWebMode])

  useEffect(
    () => () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current)
      }
    },
    [],
  )

  const handleImageResolved = useCallback((item: LightboxImageItem) => {
    const key = item.originalUrl || item.src
    setResolvedImages((prev) => {
      if (prev.some((existing) => (existing.originalUrl || existing.src) === key)) return prev
      return [...prev, item]
    })
  }, [])

  const handleOpenLightbox = useCallback((item: LightboxImageItem) => {
    const key = item.originalUrl || item.src
    setResolvedImages((prev) => {
      const idx = prev.findIndex((existing) => (existing.originalUrl || existing.src) === key)
      if (idx >= 0) {
        setLightboxIndex(idx)
        return prev
      }
      const next = [...prev, item]
      setLightboxIndex(next.length - 1)
      return next
    })
  }, [])

  const jumpToHighlight = useCallback((hl: ArticleHighlight) => {
    const container = bodyScrollRef.current
    if (!container) return
    const target =
      container.querySelector<HTMLElement>(`[data-highlight-id="${hl.id}"]`) ??
      container.querySelector<HTMLElement>(`[data-block-index="${hl.blockIndex}"]`)
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setFlashHighlightId(hl.id)
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current)
    }
    flashTimerRef.current = window.setTimeout(() => {
      setFlashHighlightId(null)
    }, 1600)
  }, [])

  useEffect(() => {
    if (!scrollToHighlightId || loading || !doc || highlights.length === 0) return
    const match = highlights.find((hl) => hl.id === scrollToHighlightId)
    if (!match) return
    const timer = window.setTimeout(() => {
      jumpToHighlight(match)
      onHighlightScrolled?.()
    }, 80)
    return () => window.clearTimeout(timer)
  }, [scrollToHighlightId, loading, doc, highlights, jumpToHighlight, onHighlightScrolled])

  const handleJumpToc = useCallback((item: ArticleTocItem) => {
    const target = bodyScrollRef.current?.querySelector<HTMLElement>(`#${item.id}`)
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const handleCopyCitation = useCallback(
    (quoteText: string) => {
      const formatted = formatCitationQuote(
        quoteText,
        displayTitle,
        displaySourceName(activeSource),
        activeSource.url,
      )
      void navigator.clipboard
        .writeText(formatted)
        .then(
          () => onToast?.('已复制带出处引文'),
          () => onToast?.('剪贴板不可用'),
        )
    },
    [activeSource, displayTitle, onToast],
  )

  const handleClickHighlight = useCallback((hl: ArticleHighlight, rect: DOMRect) => {
    const rootRect = articleRootRef.current?.getBoundingClientRect()
    if (!rootRect) return
    const top = Math.max(54, rect.top - rootRect.top - 48)
    const left = Math.min(Math.max(12, rect.left - rootRect.left), Math.max(12, rootRect.width - 280))
    setToolbarState({
      top,
      left,
      blockIndex: hl.blockIndex,
      startOffset: hl.startOffset,
      endOffset: hl.endOffset,
      quoteText: hl.quoteText,
      prefixText: hl.prefixText,
      suffixText: hl.suffixText,
      existing: hl,
    })
  }, [])

  const handleBodyMouseUp = useCallback(() => {
    if (inWebMode || loading || !doc) return
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return
    const rawQuote = selection.toString()
    const trimmed = rawQuote.trim()
    if (trimmed.length < 2) return

    const range = selection.getRangeAt(0)
    const startNode =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? (range.startContainer as HTMLElement)
        : range.startContainer.parentElement
    const endNode =
      range.endContainer.nodeType === Node.ELEMENT_NODE
        ? (range.endContainer as HTMLElement)
        : range.endContainer.parentElement
    const startBlock = startNode?.closest<HTMLElement>('[data-block-index]')
    const endBlock = endNode?.closest<HTMLElement>('[data-block-index]')
    if (!startBlock || !endBlock || startBlock !== endBlock) return

    const startRole = startNode?.closest<HTMLElement>('[data-bilingual-role]')
    const endRole = endNode?.closest<HTMLElement>('[data-bilingual-role]')
    if (
      startRole?.dataset.bilingualRole === 'controls' ||
      endRole?.dataset.bilingualRole === 'controls' ||
      startRole !== endRole
    ) {
      return
    }

    const startListItem = startNode?.closest<HTMLElement>('[data-list-item-index]')
    const endListItem = endNode?.closest<HTMLElement>('[data-list-item-index]')
    if (startListItem !== endListItem) return

    const blockIndex = Number(startBlock.dataset.blockIndex)
    if (!Number.isFinite(blockIndex)) return

    const anchorEl = startRole ?? startListItem ?? startBlock
    const preRange = document.createRange()
    preRange.selectNodeContents(anchorEl)
    preRange.setEnd(range.startContainer, range.startOffset)
    const rawStartOffset = preRange.toString().length
    const leadingTrim = rawQuote.length - rawQuote.trimStart().length
    const localStartOffset = rawStartOffset + leadingTrim
    const localEndOffset = localStartOffset + trimmed.length
    const fullText = anchorEl.textContent ?? ''
    const prefixText = fullText.slice(Math.max(0, localStartOffset - 32), localStartOffset)
    const suffixText = fullText.slice(localEndOffset, Math.min(fullText.length, localEndOffset + 32))

    let itemBaseOffset = 0
    if (startListItem) {
      const listItemIndex = Number(startListItem.dataset.listItemIndex)
      const activeBlock = doc.blocks[blockIndex]
      if (activeBlock?.type === 'list' && Number.isFinite(listItemIndex)) {
        for (let i = 0; i < listItemIndex && i < activeBlock.items.length; i++) {
          itemBaseOffset += decodeDisplayEntities(activeBlock.items[i] ?? '').length + 1
        }
      }
    }
    const startOffset = itemBaseOffset + localStartOffset
    const endOffset = startOffset + trimmed.length

    const rect = range.getBoundingClientRect()
    const rootRect = articleRootRef.current?.getBoundingClientRect()
    if (!rootRect || (rect.width === 0 && rect.height === 0)) return

    const top = Math.max(54, rect.top - rootRect.top - 48)
    const left = Math.min(
      Math.max(12, rect.left - rootRect.left + rect.width / 2 - 120),
      Math.max(12, rootRect.width - 280),
    )

    setToolbarState({
      top,
      left,
      blockIndex,
      startOffset,
      endOffset,
      quoteText: trimmed,
      prefixText,
      suffixText,
      existing: null,
    })
  }, [doc, inWebMode, loading])

  const handleCommitHighlight = useCallback(
    async (color: HighlightColor, note?: string) => {
      if (!toolbarState) return
      if (toolbarState.existing) {
        const updated = await updateHighlight({
          id: toolbarState.existing.id,
          color,
          note: note ?? toolbarState.existing.note,
        })
        if (updated) onToast?.('已更新摘录')
      } else {
        const created = await createHighlight({
          articleUrl: activeSource.url,
          articleTitle: displayTitle,
          platform: activeSource.platform,
          sourceLabel: displaySourceName(activeSource),
          blockIndex: toolbarState.blockIndex,
          startOffset: toolbarState.startOffset,
          endOffset: toolbarState.endOffset,
          quoteText: toolbarState.quoteText,
          prefixText: toolbarState.prefixText,
          suffixText: toolbarState.suffixText,
          color,
          note: note ?? '',
        })
        if (created) onToast?.('已保存到本地摘录')
      }
      window.getSelection()?.removeAllRanges()
      setToolbarState(null)
    },
    [activeSource, createHighlight, displayTitle, onToast, toolbarState, updateHighlight],
  )

  const handleDeleteHighlight = useCallback(
    async (id: string) => {
      const ok = await removeHighlight(id)
      if (ok) onToast?.('已删除摘录')
      setToolbarState(null)
    },
    [onToast, removeHighlight],
  )

  const pageDomain = hasValidExternalUrl ? URL.parse(webState?.url || activeSource.url)?.hostname : undefined
  const articleByline = [displaySourceName(activeSource), byline, siteName,
    formatDateZh(activeSource.publishedAt), !inWebMode && readingMinutes > 0 && `约 ${readingMinutes} 分钟`,
    activeSource.sourceRank && '#' + activeSource.sourceRank,
    activeSource.heatRaw].filter(Boolean).filter((part, index, parts) => parts.indexOf(part) === index).join(' · ')

  return (
    <article
      ref={articleRootRef}
      aria-label="本地正文阅读器"
      data-content-source={doc?.contentSource === 'fast_path' ? 'api-direct' : doc?.contentSource ?? ''}
      className="relative flex h-full min-h-0 flex-col overflow-hidden bg-[var(--sheet)]"
    >
      <div role="toolbar" aria-label="正文阅读工具"
        className="relative z-10 flex h-12 shrink-0 items-center justify-between gap-1.5 border-b border-[var(--rule)] px-2.5 lg:px-4">
        <div className="gn-meta flex min-w-0 items-center gap-1.5 text-[var(--ink-muted)]">
          {(onBack || sourceStack.length > 1) && (
            <button type="button" className="gn-icon-btn size-7 shrink-0"
              aria-label={sourceStack.length > 1 ? '返回上一篇' : backLabel}
              title={sourceStack.length > 1 ? '返回上一篇' : backLabel}
              onClick={handleBackNavigation}><ArrowLeft size={15} /></button>
          )}
          {inWebMode && readerWebApi && (
            <>
              <button type="button" aria-label="网页后退" title="网页后退" className="gn-icon-btn size-7 shrink-0"
                disabled={!webState?.canGoBack} onClick={() => void readerWebApi.goBack()}><ArrowLeft size={14} /></button>
              <button type="button" aria-label="刷新网页" title="刷新网页" className="gn-icon-btn size-7 shrink-0"
                onClick={() => void readerWebApi.reload()}><RotateCw size={14} className={webState?.loading ? 'animate-spin' : undefined} /></button>
            </>
          )}
          <span className="min-w-0 truncate" title={inWebMode ? pageDomain : formatDateZh(activeSource.publishedAt)}>
            {inWebMode ? pageDomain : displaySourceName(activeSource) + ' · ' + formatRelativeTimeZh(activeSource.publishedAt)}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!inWebMode && tocItems.length > 0 && (
            <button
              type="button"
              className="gn-reader-mini-btn"
              aria-label="文章目录"
              aria-expanded={tocOpen}
              title="文章目录"
              onClick={() => {
                setFindOpen(false)
                setTocOpen((prev) => !prev)
              }}
            >
              <ListTree size={14} aria-hidden />
            </button>
          )}
          {!inWebMode && doc && doc.blocks.length > 0 && (
            <button
              type="button"
              className="gn-reader-mini-btn"
              aria-label="文内查找"
              aria-expanded={findOpen}
              title="文内查找 (Ctrl+F)"
              onClick={() => {
                setTocOpen(false)
                setFindOpen((prev) => !prev)
              }}
            >
              <Search size={14} aria-hidden />
            </button>
          )}
          {hasValidExternalUrl && readerWebApi && (
            <GlassTabs size="xs" aria-label="阅读模式切换" value={inWebMode ? 'web' : 'pure'}
              onValueChange={switchToMode} options={[
                { value: 'pure', label: '纯净阅读' }, { value: 'web', label: '原貌网页' },
              ]} />
          )}
          <GlassButtonGroup material="tinted" size="sm" tint={0.48} tempo="quick" aria-label="文章操作">
            {!inWebMode && isForeignArticle && settings && (
              <GlassButtonGroupItem aria-label="翻译" title={bilingualActive ? '显示原文' : '翻译'}
                aria-pressed={bilingualActive} className="!px-0 w-7"
                disabled={translatingArticle || loading} onClick={() => {
                  if (bilingualActive) setSessionDisplayMode('original')
                  else if (showOriginal && titleTranslation) setSessionDisplayMode('bilingual')
                  else void handleTranslateArticle()
                }}>
                <Languages size={15} className={bilingualActive ? 'text-[var(--accent)]' : undefined} />
              </GlassButtonGroupItem>
            )}
            <GlassButtonGroupItem aria-label={activeSaved ? '取消收藏' : '收藏'} title={activeSaved ? '取消收藏' : '收藏'}
              aria-pressed={activeSaved} className="!px-0 w-7" onClick={() => onToggleSave(activeSource)}>
              {activeSaved ? <BookmarkCheck size={15} className="text-[var(--accent)]" /> : <Bookmark size={15} />}
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <MoreActions label="阅读更多" triggerVariant="glass-group-item" onOpenChange={setReaderMenuOpen}>
              {!inWebMode && isForeignArticle && (
                <div role="group" aria-label="翻译显示方式">
                  {([['bilingual', '双语'], ['translated', '译文'], ['original', '原文']] as const).map(([mode, label]) => (
                    <button key={mode} type="button" aria-pressed={displayMode === mode}
                      onClick={() => setSessionDisplayMode(mode)}>{label}</button>
                  ))}
                </div>
              )}
              {onOpenAiDesk && <button type="button" onClick={() => onOpenAiDesk(activeSource)}>AI 深入研判</button>}
              {!inWebMode && hasFreeOrSampleInArticle && (
                <button type="button" disabled={translatingArticle || loading}
                  onClick={() => void handleTranslateArticle('byok-llm')}>改用 AI 精译</button>
              )}
              {!inWebMode && <button type="button" disabled={loading} onClick={handleForceRefresh}>重新抓取正文</button>}
              <button
                type="button"
                onClick={() => {
                  const built = buildArticleMarkdown({
                    source: activeSource,
                    doc,
                    highlights,
                    note: savedNote,
                    tags: savedTags,
                    includeBody: settings?.vault.includeBodyInExport ?? true,
                    includeTranslation: settings?.vault.includeTranslationInExport ?? false,
                    resolveTranslation: settings
                      ? (text) => resolveTranslationEntry(text, settings)
                      : undefined,
                  })
                  void navigator.clipboard
                    ?.writeText(built.markdown)
                    .then(() => onToast?.('已复制 Markdown 笔记'))
                    .catch(() => onToast?.('复制失败，请检查剪贴板权限'))
                }}
              >
                复制 Markdown
              </button>
              <button
                type="button"
                onClick={() => {
                  const built = buildArticleMarkdown({
                    source: activeSource,
                    doc,
                    highlights,
                    note: savedNote,
                    tags: savedTags,
                    includeBody: settings?.vault.includeBodyInExport ?? true,
                    includeTranslation: settings?.vault.includeTranslationInExport ?? false,
                    resolveTranslation: settings
                      ? (text) => resolveTranslationEntry(text, settings)
                      : undefined,
                  })
                  void getPlatformAdapter()
                    .vault.saveAsMarkdown({
                      title: doc?.title || activeSource.title,
                      markdown: built.markdown,
                    })
                    .then((res) => {
                      if (res.ok) onToast?.('已保存 Markdown 笔记')
                      else if (!res.canceled && res.error) onToast?.(res.error)
                    })
                }}
              >
                另存为 .md
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!settings?.vault.directory) {
                    onToast?.('请先在「设置 → 阅读与导出」中绑定本地笔记库文件夹')
                    return
                  }
                  const built = buildArticleMarkdown({
                    source: activeSource,
                    doc,
                    highlights,
                    note: savedNote,
                    tags: savedTags,
                    includeBody: settings.vault.includeBodyInExport,
                    includeTranslation: settings.vault.includeTranslationInExport,
                    resolveTranslation: (text) => resolveTranslationEntry(text, settings),
                  })
                  void getPlatformAdapter()
                    .vault.exportMarkdown({
                      kind: 'article',
                      glassnewsId: built.glassnewsId,
                      title: doc?.title || activeSource.title,
                      markdown: built.markdown,
                    })
                    .then((res) => {
                      if (res.ok) {
                        const verb =
                          res.action === 'updated'
                            ? '已更新'
                            : res.action === 'suffixed'
                              ? '已另存新稿'
                              : '已写入'
                        onToast?.(`${verb}本地笔记库：${res.relativePath || res.filePath || ''}`)
                      } else if (res.error) {
                        onToast?.(res.error)
                      }
                    })
                }}
              >
                写入本地笔记库
              </button>
              {inWebMode && readerWebApi && <button type="button" onClick={() => void readerWebApi.clearSession()}>清理登录会话</button>}
              {hasValidExternalUrl && <button type="button" onClick={() => void openExternalUrl(activeSource.url)}>在浏览器打开原文</button>}
              {extraActions}
            </MoreActions>
          </GlassButtonGroup>
        </div>
      </div>

      {!inWebMode && !loading && doc && doc.blocks.length > 0 && (
        <div
          className="gn-reading-progress-track"
          role="progressbar"
          aria-label="阅读进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(scrollRatio * 100)}
        >
          <div
            className="gn-reading-progress-fill"
            style={{ transform: `scaleX(${scrollRatio})` }}
          />
        </div>
      )}

      {tocOpen && !inWebMode && (
        <ArticleTocPopover
          items={tocItems}
          onSelect={handleJumpToc}
          onClose={() => setTocOpen(false)}
        />
      )}

      {findOpen && !inWebMode && (
        <ArticleFindBar
          query={findQuery}
          matchCount={findMatches.length}
          activeIndex={safeFindActiveIndex}
          onQueryChange={setFindQuery}
          onNext={() => setFindActiveIndex((i) => i + 1)}
          onPrev={() => setFindActiveIndex((i) => i - 1)}
          onClose={() => {
            setFindOpen(false)
            setFindQuery('')
          }}
        />
      )}

      {inWebMode && readerWebApi ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--paper)]">
          <div
            ref={webHostRef}
            aria-label="原貌网页宿主容器"
            className="relative min-h-0 flex-1 overflow-hidden bg-[var(--sheet)]"
          >
            {effectiveWebViewSuppressed ? (
              <div className="flex h-full items-center justify-center p-8 text-center gn-caption text-[var(--ink-muted)]">
                正在操作浮层面板，原貌网页已自动暂隐，关闭浮层后恢复显示。
              </div>
            ) : webState?.error ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
                <p className="gn-body text-[var(--vermilion)]">页面加载失败：{webState.error}</p>
                <div className="flex items-center gap-2">
                  <EditorialButton
                    variant="secondary"
                    size="sm"
                    onClick={() => void readerWebApi.reload()}
                  >
                    重新加载
                  </EditorialButton>
                  <EditorialButton
                    variant="ghost"
                    size="sm"
                    icon={<ExternalLink size={13} />}
                    onClick={() => void openExternalUrl(activeSource.url)}
                  >
                    在系统浏览器打开
                  </EditorialButton>
                </div>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center p-8 gn-caption text-[var(--ink-subtle)]">
                {webState?.loading ? '正在载入原貌网页…' : '原貌网页已在独立沙箱视图中就绪。'}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div data-reader-body=""
          ref={bodyScrollRef}
          onMouseUp={handleBodyMouseUp}
          className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 py-7 pb-12 lg:px-10"
        >
          <div className="mx-auto w-full max-w-[var(--measure-body)]">
            {canResume && (
              <div className="gn-resume-banner mb-4" role="status">
                <span>上次读到 {savedPercent}%</span>
                <div className="flex items-center gap-2">
                  <button type="button" className="gn-resume-btn" onClick={resumeReading}>
                    继续阅读
                  </button>
                  <button
                    type="button"
                    className="gn-reader-mini-btn"
                    aria-label="忽略继续阅读提示"
                    onClick={dismissResume}
                  >
                    忽略
                  </button>
                </div>
              </div>
            )}
            <h1 className="font-editorial gn-headline font-semibold tracking-[-0.025em] text-[var(--ink)]">
              {bilingualActive && settings ? (
                <BilingualText
                  text={displayTitle}
                  unitId={`article:${activeSource.id}:title`}
                  fieldKind="title"
                  contextHeadline={displayTitle}
                  settings={settings}
                  variant="title"
                  inline
                />
              ) : (
                decodeDisplayEntities(displayTitle)
              )}
            </h1>
            <p className="gn-meta mt-3 text-[var(--ink-subtle)]">{articleByline}</p>

            {doc?.richMeta && (
              <section
                aria-label="媒体元数据卡片"
                className="mt-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] p-4"
              >
                <div className="flex flex-wrap items-center gap-2 gn-meta text-[var(--ink-subtle)]">
                  {doc.richMeta.platformHint && (
                    <span className="rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)]">
                      {doc.richMeta.platformHint}
                    </span>
                  )}
                  {durationLabel && (
                    <span className="inline-flex items-center gap-1 rounded-[var(--r-xs)] bg-[var(--surface-subtle)] px-2 py-0.5 tabular-nums text-[var(--ink)]">
                      <Clock size={11} aria-hidden />
                      <span>时长 {durationLabel}</span>
                    </span>
                  )}
                  {doc.richMeta.tags?.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-0.5 text-[var(--ink-muted)]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>

                {doc.richMeta.coverUrl && (
                  <ProxiedArticleImage
                    proxyUrl=""
                    originalUrl={doc.richMeta.coverUrl}
                    alt={displayTitle}
                    compact
                    onOpenLightbox={handleOpenLightbox}
                    onImageResolved={handleImageResolved}
                  />
                )}

                {doc.richMeta.stats && doc.richMeta.stats.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-3 border-t border-[var(--rule)] pt-2.5 gn-meta tabular-nums">
                    {doc.richMeta.stats.map((st) => (
                      <div key={st.label} className="text-[var(--ink-muted)]">
                        <span>{st.label}：</span>
                        <strong className="font-semibold text-[var(--ink)]">{st.value}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {loading ? (
              <div className="mt-6 space-y-3" aria-busy="true" aria-label="正在提取正文">
                <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--surface-subtle)]" />
                <div className="h-4 w-full animate-pulse rounded bg-[var(--surface-subtle)]" />
                <div className="h-4 w-11/12 animate-pulse rounded bg-[var(--surface-subtle)]" />
                <div className="h-4 w-4/5 animate-pulse rounded bg-[var(--surface-subtle)]" />
                <div className="mt-4 h-36 w-full animate-pulse rounded-[var(--r-md)] bg-[var(--surface-tint)]" />
              </div>
            ) : doc?.status === 'login_wall' ? (
              <div className="mt-6 space-y-5">
                <div className="flex items-start gap-3 rounded-[var(--r-md)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-4 py-3.5 text-[var(--ink)]">
                  <ShieldAlert size={17} className="mt-0.5 shrink-0 text-[var(--amber)]" aria-hidden />
                  <div className="space-y-1">
                    <div className="gn-caption font-semibold text-[var(--amber)]">
                      该站点需要登录查看完整内容，已展示公开摘要
                    </div>
                    <p className="gn-meta text-[var(--ink-muted)]">
                      GlassNews 不绕过任何站点登录墙。你可以阅读下方公开摘要与关联全文报道，或点击「原貌网页」在独立沙箱内交互浏览与自行登录。
                    </p>
                  </div>
                </div>

                {fallbackSummary && (
                  <p className="gn-body rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] p-5 leading-[var(--leading-body)] text-[var(--ink)]">
                    {fallbackSummary}
                  </p>
                )}

              </div>
            ) : doc?.status === 'failed' || !doc || doc.blocks.length === 0 ? (
              <div className="mt-6 space-y-5">
                <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3.5">
                  <div className="gn-caption font-semibold text-[var(--ink)]">
                    暂未能自动提取该页面正文
                  </div>
                  <p className="gn-meta mt-1 text-[var(--ink-muted)]">
                    {doc?.error || '该热榜条目可能仅提供外链聚合页或正文结构过短。'}
                  </p>
                </div>

                {fallbackSummary && (
                  <p className="gn-body rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] p-5 leading-[var(--leading-body)] text-[var(--ink)]">
                    {fallbackSummary}
                  </p>
                )}

              </div>
            ) : (
              <div className="mt-5 border-t border-[var(--rule)] pt-4">
                {doc.blocks.map((block, index) => (
                  <ArticleBlockRenderer
                    key={`${index}-${block.type}`}
                    block={block}
                    blockIndex={index}
                    unitIdPrefix={`article:${activeSource.id}:block:${index}`}
                    articleTitle={displayTitle}
                    settings={settings}
                    bilingualActive={bilingualActive}
                    highlights={highlightsByBlock.get(index) ?? []}
                    findSpans={findSpansByBlock.get(index) ?? []}
                    listFindSpans={listFindSpansByBlock.get(index)}
                    flashHighlightId={flashHighlightId}
                    onClickHighlight={handleClickHighlight}
                    onOpenLightbox={handleOpenLightbox}
                    onImageResolved={handleImageResolved}
                    onOpenTranslationSettings={onOpenTranslationSettings}
                    onToast={onToast}
                  />
                ))}
              </div>
            )}

            <ArticleNotesPanel
              highlights={highlights}
              onJumpTo={jumpToHighlight}
              onUpdate={(id, patch) => {
                void updateHighlight({ id, ...patch }).then((updated) => {
                  if (updated) onToast?.('已更新摘录')
                })
              }}
              onCopyCitation={(hl) => handleCopyCitation(hl.quoteText)}
              onDelete={(id) => void handleDeleteHighlight(id)}
            />

            {relatedSources.length > 0 && (
              <section
                aria-label="站内同事件关联报道"
                className="mt-8 border-t border-[var(--rule)] pt-4"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="gn-caption font-semibold text-[var(--ink)]">
                    站内同事件关联全文报道 ({relatedSources.length})
                  </h2>
                </div>
                <div className="divide-y divide-[var(--rule)]">
                  {relatedSources.map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => openRelatedArticle(rel)}
                      className="gn-feed-row"
                    >
                      <div className="gn-meta flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
                        <PlatformBadge platform={rel.platform} label={rel.sourceLabel} size="sm" />
                        <span>{formatRelativeTimeZh(rel.publishedAt)}</span>
                        {rel.articleCached && (
                          <span className="rounded-[var(--r-xs)] bg-[var(--pine-soft)] px-1.5 py-0.5 text-[var(--pine)]">
                            已缓存全文
                          </span>
                        )}
                      </div>
                      <div className="gn-ui mt-1 font-semibold text-[var(--ink)]">{rel.title}</div>
                      {resolveDistinctSummary(rel.title, rel.excerpt) && (
                        <p className="gn-meta mt-1 line-clamp-2 text-[var(--ink-muted)]">
                          {rel.excerpt}
                        </p>
                      )}
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {toolbarState && (
        <HighlightToolbar
          top={toolbarState.top}
          left={toolbarState.left}
          quoteText={toolbarState.quoteText}
          existing={toolbarState.existing}
          onSelectColor={(color, note) => void handleCommitHighlight(color, note)}
          onSaveNote={(color, note) => void handleCommitHighlight(color, note)}
          onCopyCitation={() => handleCopyCitation(toolbarState.quoteText)}
          onDelete={toolbarState.existing ? (id) => void handleDeleteHighlight(id) : undefined}
          onClose={() => setToolbarState(null)}
        />
      )}

      {lightboxIndex !== null && resolvedImages.length > 0 && (
        <ImageLightbox
          images={resolvedImages}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </article>
  )
}
