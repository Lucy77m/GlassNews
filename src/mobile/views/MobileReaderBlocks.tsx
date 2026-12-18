import { useEffect, useState } from 'react'
import type { ArticleBlock } from '@/contracts/backend'
import { assertSafePublicUrl, sha256Hex } from '@/core'
import { cn } from '@/lib/utils'
import { fetchSafeMobileImage } from '@/mobile/native/http-bridge'

export type TranslationDisplayMode = 'original' | 'bilingual' | 'translated'

interface MobileReaderBlocksProps {
  blocks: ArticleBlock[]
  translations: Record<number, string>
  mode: TranslationDisplayMode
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

function ReaderBlockItem({
  block,
  translatedText,
  mode,
}: {
  block: ArticleBlock
  translatedText: string | undefined
  mode: TranslationDisplayMode
}) {
  const showOrig = mode === 'original' || mode === 'bilingual' || !translatedText
  const showTrans = (mode === 'bilingual' || mode === 'translated') && Boolean(translatedText)

  if (block.type === 'heading') {
    const Tag = block.level === 2 ? 'h2' : 'h3'
    return (
      <div className="space-y-1 pt-2">
        {showOrig ? (
          <Tag className="gn-mobile-masthead-title text-lg font-semibold leading-snug">
            {block.text}
          </Tag>
        ) : null}
        {showTrans ? (
          <Tag className="gn-mobile-masthead-title text-lg font-semibold leading-snug text-[var(--muted)]">
            {translatedText}
          </Tag>
        ) : null}
      </div>
    )
  }

  if (block.type === 'blockquote') {
    return (
      <blockquote className="space-y-1 border-l-2 border-[var(--rule-strong)] pl-3 text-sm italic text-[var(--muted)]">
        {showOrig ? <p>{block.text}</p> : null}
        {showTrans ? <p className="not-italic text-[var(--ink)]">{translatedText}</p> : null}
      </blockquote>
    )
  }

  if (block.type === 'list') {
    const ListTag = block.ordered ? 'ol' : 'ul'
    return (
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
    )
  }

  if (block.type === 'code') {
    return (
      <pre className="overflow-x-auto rounded-lg border border-[var(--rule)] bg-[var(--canvas)] p-3 font-mono text-xs">
        <code>{block.text}</code>
      </pre>
    )
  }

  if (block.type === 'image') {
    const rawSrc = block.originalUrl || block.proxyUrl
    if (!rawSrc) return null
    let safeHttpsSrc: string
    try {
      safeHttpsSrc = assertSafePublicUrl(rawSrc, { requireHttps: true }).toString()
    } catch {
      return null
    }
    return <SafeReaderImage src={safeHttpsSrc} alt={block.alt ?? ''} />
  }

  return (
    <div className="space-y-1.5">
      {showOrig ? <p className="text-base leading-relaxed text-[var(--ink)]">{block.text}</p> : null}
      {showTrans ? (
        <p className="rounded-md bg-[var(--canvas)] px-2.5 py-1.5 text-sm leading-relaxed text-[var(--ink)]">
          {translatedText}
        </p>
      ) : null}
    </div>
  )
}

function SafeReaderImage({ src, alt }: { src: string; alt: string }) {
  const [resolvedSrc, setResolvedSrc] = useState<string>(src)
  const [fallbackTried, setFallbackTried] = useState(false)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    setResolvedSrc(src)
    setFallbackTried(false)
    setHidden(false)
  }, [src])

  if (hidden) return null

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
      <img
        src={resolvedSrc}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={handleImageError}
        className="max-h-80 w-full rounded-lg border border-[var(--rule)] object-contain"
      />
      {alt ? <figcaption className="text-xs text-[var(--muted)]">{alt}</figcaption> : null}
    </figure>
  )
}

export function MobileReaderBlocks({ blocks, translations, mode }: MobileReaderBlocksProps) {
  return (
    <div className="gn-mobile-card space-y-3.5 p-4" data-testid="reader-blocks">
      {blocks.map((block, idx) => (
        <ReaderBlockItem
          key={buildBlockKey(block, idx)}
          block={block}
          translatedText={translations[idx]}
          mode={mode}
        />
      ))}
    </div>
  )
}
