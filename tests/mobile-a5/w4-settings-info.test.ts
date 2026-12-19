import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseHTML } from 'linkedom'
import { describe, expect, it } from 'vitest'
import { zhCN, type Messages } from '@/i18n/locales/zh-CN'
import { enUS } from '@/i18n/locales/en-US'
import { jaJP } from '@/i18n/locales/ja-JP'
import { koKR } from '@/i18n/locales/ko-KR'
import { MobilePrivacyView } from '@/mobile/views/MobilePrivacyView'
import type { MobileTranslateFn } from '@/mobile/views/time-format'

const localeDictionaries = { 'zh-CN': zhCN, 'en-US': enUS, 'ja-JP': jaJP, 'ko-KR': koKR } satisfies Record<string, Messages>
const expectedPermissions = Array.from(
  readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8')
    .matchAll(/<uses-permission\s+android:name="android\.permission\.([A-Z_]+)"([^>]*?)\/>/g),
).filter(entry => !entry[2]?.includes('tools:node="remove"')).map(entry => entry[1])

describe('W4 privacy renders the current declared permissions rather than the stale six-item copy', () => {
  it('has the exact settings message keys in all four shipped locales', () => {
    for (const messages of Object.values(localeDictionaries)) {
      const prefixes = (all: Messages) => Object.keys(all).filter(k => k.startsWith('mobile.a5.')).sort()
      expect(prefixes(messages)).toEqual(prefixes(zhCN))
      for (const key of prefixes(zhCN)) expect(messages[key as keyof Messages]).toBeTruthy()
    }
  })
  it.each(Object.entries(localeDictionaries))('renders seven permissions, their descriptions and network boundaries in %s', (_locale, messages) => {
    const t: MobileTranslateFn = (key, vars) => messages[key].replace(/\{(\w+)\}/g, (mark, name) => String(vars?.[name] ?? mark))
    const { document } = parseHTML(renderToStaticMarkup(createElement(MobilePrivacyView, { t })))
    const rows = [...document.querySelectorAll('[data-permission]')]
    expect(expectedPermissions).toHaveLength(7)
    expect(rows.map(row => row.getAttribute('data-permission'))).toEqual(expectedPermissions)
    for (const row of rows) {
      expect(row.querySelector('h3')?.textContent?.trim()).toBeTruthy()
      expect(row.querySelector('p')?.textContent?.trim()).toBeTruthy()
    }
    const lan = rows.at(-1)
    expect(lan?.getAttribute('data-permission')).toBe('ACCESS_LOCAL_NETWORK')
    expect(lan?.querySelector('p')?.textContent).toBe(messages['mobile.a5.info.permission.lan.detail'])
    for (const boundary of ['public', 'byok', 'webdav', 'support']) {
      expect(document.querySelector('[data-testid="mobile-privacy-network-' + boundary + '"] dd')?.textContent?.trim()).toBeTruthy()
    }
  })
})
