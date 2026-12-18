import { useEffect, useState } from 'react'
import { Copy, Highlighter, Image as ImageIcon, Trash2, Volume2, X } from 'lucide-react'
import type { ArticleBlock } from '@/contracts/backend'
import { assertSafePublicUrl, sha256Hex } from '@/core'
import { cn } from '@/lib/utils'
import { fetchSafeMobileImage } from '@/mobile/native/http-bridge'
import type { MobileHighlightColor, MobileHighlightRow } from '@/mobile/storage'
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

interface MobileReaderBlocksProps {
  blocks: ArticleBlock[]
  translations: Record<number, string>
  mode: TranslationDisplayMode
  highlights?: MobileHighlightRow[]
  activeTtsBlockIndex?: number | null
  wifiOnlyImages?: boolean
  isCellular?: boolean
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
  const [resolvedSrc, setResolvedSrc] = useState<string>(src)
  const [fallbackTried, setFallbackTried] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [loadedByTap, setLoadedByTap] = useState(!deferLoad)

  useEffect(() => {
    setResolvedSrc(src)
    setFallbackTried(false)
    setHidden(false)
    setLoadedByTap(!deferLoad)
  }, [src, deferLoad])

  if (hidden) return null

  if (!loadedByTap) {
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

  const handleImageError = () => {
    if (fallbackTried) {
      setHidden(true)
      return
    }
    setFallbackTried(true)
    void fetchSafeMobileImage(src).then((dataUrl) => {
      if (dataUrl) {
        setResolvedSrc(dataUrl)
      } else {
        setHidden(true)
      }
    })
  }

  return (
    <figure className="space-y-1">
      <button
        type="button"
        onClick={() => onOpenLightbox(resolvedSrc, alt)}
        className="block w-full text-left"
        aria-label={alt || t('mobile.reader.title')}
      >
        <img
          src={resolvedSrc}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={handleImageError}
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
    return (
      <div className={wrapperCls}>
        <ListTag
          className={cn(
            'space-y-1 pl-5 text-sm leading-relaxed',
            block.ordered ? 'list-decimal' : 'list-disc',
          )}
        >
          {block.items.map((item, itemIdx) => (
            <li key={`${itemIdx}-${sha256Hex(item).slice(0, 12)}`}>{item}</li>
          ))}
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
        <div className="space-y-1 pt-1">
          {showOrig ? (
            <p className="gn-mobile-masthead-title text-lg font-semibold leading-snug">
              {block.text}
            </p>
          ) : null}
          {showTrans ? (
            <p className="gn-mobile-masthead-title text-lg font-semibold leading-snug text-[var(--muted)]">
              {translatedText}
            </p>
          ) : null}
        </div>
      ) : block.type === 'blockquote' ? (
        <blockquote className="space-y-1 border-l-2 border-[var(--rule-strong)] pl-3 text-sm italic text-[var(--muted)]">
          {showOrig ? <p>{block.text}</p> : null}
          {showTrans ? <p className="not-italic text-[var(--ink)]">{translatedText}</p> : null}
        </blockquote>
      ) : (
        <div className="space-y-1.5">
          {showOrig ? (
            <p className="text-base leading-relaxed text-[var(--ink)]">{block.text}</p>
          ) : null}
          {showTrans ? (
            <p className="rounded-md bg-[var(--canvas)] px-2.5 py-1.5 text-sm leading-relaxed text-[var(--ink)]">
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
  isCellular = false,
  t,
  onSaveHighlight,
  onDeleteHighlight,
  onListenFromBlock,
  onCopyQuote,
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

  const deferImages = wifiOnlyImages && isCellular

  return (
    <>
      <div className="gn-mobile-card space-y-2.5 p-4" data-testid="reader-blocks">
        {blocks.map((block, idx) => {
          const existing = highlightByBlock.get(idx)
          const isSelected = selectedIndex === idx
          const plain = getBlockPlainText(block)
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
                  </div>
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      {lightbox ? (
        <div
          className="gn-mobile-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.alt || t('mobile.reader.title')}
          data-testid="reader-image-lightbox"
        >
          <button
            type="button"
            onClick={() => setLightbox(null)}
            className="gn-mobile-touch fixed right-4 top-4 inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] bg-[var(--sheet)] px-3.5 text-xs font-medium text-[var(--ink)]"
            aria-label={t('mobile.a2.reader.closeLightbox')}
          >
            <X className="h-4 w-4" />
            <span>{t('mobile.a2.reader.closeLightbox')}</span>
          </button>
          <img
            src={lightbox.src}
            alt={lightbox.alt}
            referrerPolicy="no-referrer"
            className="max-h-[85vh] max-w-full rounded-lg object-contain"
          />
        </div>
      ) : null}
    </>
  )
}
