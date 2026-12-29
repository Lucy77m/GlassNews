import { Badge } from '@/components/common/Badge'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { ReactNode } from 'react'
import { Languages, Loader2, RefreshCw, BookOpen } from 'lucide-react'
import type { TranslationCacheEntry, TranslationDisplayMode, TranslationEngineKind, TranslationErrorCode } from '@/contracts/translation'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'

type Translate = (force: boolean, engineOverride?: TranslationEngineKind) => Promise<void>
type DisplayError = { code: TranslationErrorCode; message: string }
type TranslationPresentationProps = {
  primaryClass: string
  className?: string
  pending: boolean
  error?: DisplayError
  onOpenSettings?: () => void
  runSingleTranslate: Translate
}

const QUIET = 'pointer-events-none opacity-0 transition-opacity group-hover/paragraph:pointer-events-auto group-hover/paragraph:opacity-100 group-focus-within/paragraph:pointer-events-auto group-focus-within/paragraph:opacity-100 motion-reduce:transition-none'
const translationActions = 'gn-meta flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]'
function TranslationError({ error, onOpenSettings, inline }: {
  error: DisplayError
  onOpenSettings?: () => void
  inline?: boolean
}) {
  const { t } = useI18n()
  const settingsLink = error.code === 'missing_credential' && onOpenSettings && (
    <button type="button" onClick={(event) => { event.stopPropagation(); onOpenSettings() }}
      className="cursor-pointer font-semibold text-[var(--accent)] underline underline-offset-2"
    >{t(inline ? 'common.goToModelConfiguration' : 'common.goToConfiguration')}</button>
  )
  if (inline) return <><span className="text-[var(--vermilion)]">{error.message}</span>{settingsLink}</>
  return <div className="gn-meta flex flex-wrap items-center gap-2 text-[var(--vermilion)]"><span>{error.message}</span>{settingsLink}</div>
}

export function UncachedBilingualText({
  primaryClass, original, className, pending, error, onOpenSettings, runSingleTranslate,
}: TranslationPresentationProps & { original: string }) {
  const { t } = useI18n()
  return (
    <div className={cn('group/paragraph space-y-1.5', className)}>
      <div className={primaryClass}>{original}</div>
      <div className={cn(translationActions, !pending && !error && QUIET)}>
        <EditorialButton type="button" disabled={pending}
          onClick={(event) => { event.stopPropagation(); void runSingleTranslate(false) }}
          variant="plain" className="inline-flex items-center gap-1 border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-0.5 font-medium text-[var(--accent)] hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] disabled:opacity-60"
        >
          {pending ? <Loader2 size={14} className="animate-spin" /> : <Languages size={14} />}
          <span>{pending ? t('common.translating') : t('common.translate')}</span>
        </EditorialButton>
        {error && <TranslationError error={error} inline onOpenSettings={onOpenSettings} />}
      </div>
    </div>
  )
}

export function CachedBilingualOriginal({
  original, primaryClass, className, onRevealTranslation,
}: {
  original: ReactNode
  primaryClass: string
  className?: string
  onRevealTranslation: () => void
}) {
  const { t } = useI18n()
  return (
    <div className={cn('group/paragraph space-y-1.5', className)}>
      <div data-bilingual-role="original" className={primaryClass}>{original}</div>
      <div data-bilingual-role="controls" className={cn(translationActions, QUIET)}>
        <EditorialButton type="button" onClick={(event) => { event.stopPropagation(); onRevealTranslation() }}
          variant="plain" className="inline-flex items-center gap-1 border border-[var(--rule)] bg-[var(--surface-tint)] px-1.5 py-0.5 font-medium text-[var(--ink-muted)] hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
        >
          <Languages size={14} />
          <span>{t('common.showTranslation')}</span>
        </EditorialButton>
      </div>
    </div>
  )
}

type TranslationControls = {
  entry: TranslationCacheEntry
  mode: TranslationDisplayMode
  originalRevealed: boolean
  onToggleOriginal: () => void
  onCloseTranslation: () => void
}

function TranslationModeAction({
  mode, originalRevealed, onToggleOriginal, onCloseTranslation,
}: Pick<TranslationControls, 'mode' | 'originalRevealed' | 'onToggleOriginal' | 'onCloseTranslation'>) {
  const { t } = useI18n()
  if (mode === 'bilingual') return null
  const originalMode = mode === 'original'
  const action = originalMode ? onCloseTranslation : onToggleOriginal
  const revealLabel = originalRevealed ? t('common.closeTheOriginalText') : t('common.viewOriginalText')
  return <EditorialButton type="button" variant="plain" className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]"
    onClick={(event) => { event.stopPropagation(); action() }}>
    {originalMode ? t('common.onlyReadTheOriginalText') : revealLabel}
  </EditorialButton>
}

function TranslationRetriggers({
  entry, pending, runSingleTranslate,
}: Pick<TranslationControls, 'entry'> & Pick<TranslationPresentationProps, 'pending' | 'runSingleTranslate'>) {
  const { t } = useI18n()
  const fallbackKey = entry.origin === 'sample' ? 'common.realTimeRetranslation' : 'common.retranslation'
  return (
    <>
      <EditorialButton type="button" disabled={pending}
        onClick={(event) => { event.stopPropagation(); void runSingleTranslate(true) }}
        variant="plain" className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] disabled:opacity-50"
      >
        {pending ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
        <span>{t(pending ? 'common.retranslating' : fallbackKey)}</span>
      </EditorialButton>
      {(entry.engineTier === 'free' || entry.origin === 'sample') && (
        <EditorialButton type="button" disabled={pending} title={t('common.aiRefinedTranslationUsingConfigured')}
          onClick={(event) => { event.stopPropagation(); void runSingleTranslate(true, 'byok-llm') }}
          variant="plain" className="inline-flex items-center gap-1 border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-medium text-[var(--accent)] hover:bg-[var(--accent-soft-hover)] disabled:opacity-50"
        >
          <BookOpen size={14} />
          <span>{t('engine.byok-llm')}</span>
        </EditorialButton>
      )}
    </>
  )
}

function TranslationProvenance({ entry }: { entry: TranslationCacheEntry }) {
  const { t } = useI18n()
  const { origin, engineTier, engineLabel } = entry
  const label = origin === 'sample' || engineTier === 'free' ? engineLabel
    : t(engineTier === 'ai' ? 'common.aiRefinedTranslation' : 'common.translation', { engineLabel })
  return <Badge className="bg-[var(--surface-subtle)]">{label}</Badge>
}

export function CachedBilingualTranslation({
  primaryClass, className, pending, error, onOpenSettings, runSingleTranslate,
  original, translation, quote, compact, ...controls
}: TranslationPresentationProps & TranslationControls & {
  original?: ReactNode
  translation: ReactNode
  quote: boolean
  compact: boolean
}) {
  return (
    <div className={cn('group/paragraph', compact ? 'space-y-1' : 'space-y-1.5', className)}>
      <div data-bilingual-role="translated" className={primaryClass}>{translation}</div>
      {(controls.mode === 'bilingual' || controls.originalRevealed) && (
        <div data-bilingual-role="original" className={cn(
          'border-l-2 border-[var(--rule-strong)] pl-2.5 gn-caption text-[var(--ink-subtle)] leading-[1.55]',
          quote && 'font-quote italic',
        )}>{original}</div>
      )}
      <div data-bilingual-role="controls" className={cn(translationActions, !pending && !error && QUIET)}>
        <TranslationProvenance entry={controls.entry} />
        <TranslationModeAction {...controls} />
        <TranslationRetriggers entry={controls.entry} pending={pending} runSingleTranslate={runSingleTranslate} />
      </div>
      {error && <TranslationError error={error} onOpenSettings={onOpenSettings} />}
    </div>
  )
}
