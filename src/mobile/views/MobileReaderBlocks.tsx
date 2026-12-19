import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Capacitor } from '@capacitor/core'
import { Copy, FolderPlus, Highlighter, Image as ImageIcon, Sparkles, Trash2, Volume2 } from 'lucide-react'
import type { ArticleBlock } from '@/contracts/backend'
import { assertSafePublicUrl, sha256Hex } from '@/core'
import { cn } from '@/lib/utils'
import { fetchSafeMobileImage } from '@/mobile/native/http-bridge'
import type { MobileHighlightColor, MobileHighlightRow } from '@/mobile/storage'
import type { PaperThemeId } from '@/styles/palette'
import { MobilePinchLightbox } from './MobilePinchLightbox'
import type { MobileTranslateFn } from './time-format'

export type TranslationDisplayMode = 'original' | 'bilingual' | 'translated'

const HIGHLIGHT_COLORS: Array<{
  id: MobileHighlightColor
  cls: string
  labelKey: Parameters<MobileTranslateFn>[0]
}> = [
  { id: 'amber', cls: 'gn-mobile-hl-amber', labelKey: 'mobile.a2.reader.colorAmber' },
  { id: 'sage', cls: 'gn-mobile-hl-sage', labelKey: 'mobile.a2.reader.colorSage' },
  { id: 'rose', cls: 'gn-mobile-hl-rose', labelKey: 'mobile.a2.reader.colorRose' },
]

function highlightClassFor(color: MobileHighlightColor): string {
  if (color === 'sage') return 'gn-mobile-hl-sage'
  if (color === 'rose') return 'gn-mobile-hl-rose'
  return 'gn-mobile-hl-amber'
}

/** Count case-insensitive substring matches for the in-page find bar. */
export function countTextMatches(text: string, query: string): number {
  const q = query.trim().toLowerCase()
  if (!q) return 0
  let count = 0
  let from = 0
  const lower = text.toLowerCase()
  while (from <= lower.length - q.length) {
    const idx = lower.indexOf(q, from)
    if (idx < 0) break
    count += 1
    from = idx + q.length
  }
  return count
}

/** Pure React text splitter — renders safe `<mark>` hits without raw HTML injection. */
function renderMarkedText(
  text: string,
  query: string,
  startIndex: number,
  activeIndex: number,
): { nodes: ReactNode; nextIndex: number } {
  const q = query.trim()
  if (!q) return { nodes: text, nextIndex: startIndex }
  const lower = text.toLowerCase()
  const needle = q.toLowerCase()
  const parts: ReactNode[] = []
  let cursor = 0
  let absolute = startIndex
  let key = 0
  while (cursor < text.length) {
    const idx = lower.indexOf(needle, cursor)
    if (idx < 0) {
      parts.push(text.slice(cursor))
      break
    }
    if (idx > cursor) parts.push(text.slice(cursor, idx))
    const matched = text.slice(idx, idx + q.length)
    const isActive = absolute === activeIndex
    parts.push(
      <mark
        key={`m-${absolute}-${key}`}
        id={`reader-match-${absolute}`}
        className={cn(
          'rounded-sm px-0.5',
          isActive ? 'bg-[var(--ink)] text-[var(--canvas)]' : 'gn-mobile-hl-amber text-[var(--ink)]',
        )}
      >
        {matched}
      </mark>,
    )
    key += 1
    absolute += 1
    cursor = idx + q.length
  }
  return { nodes: parts, nextIndex: absolute }
}

interface MobileReaderBlocksProps {
  blocks: ArticleBlock[]
  translations: Record<number, string>
  mode: TranslationDisplayMode
  highlights?: MobileHighlightRow[]
  activeTtsBlockIndex?: number | null
  wifiOnlyImages?: boolean
  isWifi?: boolean
  readerFontFamily?: 'serif' | 'sans'
  readerLineHeight?: number
  paperTheme?: PaperThemeId
  findQuery?: string
  activeMatchIndex?: number
  t: MobileTranslateFn
  onSaveHighlight?: (
    blockIndex: number,
    quoteText: string,
    color: MobileHighlightColor,
    note: string,
    existingId?: string,
  ) => Promise<void>
  onDeleteHighlight?: (id: string) => Promise<void>
  onListenFromBlock?: (blockIndex: number) => void
  onCopyQuote?: (text: string) => void
  onGenerateQuoteCard?: (text: string) => void
  onAddToDossier?: (text: string) => void
}

function buildBlockKey(block: ArticleBlock, index: number): string {
  const sig =
    block.type === 'image'
      ? block.originalUrl || block.proxyUrl
      : block.type === 'list'
        ? block.items.join('|')
        : block.text
  return `${block.type}-${sha256Hex(`${index}:${sig}`).slice(0, 12)}`
}

function getBlockPlainText(block: ArticleBlock): string {
  if (block.type === 'image') return ''
  if (block.type === 'list') return block.items.join('\n')
  return block.text
}

function SafeReaderImage({
  src,
  alt,
  deferLoad,
  t,
  onOpenLightbox,
}: {
  src: string
  alt: string
  deferLoad: boolean
  t: MobileTranslateFn
  onOpenLightbox: (src: string, alt: string) => void
}) {
  const native = Capacitor.isNativePlatform()
  const [checkedData, setCheckedData] = useState<string | null>(null)
  const resolvedSrc = native ? checkedData : src
  const figureRef = useRef<HTMLElement>(null)
  const [hidden, setHidden] = useState(false)
  const [loadedByTap, setLoadedByTap] = useState(false)

  useEffect(() => {
    if (!native || (deferLoad && !loadedByTap)) return
    const controller = new AbortController()
    const load = () => {
      void fetchSafeMobileImage(src, { signal: controller.signal }).then((data) => {
        if (controller.signal.aborted) return
        if (data) setCheckedData(data)
        else setHidden(true)
      })
    }
    let observer: IntersectionObserver | undefined
    if (figureRef.current && !loadedByTap && typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver((entries) => {
        if (entries.some(entry => entry.isIntersecting)) {
          observer?.disconnect()
          load()
        }
      }, { rootMargin: '150px' })
      observer.observe(figureRef.current)
    } else load()
    return () => { observer?.disconnect(); controller.abort() }
  }, [native, src, deferLoad, loadedByTap])

  if (hidden) return null

  if (deferLoad && !loadedByTap) {
    return (
      <button
        type="button"
        onClick={() => setLoadedByTap(true)}
        className="gn-mobile-touch flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--rule-strong)] bg-[var(--canvas)] px-4 py-5 text-xs font-medium text-[var(--muted)]"
        data-testid="reader-cellular-image-placeholder"
      >
        <ImageIcon className="h-4 w-4 shrink-0" />
        <span>{t('mobile.a2.reader.tapToLoadImage')}</span>
      </button>
    )
  }

  return (
    <figure ref={figureRef} className="min-h-6 space-y-1">
      <button
        type="button"
        disabled={!resolvedSrc}
        onClick={() => { if (resolvedSrc) onOpenLightbox(resolvedSrc, alt) }}
        className="block w-full text-left"
        aria-label={alt || t('mobile.reader.title')}
      >
        <img
          src={resolvedSrc ?? undefined}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => { if (resolvedSrc) setHidden(true) }}
          className="max-h-80 w-full rounded-lg border border-[var(--rule)] object-contain"
        />
      </button>
      {alt ? <figcaption className="text-xs text-[var(--muted)]">{alt}</figcaption> : null}
    </figure>
  )
}

function ReaderBlockItem({
  block,
  index,
  translatedText,
  mode,
  highlight,
  isTtsActive,
  isSelected,
  deferImages,
  readerStyle,
  findQuery,
  activeMatchIndex,
  matchStartIndex,
  t,
  onSelectBlock,
  onOpenLightbox,
}: {
  block: ArticleBlock
  index: number
  translatedText: string | undefined
  mode: TranslationDisplayMode
  highlight: MobileHighlightRow | undefined
  isTtsActive: boolean
  isSelected: boolean
  deferImages: boolean
  readerStyle: CSSProperties
  findQuery: string
  activeMatchIndex: number
  matchStartIndex: number
  t: MobileTranslateFn
  onSelectBlock: (index: number) => void
  onOpenLightbox: (src: string, alt: string) => void
}) {
  const showOrig = mode === 'original' || mode === 'bilingual' || !translatedText
  const showTrans = (mode === 'bilingual' || mode === 'translated') && Boolean(translatedText)
  const wrapperCls = cn(
    'rounded-lg px-2 py-1 transition-colors',
    highlight && highlightClassFor(highlight.color),
    isTtsActive && 'gn-mobile-tts-active',
    isSelected && 'ring-1 ring-[var(--ink)]',
  )

  if (block.type === 'image') {
    const rawSrc = block.originalUrl || block.proxyUrl
    if (!rawSrc) return null
    let safeHttpsSrc: string
    try {
      safeHttpsSrc = assertSafePublicUrl(rawSrc, { requireHttps: true }).toString()
    } catch {
      return null
    }
    return (
      <SafeReaderImage
        key={`${safeHttpsSrc}-${deferImages ? '1' : '0'}`}
        src={safeHttpsSrc}
        alt={block.alt ?? ''}
        deferLoad={deferImages}
        t={t}
        onOpenLightbox={onOpenLightbox}
      />
    )
  }

  if (block.type === 'code') {
    return (
      <pre className="overflow-x-auto rounded-lg border border-[var(--rule)] bg-[var(--canvas)] p-3 font-mono text-xs">
        <code>{block.text}</code>
      </pre>
    )
  }

  if (block.type === 'list') {
    const ListTag = block.ordered ? 'ol' : 'ul'
    let offset = matchStartIndex
    return (
      <div className={wrapperCls}>
        <ListTag
          className={cn(
            'space-y-1 pl-5 text-sm',
            block.ordered ? 'list-decimal' : 'list-disc',
          )}
          style={readerStyle}
        >
          {block.items.map((item, itemIdx) => {
            const rendered = renderMarkedText(item, findQuery, offset, activeMatchIndex)
            offset = rendered.nextIndex
            return <li key={`${itemIdx}-${sha256Hex(item).slice(0, 12)}`}>{rendered.nodes}</li>
          })}
        </ListTag>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={() => onSelectBlock(index)}
      className={cn('block w-full text-left', wrapperCls)}
      data-testid={`reader-block-${index}`}
    >
      {block.type === 'heading' ? (
        <div className="space-y-1 pt-1" style={readerStyle}>
          {showOrig ? (
            <p className="gn-mobile-masthead-title text-lg font-semibold leading-snug">
              {renderMarkedText(block.text, findQuery, matchStartIndex, activeMatchIndex).nodes}
            </p>
          ) : null}
          {showTrans ? (
            <p className="gn-mobile-masthead-title text-lg font-semibold leading-snug text-[var(--muted)]">
              {translatedText}
            </p>
          ) : null}
        </div>
      ) : block.type === 'blockquote' ? (
        <blockquote
          className="space-y-1 border-l-2 border-[var(--rule-strong)] pl-3 text-sm italic text-[var(--muted)]"
          style={readerStyle}
        >
          {showOrig ? <p>{renderMarkedText(block.text, findQuery, matchStartIndex, activeMatchIndex).nodes}</p> : null}
          {showTrans ? <p className="not-italic text-[var(--ink)]">{translatedText}</p> : null}
        </blockquote>
      ) : (
        <div className="space-y-1.5" style={readerStyle}>
          {showOrig ? (
            <p className="text-base text-[var(--ink)]">
              {renderMarkedText(block.text, findQuery, matchStartIndex, activeMatchIndex).nodes}
            </p>
          ) : null}
          {showTrans ? (
            <p className="rounded-md bg-[var(--canvas)] px-2.5 py-1.5 text-sm text-[var(--ink)]">
              {translatedText}
            </p>
          ) : null}
        </div>
      )}
      {highlight?.note ? (
        <p className="mt-1.5 border-t border-[var(--rule)] pt-1 text-xs text-[var(--muted)]">
          {highlight.note}
        </p>
      ) : null}
    </button>
  )
}

export function MobileReaderBlocks({
  blocks,
  translations,
  mode,
  highlights = [],
  activeTtsBlockIndex = null,
  wifiOnlyImages = false,
  isWifi = false,
  readerFontFamily = 'serif',
  readerLineHeight = 1.7,
  paperTheme = 'studio-white',
  findQuery = '',
  activeMatchIndex = -1,
  t,
  onSaveHighlight,
  onDeleteHighlight,
  onListenFromBlock,
  onCopyQuote,
  onGenerateQuoteCard,
  onAddToDossier,
}: MobileReaderBlocksProps) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)
  const [selectedColor, setSelectedColor] = useState<MobileHighlightColor>('amber')
  const [noteInput, setNoteInput] = useState('')
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null)

  const highlightByBlock = new Map<number, MobileHighlightRow>()
  for (const h of highlights) {
    highlightByBlock.set(h.block_index, h)
  }

  const handleSelectBlock = (idx: number) => {
    if (selectedIndex === idx) {
      setSelectedIndex(null)
      return
    }
    const existing = highlightByBlock.get(idx)
    setSelectedIndex(idx)
    setSelectedColor(existing?.color ?? 'amber')
    setNoteInput(existing?.note ?? '')
  }

  const deferImages = wifiOnlyImages && !isWifi
  const readerStyle: CSSProperties = {
    fontFamily:
      readerFontFamily === 'sans'
        ? 'Inter, "Noto Sans SC", system-ui, -apple-system, sans-serif'
        : 'Georgia, "Noto Serif SC", "Songti SC", "SimSun", serif',
    lineHeight: String(readerLineHeight),
  }

  let matchOffset = 0
  return (
    <>
      <div className="gn-mobile-card space-y-2.5 p-4" data-testid="reader-blocks">
        {blocks.map((block, idx) => {
          const existing = highlightByBlock.get(idx)
          const isSelected = selectedIndex === idx
          const plain = getBlockPlainText(block)
          const startMatch = matchOffset
          matchOffset += countTextMatches(plain, findQuery)
          return (
            <div key={buildBlockKey(block, idx)} className="space-y-2">
              <ReaderBlockItem
                block={block}
                index={idx}
                translatedText={translations[idx]}
                mode={mode}
                highlight={existing}
                isTtsActive={activeTtsBlockIndex === idx}
                isSelected={isSelected}
                deferImages={deferImages}
                readerStyle={readerStyle}
                findQuery={findQuery}
                activeMatchIndex={activeMatchIndex}
                matchStartIndex={startMatch}
                t={t}
                onSelectBlock={handleSelectBlock}
                onOpenLightbox={(src, alt) => setLightbox({ src, alt })}
              />

              {isSelected && plain ? (
                <div
                  className="space-y-2.5 rounded-xl border border-[var(--rule-strong)] bg-[var(--canvas)] p-3"
                  data-testid="reader-highlight-toolbar"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ink)]">
                      <Highlighter className="h-3.5 w-3.5" />
                      <span>{t('mobile.a2.reader.highlightSection')}</span>
                    </span>
                    <div className="flex gap-1.5">
                      {HIGHLIGHT_COLORS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedColor(c.id)}
                          className={cn(
                            'gn-mobile-touch rounded-full border px-2.5 text-xs font-medium text-[var(--ink)]',
                            c.cls,
                            selectedColor === c.id
                              ? 'border-[var(--ink)] font-semibold'
                              : 'border-[var(--rule)]',
                          )}
                        >
                          {t(c.labelKey)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder={t('mobile.a2.reader.notePlaceholder')}
                    className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--sheet)] px-3 text-sm text-[var(--ink)]"
                  />

                  <div className="flex flex-wrap items-center gap-1.5">
                    {onSaveHighlight ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await onSaveHighlight(idx, plain, selectedColor, noteInput, existing?.id)
                          setSelectedIndex(null)
                        }}
                        className="gn-mobile-touch rounded-full border border-[var(--ink)] bg-[var(--ink)] px-3.5 text-xs font-medium text-[var(--canvas)]"
                        data-testid="reader-save-highlight-btn"
                      >
                        {t('mobile.a2.reader.saveHighlight')}
                      </button>
                    ) : null}

                    {existing && onDeleteHighlight ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteHighlight(existing.id)
                          setSelectedIndex(null)
                        }}
                        className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs text-[var(--muted)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{t('mobile.a2.reader.deleteHighlight')}</span>
                      </button>
                    ) : null}

                    {onListenFromBlock ? (
                      <button
                        type="button"
                        onClick={() => {
                          onListenFromBlock(idx)
                          setSelectedIndex(null)
                        }}
                        className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs text-[var(--ink)]"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>{t('mobile.a2.audio.listenFromHere')}</span>
                      </button>
                    ) : null}

                    {onCopyQuote ? (
                      <button
                        type="button"
                        onClick={() => {
                          onCopyQuote(plain)
                          setSelectedIndex(null)
                        }}
                        className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs text-[var(--ink)]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>{t('mobile.a2.reader.copyQuote')}</span>
                      </button>
                    ) : null}

                    {onAddToDossier ? (
                      <button
                        type="button"
                        onClick={() => {
                          onAddToDossier(plain)
                          setSelectedIndex(null)
                        }}
                        className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs text-[var(--ink)]"
                        data-testid="reader-add-dossier-btn"
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                        <span>{t('mobile.a3.reader.addDossier')}</span>
                      </button>
                    ) : null}

                    {onGenerateQuoteCard ? (
                      <button
                        type="button"
                        onClick={() => {
                          onGenerateQuoteCard(plain)
                          setSelectedIndex(null)
                        }}
                        className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs text-[var(--ink)]"
                        data-testid="reader-quote-card-btn"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>{t('mobile.a3.dossier.quoteCard')}</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      {lightbox ? (
        <MobilePinchLightbox
          src={lightbox.src}
          alt={lightbox.alt}
          paperTheme={paperTheme}
          t={t}
          onClose={() => setLightbox(null)}
        />
      ) : null}
    </>
  )
}
