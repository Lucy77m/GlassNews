import { useEffect } from 'react'
import type { VisibleRange } from '@/components/common/virtual-list-model'
import type { TranslationUnitInput } from '@/contracts/translation'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { decodeDisplayEntities } from './editorial-display'
import { needsTranslation } from './translation-lang'
import {
  computeKeyForSettings, isTranslationKeyPending, resolveTranslationEntry,
  translateUnits, useTranslationDisplayMode,
} from './translation-store'

export function useVisibleTitleTranslation<T>(
  items: readonly T[],
  range: VisibleRange,
  settings: DesktopSettingsV1 | undefined,
  getTitle: (item: T) => string,
  enabled = true,
) {
  const mode = useTranslationDisplayMode(settings)
  const { start, end } = range
  useEffect(() => {
    if (!enabled || settings?.desktop?.lowLoadMode || settings?.translation.engine !== 'free-direct' ||
      settings.translation.autoTranslateListTitles === false || mode === 'original' || end < start) return
    const controller = new AbortController()
    const timeout = window.setTimeout(() => {
      const units = new Map<string, TranslationUnitInput>()
      for (const item of items.slice(Math.max(0, start), end + 11)) {
        const title = getTitle(item)
        if (!needsTranslation(decodeDisplayEntities(title), settings.translation.targetLang)) continue
        const key = computeKeyForSettings(title, settings)
        if (isTranslationKeyPending(key) || resolveTranslationEntry(title, settings, { allowSample: false, cacheKey: key })) continue
        units.set(key, { unitId: key, text: title, fieldKind: 'title' })
      }
      if (units.size) void translateUnits([...units.values()], settings, { priority: 'low', signal: controller.signal })
    }, 180)
    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [enabled, end, getTitle, items, mode, settings, start])
}
