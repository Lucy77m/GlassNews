import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Languages, Loader2, RefreshCw, Sparkles } from 'lucide-react'
import type { TranslationEngineKind, TranslationUnitInput } from '@/contracts/translation'
import { needsTranslation } from '@/lib/translation-lang'
import { translateUnits, useTranslationKeySnapshot } from '@/lib/translation-store'
import { decodeDisplayEntities } from '@/lib/editorial-display'
import { cn } from '@/lib/utils'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'

type BilingualTextProps = {
  text: string
  unitId: string
  fieldKind: TranslationUnitInput['fieldKind']
  contextHeadline?: string
  settings: SettingsV1
  variant?: 'quote' | 'title' | 'excerpt'
  quoteWrap?: boolean
  onOpenSettings?: () => void
  onToast?: (message: string) => void
  className?: string
  compact?: boolean
  inline?: boolean
  onRead?: () => void
  renderOriginal?: (text: string) => ReactNode
  renderTranslated?: (text: string) => ReactNode
}

export function BilingualText({
  text,
  unitId,
  fieldKind,
  contextHeadline,
  settings,
  variant = 'excerpt',
  quoteWrap = false,
  onOpenSettings,
  onToast,
  className,
  compact = false,
  inline,
  onRead,
  renderOriginal,
  renderTranslated,
}: BilingualTextProps) {
  const { t } = useI18n()

  const { entry, pending, error, mode } = useTranslationKeySnapshot(text, settings)
  const original = decodeDisplayEntities(text)
  const [revealState, setRevealState] = useState<{ mode: string; original: boolean; translation: boolean }>({
    mode,
    original: false,
    translation: false,
  })
  const revealOriginalInline = revealState.mode === mode && revealState.original
  const revealTranslationInline = revealState.mode === mode && revealState.translation
  const setRevealOriginalInline = (updater: boolean | ((prev: boolean) => boolean)) =>
    setRevealState((prev) => {
      const current = prev.mode === mode ? prev.original : false
      return { mode, original: typeof updater === 'function' ? updater(current) : updater, translation: prev.mode === mode ? prev.translation : false }
    })
  const setRevealTranslationInline = (updater: boolean | ((prev: boolean) => boolean)) =>
    setRevealState((prev) => {
      const current = prev.mode === mode ? prev.translation : false
      return { mode, original: prev.mode === mode ? prev.original : false, translation: typeof updater === 'function' ? updater(current) : updater }
    })
  const controllerRef = useRef<AbortController | null>(null)
  useEffect(() => () => controllerRef.current?.abort(), [text, settings.translation, settings.byok])

  const translatable = needsTranslation(original, settings.translation.targetLang)
  const formattedOriginal = quoteWrap ? `“${original}”` : original

  // One canonical style for the primary line, reused by translated text AND by
  // every original/untranslated fallback so typography never drifts between states.
  const primaryClass =
    variant === 'title'
      ? 'gn-body font-semibold text-[var(--ink)] leading-[1.45]'
      : variant === 'quote'
        ? 'gn-prose text-[var(--ink)] leading-[1.65]'
        : 'gn-ui text-[var(--ink-muted)] leading-[1.65]'

  if (inline) {
    const hit = translatable && mode !== 'original' && entry
    const content = hit ? <>
      {decodeDisplayEntities(hit.translatedText)}
      {mode === 'bilingual' && <span className="gn-caption mt-1 block font-normal text-[var(--ink-subtle)]">{original}</span>}
    </> : original
    return onRead ? <button type="button" onClick={onRead} className="cursor-pointer text-left hover:underline">{content}</button> : <>{content}</>
  }

  if (!translatable) {
    return (
      <span
        data-bilingual-role="original"
        className={cn(
          primaryClass,
          variant === 'quote' && quoteWrap && 'font-quote italic',
          className,
        )}
      >
        {renderOriginal ? renderOriginal(formattedOriginal) : formattedOriginal}
      </span>
    )
  }

  const runSingleTranslate = async (force: boolean, engineOverride?: TranslationEngineKind) => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    const res = await translateUnits(
      [
        {
          unitId,
          text,
          fieldKind,
          contextHeadline,
        },
      ],
      settings,
      { force, signal: controller.signal, engineOverride },
    )
    if (controller.signal.aborted) return
    controllerRef.current = null
    if (res.errorMessage && onToast) {
      onToast(res.errorMessage)
    }
  }

  const originalMutedClass =
    variant === 'quote'
      ? 'font-quote gn-caption italic text-[var(--ink-subtle)] leading-[1.55]'
      : 'gn-caption text-[var(--ink-subtle)] leading-[1.55]'

  const provenanceLabel = entry
    ? entry.origin === 'sample'
      ? entry.engineLabel
      : entry.engineTier === 'free'
        ? entry.engineLabel
        : entry.engineTier === 'ai'
          ? t('common.aiRefinedTranslation', { engineLabel: entry.engineLabel })
          : t('common.translation', { engineLabel: entry.engineLabel })
    : ''

  if (entry) {
    if (mode === 'original' && !revealTranslationInline) {
      const renderPrimaryText = () => (
        <div className={cn('space-y-1.5', className)}>
          <div
            data-bilingual-role="original"
            className={cn(primaryClass, variant === 'quote' && 'font-quote italic')}
          >
            {renderOriginal ? renderOriginal(formattedOriginal) : formattedOriginal}
          </div>
          <div data-bilingual-role="controls" className="gn-meta flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setRevealTranslationInline(true)
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-tint)] px-1.5 py-0.5 font-medium text-[var(--ink-muted)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
            >
              <Languages size={11} />
              <span>{t('common.showTranslation')}</span>
            </button>
          </div>
        </div>
      )

      return (
        renderPrimaryText()
      )
    }

    const showOriginalBelow = mode === 'bilingual' || revealOriginalInline
    const formattedTranslated = quoteWrap ? `“${decodeDisplayEntities(entry.translatedText)}”` : decodeDisplayEntities(entry.translatedText)

    const renderTranslationDetails = () => (
      <div data-bilingual-role="controls" className="gn-meta flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
        <span className="rounded-[var(--r-xs)] bg-[var(--surface-subtle)] px-1.5 py-0.5">
          {provenanceLabel}
        </span>

        {mode === 'translated' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setRevealOriginalInline((v) => !v)
            }}
            className="cursor-pointer rounded-[var(--r-xs)] px-1.5 py-0.5 text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
          >
            {revealOriginalInline ? t('common.closeTheOriginalText') : t('common.viewOriginalText')}
          </button>
        )}

        {mode === 'original' && revealTranslationInline && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setRevealTranslationInline(false)
            }}
            className="cursor-pointer rounded-[var(--r-xs)] px-1.5 py-0.5 text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
          >{t('common.onlyReadTheOriginalText')}</button>
        )}

        <button
          type="button"
          disabled={pending}
          onClick={(e) => {
            e.stopPropagation()
            void runSingleTranslate(true)
          }}
          className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] px-1.5 py-0.5 text-[var(--ink-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
          <span>{pending ? t('common.retranslating') : entry.origin === 'sample' ? t('common.realTimeRetranslation') : t('common.retranslation')}</span>
        </button>

        {(entry.engineTier === 'free' || entry.origin === 'sample') && (
          <button
            type="button"
            disabled={pending}
            title={t('common.aiRefinedTranslationUsingConfigured')}
            onClick={(e) => {
              e.stopPropagation()
              void runSingleTranslate(true, 'byok-llm')
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles size={10} />
            <span>{t('engine.byok-llm')}</span>
          </button>
        )}
      </div>
    )

    const renderCompactTranslation = () => (
      <div className={cn(compact ? 'space-y-1' : 'space-y-1.5', className)}>
        <div data-bilingual-role="translated" className={primaryClass}>
          {renderTranslated ? renderTranslated(formattedTranslated) : formattedTranslated}
        </div>

        {showOriginalBelow && (
          <div
            data-bilingual-role="original"
            className={cn(
              'border-l-2 border-[var(--rule-strong)] pl-2.5',
              originalMutedClass,
            )}
          >
            {renderOriginal ? renderOriginal(formattedOriginal) : formattedOriginal}
          </div>
        )}

        {renderTranslationDetails()}

        {error && (
          <div className="gn-meta flex flex-wrap items-center gap-2 text-[var(--vermilion)]">
            <span>{error.message}</span>
            {error.code === 'missing_credential' && onOpenSettings && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenSettings()
                }}
                className="cursor-pointer font-semibold text-[var(--accent)] underline underline-offset-2"
              >{t('common.goToConfiguration')}</button>
            )}
          </div>
        )}
      </div>
    )

    return (
      renderCompactTranslation()
    )
  }

  const renderBilingualPair = () => (
    <div className={cn('space-y-1.5', className)}>
      <div
        className={cn(
          primaryClass,
          variant === 'quote' && quoteWrap && 'font-quote italic',
        )}
      >
        {formattedOriginal}
      </div>

      <div className="gn-meta flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
        <button
          type="button"
          disabled={pending}
          onClick={(e) => {
            e.stopPropagation()
            void runSingleTranslate(false)
          }}
          className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-0.5 font-medium text-[var(--accent)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? <Loader2 size={11} className="animate-spin" /> : <Languages size={11} />}
          <span>{pending ? t('common.translating') : t('common.translate')}</span>
        </button>

        {error && (
          <>
            <span className="text-[var(--vermilion)]">{error.message}</span>
            {error.code === 'missing_credential' && onOpenSettings && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenSettings()
                }}
                className="cursor-pointer font-semibold text-[var(--accent)] underline underline-offset-2"
              >{t('common.goToModelConfiguration')}</button>
            )}
          </>
        )}
      </div>
    </div>
  )

  return (
    renderBilingualPair()
  )
}

export function ListTitleText({ text, settings }: { text: string; settings?: SettingsV1 }) {
  const { entry, mode } = useTranslationKeySnapshot(text, settings, false, false)
  const original = decodeDisplayEntities(text)
  const translation = mode !== 'original' && entry && settings && needsTranslation(original, settings.translation.targetLang)
    ? decodeDisplayEntities(entry.translatedText)
    : null
  return (
    <span data-list-title="" title={translation ? original : undefined} className="gn-ui line-clamp-2 leading-[1.45]">
      {translation || original}
    </span>
  )
}
