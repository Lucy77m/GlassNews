import { decodeDisplayEntities } from '@/lib/editorial-display'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BilingualText } from '@/components/common/BilingualText'
import type { ArticleBlock } from '@/contracts/backend'
import type { ArticleHighlight } from '@/contracts/r8'
import { buildAnnotatedSegments, type FindMatchSpan } from '@/lib/highlight-anchor'
import { buildSpotlightSpans } from '@/lib/spotlight-match'
import { loadProxiedImage } from '@/lib/image-proxy'
import { cn } from '@/lib/utils'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { type LightboxImageItem } from './ImageLightbox'
import { useI18n } from '@/i18n/useI18n'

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
  const { t } = useI18n()
  const [attempt,retry]=useState(0)
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() =>
    proxyUrl.startsWith('data:image/') ? proxyUrl : null,
  )
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (proxyUrl.startsWith('data:image/')) {
      setResolvedUrl(proxyUrl)
      setFailed(false)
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
  }, [originalUrl, proxyUrl, attempt])

  if (failed) {
    return (
      <button type="button" className="gn-meta my-0.5 block max-w-full truncate text-[var(--ink-subtle)]" onClick={()=>retry(n=>n+1)}>
        {alt || t('common.illustration')}{' '}{t('common.loadingFailedTryAgain')}</button>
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
        aria-label={onOpenLightbox ? t('common.enlargeToViewImage', { v0: alt ? `：${alt}` : '' }) : undefined}
        className={cn(
          'block max-w-full rounded-[var(--r-md)] text-left',
          onOpenLightbox ? 'cursor-zoom-in' : 'cursor-default',
        )}
      >
        <img
          src={resolvedUrl}
          alt={alt ?? t('common.newsTextWithPictures')}
          onLoad={() => onImageResolved?.({ src: resolvedUrl, originalUrl, alt })}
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

function textContains(haystack: string, needle: string): boolean {
  return needle.length > 0 && haystack.indexOf(needle) >= 0
}

function AnnotatedText({
  text,
  highlights,
  findSpans,
  flashHighlightId,
  onClickHighlight,
  spotlightKeywords,
  activeReading = false,
}: {
  text: string
  highlights: ArticleHighlight[]
  findSpans: FindMatchSpan[]
  flashHighlightId: string | null
  onClickHighlight: (hl: ArticleHighlight, rect: DOMRect) => void
  spotlightKeywords?: string[]
  activeReading?: boolean
}) {
  const { t } = useI18n()
  const activeRef = useRef<HTMLSpanElement | null>(null)
  const spotlightSpans = useMemo(
    () => buildSpotlightSpans(text, spotlightKeywords ?? []),
    [text, spotlightKeywords],
  )
  const segments = useMemo(
    () => buildAnnotatedSegments(text, highlights, findSpans, spotlightSpans),
    [text, highlights, findSpans, spotlightSpans],
  )
  useEffect(() => {
    if (activeReading) {
      activeRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }
  }, [activeReading])

  return (
    <span
      ref={activeRef}
      data-reading-active={activeReading ? 'true' : undefined}
      className={activeReading ? 'rounded-[2px] bg-[var(--accent-soft)]/45' : undefined}
    >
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
            <mark key={`${hl.id}-${seg.start}-${seg.end}`}
              className="gn-mark-hl"
              data-color={hl.color}
              data-highlight-id={hl.id}
              data-flash={flashHighlightId === hl.id ? 'true' : undefined}
              title={hl.note ? t('common.note', { note: hl.note }) : t('common.clickToEditTheHighlight')}>
              <button type="button" className="inline text-left"
              onClick={(event) => {
                event.stopPropagation()
                onClickHighlight(hl, event.currentTarget.getBoundingClientRect())
              }}
            >
              {inner}
              </button>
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
        if (seg.spotlight) {
          return (
            <mark
              key={`${seg.start}-${seg.end}-spot-${i}`}
              data-spotlight="true"
              className="bg-transparent text-inherit underline decoration-dotted decoration-[var(--amber)] underline-offset-[3px]"
            >
              {seg.text}
            </mark>
          )
        }
        return <span key={`${seg.start}-${seg.end}-${i}`}>{seg.text}</span>
      })}
    </span>
  )
}

export function ArticleBlockRenderer({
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
  spotlightKeywords,
  activeReadBlockIndex = null,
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
  spotlightKeywords?: string[]
  activeReadBlockIndex?: number | null
}) {
  const blockIsActive = activeReadBlockIndex === blockIndex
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
      spotlightKeywords={spotlightKeywords}
      activeReading={blockIsActive}
    />
  )

  if (block.type === 'heading') {
    const headingId = `gn-heading-${blockIndex}`
    if (block.level === 2) {
      const renderSecondLevelHeading = () => (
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

      return (
        renderSecondLevelHeading()
      )
    }
    const renderThirdLevelHeading = () => (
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

    return (
      renderThirdLevelHeading()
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
    const renderQuotation = () => (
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

    return (
      renderQuotation()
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
    const renderListBlock = () => (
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
              if (!matchedAnyBound && textContains(bound.decoded, hl.quoteText)) {
                scopedHighlights.push(hl)
              }
            }
          }
          return (
            <li key={`${bound.start}-${item.slice(0, 16)}`} data-list-item-index={idx}>
              {renderText(item, listFindSpans?.get(idx) ?? [], scopedHighlights)}
            </li>
          )
        })}
      </ListTag>
    )

    return (
      renderListBlock()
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
