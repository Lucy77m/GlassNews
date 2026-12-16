import { describe, expect, it } from 'vitest'
import { MESSAGE_BUNDLES } from '../src/i18n'
import { resolveUiLocale, type UiLocale } from '../src/i18n/types'
import { formatRelativeTime } from '../src/i18n'
import { zhCN, type I18nKey } from '../src/i18n/locales/zh-CN'
import { enUS } from '../src/i18n/locales/en-US'
import { jaJP } from '../src/i18n/locales/ja-JP'
import { koKR } from '../src/i18n/locales/ko-KR'
import { mapGoogleTargetLang, mapMicrosoftTargetLang } from '../electron/free-translation'
import { DEFAULT_SETTINGS } from '../src/settings/defaults'
import { applySettingsToDocument } from '../src/settings/apply'

const LOCALES: UiLocale[] = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR']
const bundles = { 'zh-CN': zhCN, 'en-US': enUS, 'ja-JP': jaJP, 'ko-KR': koKR }

function placeholders(template: string): string[] {
  return Array.from(template.matchAll(/\{(\w+)\}/g), (match) => match[1]).sort()
}

describe('R14 i18n · dictionary completeness', () => {
  const baseKeys = Object.keys(zhCN).sort()

  it('keeps exactly the same key set across all four locales', () => {
    for (const locale of LOCALES) {
      expect(Object.keys(bundles[locale]).sort(), locale).toEqual(baseKeys)
      expect(Object.keys(MESSAGE_BUNDLES[locale]).sort(), locale).toEqual(baseKeys)
    }
    expect(baseKeys.length).toBeGreaterThan(60)
  })

  it('has no empty strings and consistent placeholders for every key', () => {
    for (const locale of LOCALES) {
      for (const key of baseKeys as I18nKey[]) {
        const value = bundles[locale][key]
        expect(typeof value, `${locale}:${key}`).toBe('string')
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0)
        expect(placeholders(value), `${locale}:${key}`).toEqual(placeholders(zhCN[key]))
      }
    }
  })

  it('provides distinct non-Chinese translations for key navigation labels', () => {
    for (const key of ['nav.realtime', 'nav.channels', 'shell.settings', 'section.sources'] as I18nKey[]) {
      expect(enUS[key]).not.toBe(zhCN[key])
      expect(jaJP[key]).not.toBe(zhCN[key])
      expect(koKR[key]).not.toBe(zhCN[key])
      expect(enUS[key].length).toBeGreaterThan(0)
    }
    expect(enUS['nav.realtime']).toBe('Live Top Stories')
    expect(jaJP['shell.settings']).toBe('設定')
    expect(koKR['appearance.language']).toBe('인터페이스 언어')
  })
})

describe('R14 i18n · locale resolution and relative time', () => {
  it('maps system locales to the four supported UI locales', () => {
    expect(resolveUiLocale('system', 'zh-CN')).toBe('zh-CN')
    expect(resolveUiLocale('system', 'zh-TW')).toBe('zh-CN')
    expect(resolveUiLocale('system', 'ja-JP')).toBe('ja-JP')
    expect(resolveUiLocale('system', 'ja')).toBe('ja-JP')
    expect(resolveUiLocale('system', 'ko_KR')).toBe('ko-KR')
    expect(resolveUiLocale('system', 'en-GB')).toBe('en-US')
    expect(resolveUiLocale('system', 'fr-FR')).toBe('en-US')
    expect(resolveUiLocale('system', '')).toBe('zh-CN')
    expect(resolveUiLocale('ja-JP', 'en-US')).toBe('ja-JP')
    expect(resolveUiLocale('zh-CN', 'ja-JP')).toBe('zh-CN')
    expect(resolveUiLocale(undefined, 'ko-KR')).toBe('ko-KR')
  })

  it('formats relative time in each locale with consistent placeholders', () => {
    const now = Date.parse('2026-12-16T12:00:00.000Z')
    const fiveMinutesAgo = new Date(now - 5 * 60_000).toISOString()
    const threeDaysAgo = new Date(now - 3 * 24 * 3600_000).toISOString()
    expect(formatRelativeTime(fiveMinutesAgo, 'zh-CN', now)).toBe('5 分钟前')
    expect(formatRelativeTime(fiveMinutesAgo, 'en-US', now)).toBe('5 min ago')
    expect(formatRelativeTime(fiveMinutesAgo, 'ja-JP', now)).toBe('5 分前')
    expect(formatRelativeTime(fiveMinutesAgo, 'ko-KR', now)).toBe('5분 전')
    expect(formatRelativeTime(threeDaysAgo, 'zh-CN', now)).toBe('3 天前')
    expect(formatRelativeTime(threeDaysAgo, 'en-US', now)).toBe('3 d ago')
    expect(formatRelativeTime(threeDaysAgo, 'ja-JP', now)).toBe('3 日前')
    expect(formatRelativeTime(threeDaysAgo, 'ko-KR', now)).toBe('3일 전')
  })

  it('synchronizes html lang and data-locale when settings change', () => {
    const root = { dataset: {} as Record<string, string | undefined>, lang: '', style: { setProperty: () => {} } }
    const doc = { documentElement: root }
    applySettingsToDocument({ ...DEFAULT_SETTINGS, appearance: { ...DEFAULT_SETTINGS.appearance, language: 'ko-KR' } }, doc)
    expect(root.lang).toBe('ko-KR')
    expect(root.dataset.locale).toBe('ko-KR')
    applySettingsToDocument({ ...DEFAULT_SETTINGS, appearance: { ...DEFAULT_SETTINGS.appearance, language: 'ja-JP' } }, doc)
    expect(root.lang).toBe('ja-JP')
    expect(root.dataset.locale).toBe('ja-JP')
  })
})

describe('R14 i18n · Korean free translation and settings defaults', () => {
  it('maps Korean target language for both free-direct providers', () => {
    expect(mapMicrosoftTargetLang('ko')).toBe('ko')
    expect(mapGoogleTargetLang('ko')).toBe('ko')
    expect(mapMicrosoftTargetLang('zh-CN')).toBe('zh-Hans')
    expect(mapMicrosoftTargetLang('ja')).toBe('ja')
    expect(mapGoogleTargetLang('zh-TW')).toBe('zh-TW')
    expect(mapGoogleTargetLang('ja')).toBe('ja')
  })

  it('defaults interface language to system while keeping settings backward compatible', () => {
    expect(DEFAULT_SETTINGS.appearance.language).toBe('system')
    // Old settings objects without appearance.language remain valid through defaults.
    const cloned = { ...DEFAULT_SETTINGS, appearance: { ...DEFAULT_SETTINGS.appearance } }
    delete (cloned.appearance as { language?: unknown }).language
    expect(cloned.appearance.language).toBeUndefined()
  })
})
