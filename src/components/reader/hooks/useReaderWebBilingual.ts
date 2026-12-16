import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReaderWebBilingualEngine, ReaderWebBilingualState, ReaderWebState } from '@/contracts/backend'
import { isReaderBilingualEngine } from '@/lib/reader-bilingual'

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
  onToast?: (message: string) => void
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
  'free-direct': '免费直译',
  'byok-llm': 'AI 精译',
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
  const [pending, setPending] = useState(false)
  const bilingual = webState?.bilingual ?? IDLE_BILINGUAL
  const audible = Boolean(webState?.audible)
  const muted = Boolean(webState?.muted)
  const active = Boolean(bilingual.active)
  const running = bilingual.active && bilingual.status === 'running'
  const error = bilingual.error

  useEffect(() => {
    if (!inWebMode) setPending(false)
  }, [inWebMode])

  const toggleBilingual = useCallback(async () => {
    if (!readerWebApi?.bilingualToggle || pending) return
    setPending(true)
    try {
      const next = await readerWebApi.bilingualToggle()
      if (next?.error) onToast?.(next.error)
      else if (next?.bilingual?.active) onToast?.('已开启原貌网页双语对照')
      else onToast?.('已还原原文')
    } catch {
      onToast?.('双语对照启动失败，请稍后重试')
    } finally {
      setPending(false)
    }
  }, [onToast, pending, readerWebApi])

  const restore = useCallback(async () => {
    if (!readerWebApi?.restoreBilingual || pending) return
    setPending(true)
    try {
      await readerWebApi.restoreBilingual()
      onToast?.('已还原原文')
    } catch {
      onToast?.('还原原文失败，请重试')
    } finally {
      setPending(false)
    }
  }, [onToast, pending, readerWebApi])

  const switchEngine = useCallback(async (engine: ReaderWebBilingualEngine) => {
    if (!readerWebApi?.switchBilingualEngine || pending) return
    if (!isReaderBilingualEngine(engine)) return
    setPending(true)
    try {
      const next = await readerWebApi.switchBilingualEngine(engine)
      if (next?.bilingual?.error) onToast?.(next.bilingual.error)
      else onToast?.(`已切换双语引擎：${ENGINE_LABELS[engine]}`)
    } catch {
      onToast?.('切换翻译引擎失败，请稍后重试')
    } finally {
      setPending(false)
    }
  }, [onToast, pending, readerWebApi])

  const toggleMute = useCallback(async () => {
    if (!readerWebApi?.toggleMute) return
    try {
      await readerWebApi.toggleMute()
    } catch {
      onToast?.('切换网页静音失败')
    }
  }, [onToast, readerWebApi])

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
