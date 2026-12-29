import { EditorialButton } from '@/components/common/EditorialButton'
import { decodeDisplayEntities } from '@/lib/editorial-display'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { BilingualText } from '@/components/common/BilingualText'
import type { ArticleBlock } from '@/contracts/backend'
import type { ArticleHighlight } from '@/contracts/r8'
import { buildAnnotatedSegments, type FindMatchSpan } from '@/lib/highlight-anchor'
import { buildSpotlightSpans } from '@/lib/spotlight-match'
import { loadProxiedImage } from '@/lib/image-proxy'
import { openExternalUrl } from '@/lib/format'
import { showToast, type ToastFn } from '@/lib/toast-store'
import { ArticleImageRetryContext } from './article-image-retries'
import { safeReaderImageOriginal } from './reader-image-original'
import { cn } from '@/lib/utils'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { type LightboxImageItem } from './ImageLightbox'
import { useI18n } from '@/i18n/useI18n'

type ReaderImageProps = {
  proxyUrl: string
  originalUrl: string
  alt?: string
  compact?: boolean
  showOriginalOnFailure?: boolean
  onOpenLightbox?: (item: LightboxImageItem) => void
  onImageResolved?: (item: LightboxImageItem) => void
}

type ImageLoad = { kind: 'loading' | 'failed' } | { kind: 'available'; dataUrl: string }

function useArticleImageLoad(proxyUrl: string, originalUrl: string) {
  const [attempt, setAttempt] = useState(0)
  const [last, setLast] = useState<{ attempt: number; load: ImageLoad }>()
  const inline = proxyUrl.startsWith('data:image/')
  const remote = /^https?:\/\//i.test(originalUrl)
  const useInline = inline && (attempt === 0 || !remote)
  const load: ImageLoad = last?.attempt === attempt ? last.load :
    useInline ? { kind: 'available', dataUrl: proxyUrl } : { kind: remote ? 'loading' : 'failed' }
  const retry = useCallback(() => setAttempt((previous) => previous + 1), [])

  useEffect(() => {
    if (useInline || !remote) return
    let active = true
    const settle = (next: ImageLoad) => {
      if (active) setLast({ attempt, load: next })
    }
    void loadProxiedImage(originalUrl).then((dataUrl) => {
      settle(dataUrl?.startsWith('data:image/') ? { kind: 'available', dataUrl } : { kind: 'failed' })
    }, () => settle({ kind: 'failed' }))
    return () => { active = false }
  }, [attempt, originalUrl, remote, useInline])

  const markDecodeFailed = () => setLast((previous) => previous && previous.attempt > attempt
    ? previous : { attempt, load: { kind: 'failed' } })

  return { load, attempt, markDecodeFailed, retry, canRetry: inline || remote }
}

export function ProxiedArticleImage(props: ReaderImageProps) {
  // Identity changes must never show an image or failure belonging to the previous article.
  return <ArticleImageSession key={JSON.stringify([props.proxyUrl, props.originalUrl])} {...props} />
}

function ArticleImageSession({
  proxyUrl, originalUrl, alt, compact = false, showOriginalOnFailure,
  onOpenLightbox, onImageResolved,
}: ReaderImageProps) {
  const { t } = useI18n()
  const scope = useContext(ArticleImageRetryContext)
  const figure = useRef<HTMLElement>(null)
  const { load, attempt, markDecodeFailed, retry, canRetry } = useArticleImageLoad(proxyUrl, originalUrl)
  const failed = load.kind === 'failed'
  useEffect(() => {
    if (!failed || !canRetry || !scope) return
    return scope.register(retry)
  }, [canRetry, failed, retry, scope])

  return (
    <figure ref={figure} tabIndex={-1} aria-busy={load.kind === 'loading' || undefined}
      className={cn(compact ? 'my-3' : 'my-5', 'min-w-0 space-y-2')}>
      {load.kind === 'failed' && <ReaderImageFailure alt={alt} originalUrl={showOriginalOnFailure ? originalUrl : undefined}
        retry={canRetry ? () => { figure.current?.focus({ preventScroll: true }); retry() } : undefined} />}
      {load.kind === 'loading' && <div aria-hidden className={cn(compact ? 'h-36' : 'h-44',
        'w-full animate-pulse rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)]')} />}
      {load.kind === 'available' && (
        <>
          <EditorialButton
            type="button"
            onClick={() => onOpenLightbox?.({ src: load.dataUrl, originalUrl, alt })}
            disabled={!onOpenLightbox}
            aria-label={onOpenLightbox ? t('common.enlargeToViewImage', { v0: alt ? '：' + alt : '' }) : undefined}
            variant="plain" className={cn('block max-w-full rounded-[var(--r-md)] text-left', onOpenLightbox ? 'cursor-zoom-in' : 'cursor-default')}
          >
            <img
              key={attempt}
              src={load.dataUrl}
              alt={alt ?? t('common.newsTextWithPictures')}
              onError={markDecodeFailed}
              onLoad={() => onImageResolved?.({ src: load.dataUrl, originalUrl, alt })}
              className={cn(compact ? 'max-h-[300px]' : 'max-h-[460px]',
                'w-auto max-w-full rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] object-contain')}
            />
          </EditorialButton>
          {alt && <figcaption className="gn-meta text-[var(--ink-subtle)]">{alt}</figcaption>}
        </>
      )}
    </figure>
  )
}

function ReaderImageFailure({
  alt, originalUrl, retry,
}: { alt?: string; originalUrl?: string; retry?: () => void }) {
  const { t } = useI18n()
  const externalUrl = originalUrl && safeReaderImageOriginal(originalUrl)
  return <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2.5 py-2">
    <p role="status" className="gn-meta break-words text-[var(--ink-muted)]">
      {alt?.trim() || t('common.illustration')}{' · '}{t('r30.image.failed')}
    </p>
    {(retry || externalUrl) && <div className="mt-1 flex flex-wrap items-center gap-1.5">
      {retry && <button type="button" className="gn-reader-mini-btn cursor-pointer" onClick={retry}>{t('r30.image.retry')}</button>}
      {externalUrl && <button type="button" className="gn-reader-mini-btn cursor-pointer" onClick={() => {
        void openExternalUrl(externalUrl).catch(() => showToast(t('common.unableToOpenTheLink'), 'error'))
      }}>{t('r30.image.openOriginal')}</button>}
    </div>}
  </div>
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
              data-find-active={seg.findActive ? 'true' : undefined}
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
              data-find-active={seg.findActive ? 'true' : undefined}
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
  onToast?: ToastFn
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
        showOriginalOnFailure
        onOpenLightbox={onOpenLightbox}
        onImageResolved={onImageResolved}
      />
    </div>
  )
}
