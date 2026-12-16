export const UI_LOCALES = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR'] as const

export type UiLocale = (typeof UI_LOCALES)[number]

export type LanguagePreference = 'system' | UiLocale

export const LOCALE_LABELS: Record<LanguagePreference, string> = {
  system: '跟随系统',
  'zh-CN': '简体中文',
  'en-US': 'English',
  'ja-JP': '日本語',
  'ko-KR': '한국어',
}

export const LOCALE_HTML_LANG: Record<UiLocale, string> = {
  'zh-CN': 'zh-CN',
  'en-US': 'en-US',
  'ja-JP': 'ja-JP',
  'ko-KR': 'ko-KR',
}

export function isUiLocale(value: unknown): value is UiLocale {
  return value === 'zh-CN' || value === 'en-US' || value === 'ja-JP' || value === 'ko-KR'
}

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return value === 'system' || isUiLocale(value)
}

/**
 * 解析界面语言偏好：
 * - 非 system 直接使用所选语言；
 * - system 按系统语言映射：zh* → zh-CN、ja* → ja-JP、ko* → ko-KR，其余默认 en-US。
 */
export function resolveUiLocale(preference: LanguagePreference | undefined, systemLocale: string | undefined): UiLocale {
  if (isUiLocale(preference)) return preference
  const normalized = String(systemLocale ?? '').trim().toLowerCase().replace(/_/g, '-')
  if (!normalized) return 'zh-CN'
  if (normalized === 'zh' || normalized.startsWith('zh-')) return 'zh-CN'
  if (normalized === 'ja' || normalized.startsWith('ja-')) return 'ja-JP'
  if (normalized === 'ko' || normalized.startsWith('ko-')) return 'ko-KR'
  return 'en-US'
}
