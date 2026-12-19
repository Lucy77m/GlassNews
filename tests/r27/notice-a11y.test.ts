import { expect, it } from 'vitest'
import { translateMain } from '../../electron/i18n-main'
import { auditNativeNotice } from '../../e2e/helpers/a11y-checker'

it('rejects empty and untranslated native notifications', () => {
  expect(auditNativeNotice(' ', 'notify.downloadBlockedBody')).toHaveLength(2)
})

for (const locale of ['zh-CN', 'en-US', 'ja-JP', 'ko-KR'] as const) {
  it('checks W1 download and W2 settings notices in ' + locale, () => {
    for (const [title, body] of [
      ['notify.downloadBlockedTitle', 'notify.downloadBlockedBody'],
      ['notify.settingsCorruptTitle', 'notify.settingsCorruptBody'],
      [null, 'notify.settingsRecoveryFailed'],
    ] as const) {
      expect(auditNativeNotice(title ? translateMain(locale, title) : 'GlassNews', translateMain(locale, body))).toEqual([])
    }
  })
}
