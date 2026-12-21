import type { UiLocale } from '.'
import { jaDesktopNavigation } from './locales/ja-JP/desktop-navigation'
import type { CategoryFilter, ViewId } from '@/lib/workspace-filters'
import type { SettingsSectionId } from '@/settings/schema'

type CompactLabels = {
  views: Readonly<Record<ViewId, string>>
  categories: Readonly<Record<CategoryFilter, string>>
  settings: Readonly<Record<SettingsSectionId, string>>
  quickJump: string
}

export function desktopCompactLabels(locale: UiLocale, platform: string | undefined) {
  return locale === 'ja-JP' && platform === 'win32' ? (jaDesktopNavigation satisfies CompactLabels) : undefined
}
