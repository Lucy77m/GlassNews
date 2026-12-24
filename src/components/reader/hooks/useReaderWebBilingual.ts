import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import type { ReaderWebBilingualEngine, ReaderWebBilingualState, ReaderWebState } from '@/contracts/backend'
import { isReaderBilingualEngine } from '@/lib/reader-bilingual'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

export type ReaderWebApiLike = {
  bilingualToggle?: () => Promise<ReaderWebState>
  switchBilingualEngine?: (engine: ReaderWebBilingualEngine) => Promise<ReaderWebState>
  restoreBilingual?: () => Promise<ReaderWebState>
  toggleMute?: () => Promise<boolean>
}

export interface UseReaderWebBilingualOptions {
  readerWebApi?: ReaderWebApiLike | null
  webState?: ReaderWebState | null
  inWebMode: boolean
  onToast?: ToastFn
}

export interface ReaderBilingualProgress {
  total: number
  translated: number
  pending: number
  percent: number
}

const IDLE_BILINGUAL: ReaderWebBilingualState = {
  active: false,
  status: 'idle',
  engine: 'free-direct',
  targetLang: 'zh-CN',
  translated: 0,
  pending: 0,
  total: 0,
}

const ENGINE_LABELS: Record<ReaderWebBilingualEngine, string> = {
  get 'free-direct'() { return tr('engine.free-direct') },
  get 'byok-llm'() { return tr('engine.byok-llm') },
  deepl: 'DeepL',
}

/**
 * 原貌网页（WebContentsView）双语对照与静音工具栏状态钩子。
 * 所有翻译与静音执行均落在主进程，本 hook 只负责驱动按钮、进度徽标与引擎切换。
 */
export function useReaderWebBilingual({
  readerWebApi,
  webState,
  inWebMode,
  onToast,
}: UseReaderWebBilingualOptions) {
  const { t } = useI18n()
  const [pending, setPending] = useState(false)
  const bilingual = webState?.bilingual ?? IDLE_BILINGUAL
  const audible = Boolean(webState?.audible)
  const muted = Boolean(webState?.muted)
  const active = Boolean(bilingual.active)
  const running = bilingual.active && bilingual.status === 'running'
  const error = bilingual.error

  const [prevInWebMode, setPrevInWebMode] = useState(inWebMode)
  if (prevInWebMode !== inWebMode) {
    setPrevInWebMode(inWebMode)
    if (!inWebMode) setPending(false)
  }

  const toggleBilingual = useCallback(async () => {
    if (!readerWebApi?.bilingualToggle || pending) return
    setPending(true)
    try {
      const next = await readerWebApi.bilingualToggle()
      if (next?.error) onToast?.(next.error, 'error')
      else if (next?.bilingual?.active) onToast?.(t('common.bilingualComparisonOfOriginalWebpage'), 'success')
      else onToast?.(t('common.theOriginalTextHasBeen'), 'success')
    } catch {
      onToast?.(t('common.bilingualComparisonFailedToStart'), 'error')
    } finally {
      setPending(false)
    }
  }, [onToast, pending, readerWebApi, t])

  const restore = useCallback(async () => {
    if (!readerWebApi?.restoreBilingual || pending) return
    setPending(true)
    try {
      await readerWebApi.restoreBilingual()
      onToast?.(t('common.theOriginalTextHasBeen'), 'success')
    } catch {
      onToast?.(t('common.failedToRestoreOriginalText'), 'error')
    } finally {
      setPending(false)
    }
  }, [onToast, pending, readerWebApi, t])

  const switchEngine = useCallback(async (engine: ReaderWebBilingualEngine) => {
    if (!readerWebApi?.switchBilingualEngine || pending) return
    if (!isReaderBilingualEngine(engine)) return
    setPending(true)
    try {
      const next = await readerWebApi.switchBilingualEngine(engine)
      if (next?.bilingual?.error) onToast?.(next.bilingual.error, 'error')
      else onToast?.(t('common.bilingualEngineSwitched', { engine: ENGINE_LABELS[engine] }), 'success')
    } catch {
      onToast?.(t('common.failedToSwitchTranslationEngine'), 'error')
    } finally {
      setPending(false)
    }
  }, [onToast, pending, readerWebApi, t])

  const toggleMute = useCallback(async () => {
    if (!readerWebApi?.toggleMute) return
    try {
      await readerWebApi.toggleMute()
    } catch {
      onToast?.(t('common.failedToSwitchWebPage'), 'error')
    }
  }, [onToast, readerWebApi, t])

  const progress: ReaderBilingualProgress = useMemo(() => {
    const total = Math.max(0, bilingual.total)
    const translated = Math.max(0, bilingual.translated)
    return {
      total,
      translated,
      pending: Math.max(0, bilingual.pending),
      percent: total > 0 ? Math.min(100, Math.round((translated / total) * 100)) : 0,
    }
  }, [bilingual.pending, bilingual.total, bilingual.translated])

  return {
    visible: inWebMode && Boolean(readerWebApi),
    bilingual,
    progress,
    active,
    running,
    pending,
    error,
    audible,
    muted,
    showMute: audible || muted,
    engine: bilingual.engine,
    engineLabel: ENGINE_LABELS[bilingual.engine],
    engineLabels: ENGINE_LABELS,
    hasBilingualApi: Boolean(readerWebApi?.bilingualToggle),
    hasMuteApi: Boolean(readerWebApi?.toggleMute),
    toggleBilingual,
    restore,
    switchEngine,
    toggleMute,
  }
}
