import { Languages, Loader2, RefreshCw, Sparkles } from 'lucide-react'
import { useEffect, useRef } from 'react'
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

const DISPLAY_MODE_OPTIONS: Array<{ value: TranslationDisplayMode; label: string }> = [
  { value: 'bilingual', label: '双语' },
  { value: 'translated', label: '译文' },
  { value: 'original', label: '原文' },
]

type TranslationToolbarProps = {
  cluster: TopicCluster
  settings: SettingsV1
  onOpenSettings?: () => void
  onToast?: (message: string) => void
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
      ? '免费直译'
      : settings.translation.engine === 'deepl'
        ? 'DeepL'
        : 'AI 精译'

  const translateButtonLabel =
    settings.translation.engine === 'free-direct'
      ? `免费译外文 (${untranslatedCount})`
      : settings.translation.engine === 'deepl'
        ? `DeepL 译外文 (${untranslatedCount})`
        : `AI 精译外文 (${untranslatedCount})`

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
      onToast?.(res.errorMessage)
      return
    }
    if (res.translatedCount > 0) {
      onToast?.(
        engineOverride === 'byok-llm'
          ? `已用 AI 精译更新 ${res.translatedCount} 条外文内容`
          : `已翻译 ${res.translatedCount} 条外文内容`,
      )
    } else if (force) {
      onToast?.('未检测到需要更新的外文条目')
    }
  }

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-2',
        className,
      )}
    >
      <div
        role="group"
        aria-label="外文阅读显示模式"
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

      <span className="gn-meta rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-tint)] px-1.5 py-0.5 font-medium text-[var(--ink-subtle)] whitespace-nowrap">
        {engineBadgeText}
      </span>

      {isTranslating ? (
        <span className="gn-meta inline-flex items-center gap-1.5 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 font-medium text-[var(--accent)] tabular-nums whitespace-nowrap">
          <Loader2 size={12} className="animate-spin" />
          <span>翻译中 ({pendingCount})…</span>
          <button type="button" onClick={() => controllerRef.current?.abort()} className="cursor-pointer underline">取消</button>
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
          <Languages size={12} />
          <span>{translateButtonLabel}</span>
        </button>
      ) : (
        <div className="inline-flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            title={uncachedLiveCount > 0 ? '当前为示例译文，点击用当前引擎实时重译' : '使用当前翻译引擎重译本议题'}
            onClick={() => void handleBatchTranslate(true)}
            className={cn(
              'gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] font-medium text-[var(--ink-muted)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)] whitespace-nowrap',
              compact ? 'px-2 py-1' : 'px-2.5 py-1',
            )}
          >
            <RefreshCw size={11} />
            <span>{uncachedLiveCount > 0 ? '实时重译' : '重译'}</span>
          </button>

          {freeOrSampleCount > 0 && (
            <button
              type="button"
              title="使用已配置的大模型进行语境精译替换"
              onClick={() => void handleBatchTranslate(true, 'byok-llm')}
              className={cn(
                'gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft-hover)] whitespace-nowrap',
                compact ? 'px-2 py-1' : 'px-2.5 py-1',
              )}
            >
              <Sparkles size={11} />
              <span>改用 AI 精译</span>
            </button>
          )}
        </div>
      )}
      {translationState.saveStatus === 'error' && <span role="alert" className="gn-meta text-[var(--amber)]">译文已生成，缓存保存失败 <button type="button" className="cursor-pointer underline" onClick={retryTranslationSave}>重试保存</button></span>}
    </div>
  )
}
