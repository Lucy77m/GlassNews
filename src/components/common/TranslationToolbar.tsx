import { Languages, Loader2, RefreshCw, Sparkles } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import type { TopicCluster } from '@/contracts/glassnews'
import type { TranslationDisplayMode, TranslationEngineKind } from '@/contracts/translation'
import {
  collectClusterTranslatableUnits,
  countUntranslatedUnits,
  getEffectiveDisplayMode,
  isTranslationKeyPending,
  computeKeyForSettings,
  resolveTranslationEntry,
  setSessionDisplayMode,
  translateClusterForeignItems,
  useTranslationState,
  retryTranslationSave,
} from '@/lib/translation-store'
import { cn } from '@/lib/utils'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

const DISPLAY_MODE_OPTIONS: Array<{ value: TranslationDisplayMode; label: string }> = [
  { value: 'bilingual', get label() { return tr('reader.bilingualShort') } },
  { value: 'translated', get label() { return tr('common.translation2') } },
  { value: 'original', get label() { return tr('common.original') } },
]

type TranslationToolbarProps = {
  cluster: TopicCluster
  settings: SettingsV1
  onOpenSettings?: () => void
  onToast?: ToastFn
  compact?: boolean
  className?: string
}

export function TranslationToolbar({
  cluster,
  settings,
  onOpenSettings,
  onToast,
  compact = false,
  className,
}: TranslationToolbarProps) {
  const { t } = useI18n()

  const translationState = useTranslationState()
  const controllerRef = useRef<AbortController | null>(null)
  useEffect(() => () => { controllerRef.current?.abort() }, [cluster.id, settings.translation, settings.byok])

  const units = collectClusterTranslatableUnits(cluster, settings.translation.targetLang)
  if (units.length === 0) return null

  const displayMode = getEffectiveDisplayMode(settings)
  const untranslatedCount = countUntranslatedUnits(units, settings, {
    treatSampleAsTranslated: true,
  })
  const uncachedLiveCount = countUntranslatedUnits(units, settings, {
    treatSampleAsTranslated: false,
  })

  const pendingCount = units.filter((u) =>
    isTranslationKeyPending(computeKeyForSettings(u.text, settings)),
  ).length
  const isTranslating = pendingCount > 0

  const freeOrSampleCount = units.filter((u) => {
    const hit = resolveTranslationEntry(u.text, settings, { allowSample: true })
    return Boolean(hit && (hit.engineTier === 'free' || hit.origin === 'sample'))
  }).length

  const engineBadgeText =
    settings.translation.engine === 'free-direct'
      ? t('engine.free-direct')
      : settings.translation.engine === 'deepl'
        ? 'DeepL'
        : t('engine.byok-llm')

  const translateButtonLabel =
    settings.translation.engine === 'free-direct'
      ? t('common.freeForeignLanguageTranslation', { untranslatedCount })
      : settings.translation.engine === 'deepl'
        ? t('common.deeplTranslatedForeignLanguage', { untranslatedCount })
        : t('common.aiRefinedForeignLanguageTranslation', { untranslatedCount })

  const handleBatchTranslate = async (force: boolean, engineOverride?: TranslationEngineKind) => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    const res = await translateClusterForeignItems(cluster, settings, {
      force,
      signal: controller.signal,
      engineOverride,
    })
    if (controller.signal.aborted) return
    controllerRef.current = null
    if (res.errorMessage) {
      if (res.errorCode === 'missing_credential' && onOpenSettings) {
        onOpenSettings()
      }
      onToast?.(res.errorMessage, 'error')
      return
    }
    if (res.translatedCount > 0) {
      onToast?.(
        engineOverride === 'byok-llm'
          ? t('common.foreignLanguageContentHasBeen', { translatedCount: res.translatedCount })
          : t('common.piecesOfForeignContentTranslated', { translatedCount: res.translatedCount }), 'success',
      )
    } else if (force) {
      onToast?.(t('common.noForeignLanguageEntriesThat'), 'info')
    }
  }

  const renderLanguageControls = () => (
    <div
      role="group"
      aria-label={t('common.foreignLanguageReadingDisplayMode')}
      className="inline-flex items-center rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--segment-track)] p-0.5"
    >
      {DISPLAY_MODE_OPTIONS.map((opt) => {
        const active = displayMode === opt.value
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => setSessionDisplayMode(opt.value)}
            className={cn(
              'gn-meta cursor-pointer rounded-[5px] px-2 py-1 font-medium transition-colors whitespace-nowrap',
              active
                ? 'bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]',
            )}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )

  const renderTranslationActions = () => (
    isTranslating ? (
      <span className="gn-meta inline-flex items-center gap-1.5 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 font-medium text-[var(--accent)] tabular-nums whitespace-nowrap">
        <Loader2 size={14} className="animate-spin" />
        <span>{t('common.translating2')}{pendingCount})…</span>
        <button type="button" onClick={() => controllerRef.current?.abort()} className="cursor-pointer underline">{t('common.cancel')}</button>
      </span>
    ) : untranslatedCount > 0 ? (
      <button
        type="button"
        onClick={() => void handleBatchTranslate(false)}
        className={cn(
          'gn-meta inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft-hover)] tabular-nums whitespace-nowrap',
          compact ? 'px-2 py-1' : 'px-2.5 py-1',
        )}
      >
        <Languages size={14} />
        <span>{translateButtonLabel}</span>
      </button>
    ) : (
      <div className="inline-flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          title={uncachedLiveCount > 0 ? t('common.theCurrentOneIsA') : t('common.retranslationIssueUsingCurrentTranslation')}
          onClick={() => void handleBatchTranslate(true)}
          className={cn(
            'gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] font-medium text-[var(--ink-muted)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)] whitespace-nowrap',
            compact ? 'px-2 py-1' : 'px-2.5 py-1',
          )}
        >
          <RefreshCw size={14} />
          <span>{uncachedLiveCount > 0 ? t('common.realTimeRetranslation') : t('common.retranslation')}</span>
        </button>

        {freeOrSampleCount > 0 && (
          <button
            type="button"
            title={t('common.useConfiguredLargeModelsFor')}
            onClick={() => void handleBatchTranslate(true, 'byok-llm')}
            className={cn(
              'gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft-hover)] whitespace-nowrap',
              compact ? 'px-2 py-1' : 'px-2.5 py-1',
            )}
          >
            <Sparkles size={14} />
            <span>{t('common.switchToAiRefinedTranslation')}</span>
          </button>
        )}
      </div>
    )
  )

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-2',
        className,
      )}
    >
      {renderLanguageControls()}

      <span className="gn-meta rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-tint)] px-1.5 py-0.5 font-medium text-[var(--ink-subtle)] whitespace-nowrap">
        {engineBadgeText}
      </span>

      {renderTranslationActions()}
      {translationState.saveStatus === 'error' && <span role="alert" className="gn-meta text-[var(--amber)]">{t('common.translationHasBeenGeneratedCache')}{' '}<button type="button" className="cursor-pointer underline" onClick={retryTranslationSave}>{t('common.retrySaving')}</button></span>}
    </div>
  )
}
