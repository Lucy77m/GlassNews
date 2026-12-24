import { useEffect, useRef, useState } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import type { TranslationDisplayMode, TranslationEngineKind, TranslationUnitInput } from '@/contracts/translation'
import { translateUnits } from '@/lib/translation-store'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'

type RevealField = 'original' | 'translation'

export function useBilingualReveal(mode: TranslationDisplayMode) {
  const [visibility, setVisibility] = useState({ mode, original: false, translation: false })
  const reveal = (field: RevealField, update: boolean | ((prev: boolean) => boolean)) => {
    setVisibility((prev) => {
      const current = prev.mode === mode ? prev : { mode, original: false, translation: false }
      return { ...current, [field]: typeof update === 'function' ? update(current[field]) : update }
    })
  }
  return {
    revealOriginalInline: visibility.mode === mode && visibility.original,
    revealTranslationInline: visibility.mode === mode && visibility.translation,
    setRevealOriginalInline: (update: boolean | ((prev: boolean) => boolean)) => reveal('original', update),
    setRevealTranslationInline: (value: boolean) => reveal('translation', value),
  }
}

export function useBilingualTranslationRequest(
  { unitId, text, fieldKind, contextHeadline }: TranslationUnitInput,
  settings: SettingsV1,
  onToast?: ToastFn,
) {
  const controllerRef = useRef<AbortController | null>(null)
  useEffect(() => () => controllerRef.current?.abort(), [text, settings.translation, settings.byok])

  return async (force: boolean, engineOverride?: TranslationEngineKind) => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    const res = await translateUnits(
      [{ unitId, text, fieldKind, contextHeadline }],
      settings,
      { force, signal: controller.signal, engineOverride },
    )
    if (controller.signal.aborted) return
    controllerRef.current = null
    if (res.errorMessage && onToast) onToast(res.errorMessage, 'error')
  }
}
