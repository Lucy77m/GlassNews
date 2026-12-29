import type { ReactNode } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import type { TranslationCacheEntry, TranslationDisplayMode, TranslationUnitInput } from '@/contracts/translation'
import { needsTranslation } from '@/lib/translation-lang'
import { useTranslationKeySnapshot } from '@/lib/translation-store'
import { decodeDisplayEntities } from '@/lib/editorial-display'
import { cn } from '@/lib/utils'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { CachedBilingualOriginal, CachedBilingualTranslation, UncachedBilingualText } from './BilingualTranslation'
import { useBilingualReveal, useBilingualTranslationRequest } from './bilingual-text-actions'

type BilingualTextProps = {
  text: string
  unitId: string
  fieldKind: TranslationUnitInput['fieldKind']
  contextHeadline?: string
  settings: SettingsV1
  variant?: 'quote' | 'title' | 'excerpt'
  quoteWrap?: boolean
  onOpenSettings?: () => void
  onToast?: ToastFn
  className?: string
  compact?: boolean
  inline?: boolean
  onRead?: () => void
  renderOriginal?: (text: string) => ReactNode
  renderTranslated?: (text: string) => ReactNode
}

type TranslationSnapshot = ReturnType<typeof useTranslationKeySnapshot>
type TextRenderer = (text: string) => ReactNode

const primaryTypography = {
  title: 'gn-body font-semibold text-[var(--ink)] leading-[1.45]',
  quote: 'gn-prose text-[var(--ink)] leading-[1.65]',
  excerpt: 'gn-ui text-[var(--ink-muted)] leading-[1.65]',
}

function wrapQuote(text: string, quoteWrap: boolean) {
  return quoteWrap ? '“' + text + '”' : text
}

function renderText(text: string, renderer?: TextRenderer) {
  return renderer ? renderer(text) : text
}

function InlineBilingualText({ original, entry, mode, onRead }: {
  original: string
  entry: TranslationCacheEntry | null
  mode: TranslationDisplayMode
  onRead?: () => void
}) {
  const translation = mode === 'original' ? null : entry
  const content = translation ? <>
    {decodeDisplayEntities(translation.translatedText)}
    {mode === 'bilingual' && <span className="gn-caption mt-1 block font-normal text-[var(--ink-subtle)]">{original}</span>}
  </> : original
  return onRead ? <button type="button" onClick={onRead} className="cursor-pointer text-left hover:underline">{content}</button> : <>{content}</>
}

type BlockPresentation = Pick<BilingualTextProps, 'onOpenSettings' | 'className' | 'compact' | 'renderOriginal' | 'renderTranslated'> & {
  original: string
  variant: NonNullable<BilingualTextProps['variant']>
  quoteWrap: boolean
  runSingleTranslate: ReturnType<typeof useBilingualTranslationRequest>
  reveal: ReturnType<typeof useBilingualReveal>
  snapshot: TranslationSnapshot
}

function CachedBilingualContent({
  snapshot: { mode, pending, error }, entry, reveal, original, variant, quoteWrap, compact = false,
  runSingleTranslate, onOpenSettings, className, renderOriginal, renderTranslated,
}: BlockPresentation & { entry: TranslationCacheEntry }) {
  const primaryClass = primaryTypography[variant]
  const quote = variant === 'quote'
  if (mode === 'original' && !reveal.revealTranslationInline) {
    return <CachedBilingualOriginal className={className} primaryClass={cn(primaryClass, quote && 'font-quote italic')}
      original={renderText(original, renderOriginal)} onRevealTranslation={() => reveal.setRevealTranslationInline(true)} />
  }

  const translated = wrapQuote(decodeDisplayEntities(entry.translatedText), quoteWrap)
  const showOriginal = mode === 'bilingual' || reveal.revealOriginalInline
  return (
    <CachedBilingualTranslation {...{ pending, error, className, primaryClass, entry, mode, compact, quote, onOpenSettings, runSingleTranslate }}
      original={showOriginal ? renderText(original, renderOriginal) : undefined}
      originalRevealed={reveal.revealOriginalInline}
      translation={renderText(translated, renderTranslated)}
      onToggleOriginal={() => reveal.setRevealOriginalInline((value) => !value)}
      onCloseTranslation={() => reveal.setRevealTranslationInline(false)}
    />
  )
}

function BlockBilingualText({ translatable, ...props }: BlockPresentation & { translatable: boolean }) {
  const { original, variant, quoteWrap, className, renderOriginal, runSingleTranslate, onOpenSettings, snapshot } = props
  const { entry, error, pending } = snapshot
  const primaryOriginalClass = cn(primaryTypography[variant], variant === 'quote' && quoteWrap && 'font-quote italic')
  if (!translatable) return <span data-bilingual-role="original" className={cn(primaryOriginalClass, className)}>{renderText(original, renderOriginal)}</span>
  if (entry) return <CachedBilingualContent {...props} entry={entry} />
  return <UncachedBilingualText {...{ error, pending, original, runSingleTranslate, onOpenSettings, className }}
    primaryClass={primaryOriginalClass} />
}

export function BilingualText({
  text, unitId, fieldKind, contextHeadline, settings, variant = 'excerpt', quoteWrap = false,
  onOpenSettings, onToast, className, compact, inline, onRead, renderOriginal, renderTranslated,
}: BilingualTextProps) {
  const snapshot = useTranslationKeySnapshot(text, settings)
  const original = decodeDisplayEntities(text)
  const translatable = needsTranslation(original, settings.translation.targetLang)
  const reveal = useBilingualReveal(snapshot.mode)
  const runSingleTranslate = useBilingualTranslationRequest({ unitId, text, fieldKind, contextHeadline }, settings, onToast)
  if (inline) return <InlineBilingualText original={original} entry={translatable ? snapshot.entry : null} mode={snapshot.mode} onRead={onRead} />
  return <BlockBilingualText original={wrapQuote(original, quoteWrap)}
    {...{ snapshot, translatable, reveal, variant, quoteWrap, compact, className, renderOriginal, renderTranslated, onOpenSettings, runSingleTranslate }} />
}

export function ListTitleText({ text, settings, className = 'gn-ui leading-[1.45]' }: { text: string; settings?: SettingsV1; className?: string }) {
  const { entry, mode } = useTranslationKeySnapshot(text, settings, false, false)
  const original = decodeDisplayEntities(text)
  const translation = mode !== 'original' && entry && settings && needsTranslation(original, settings.translation.targetLang)
    ? decodeDisplayEntities(entry.translatedText)
    : null
  return (
    <span data-list-title="" title={translation ? original : undefined} className={cn('line-clamp-2', className)}>
      {translation || original}
    </span>
  )
}
