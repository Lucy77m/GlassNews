import type { InterestRule } from '@/contracts/r35'
import { tr } from '@/i18n/runtime'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { getSettingsSnapshot, updateSettings } from '@/settings/store'
import { interestKey, MAX_INTERESTS } from './interests'
import { showToast } from './toast-store'
import { UNDO_MS } from './undo-window'

export type InterestDraft = Omit<InterestRule, 'createdAt'>

const interestsOf = (settings: DesktopSettingsV1) => settings.reading.interests ?? []
const withInterests = (settings: DesktopSettingsV1, interests: InterestRule[]): DesktopSettingsV1 =>
  ({ ...settings, reading: { ...settings.reading, interests } })
const findInterest = (settings: DesktopSettingsV1, rule: Pick<InterestRule, 'kind' | 'value'>) =>
  interestsOf(settings).find((item) => interestKey(item) === interestKey(rule))

export function interestState(settings: DesktopSettingsV1, draft: InterestDraft): 'ready' | 'present' | 'full' {
  const current = findInterest(settings, draft)
  if (current) return current.stance === draft.stance ? 'present' : 'ready'
  return interestsOf(settings).length >= MAX_INTERESTS ? 'full' : 'ready'
}

/** 同一对象改选另一边时覆盖旧的选择。 */
export function putInterest(settings: DesktopSettingsV1, rule: InterestRule): DesktopSettingsV1 {
  return withInterests(settings, [...interestsOf(settings).filter((item) => interestKey(item) !== interestKey(rule)), rule])
}

export function dropInterest(settings: DesktopSettingsV1, rule: Pick<InterestRule, 'kind' | 'value'>): DesktopSettingsV1 {
  return withInterests(settings, interestsOf(settings).filter((item) => interestKey(item) !== interestKey(rule)))
}

export const clearInterests = (settings: DesktopSettingsV1) => withInterests(settings, [])

export const setInterestsPaused = (settings: DesktopSettingsV1, interestsPaused: boolean): DesktopSettingsV1 =>
  ({ ...settings, reading: { ...settings.reading, interestsPaused } })

/** 保存一次点选；撤销只还原这一个对象，不影响之后的其他改动。 */
export function chooseInterest(draft: InterestDraft): void {
  const { settings } = getSettingsSnapshot()
  if (interestState(settings, draft) !== 'ready') return
  const previous = findInterest(settings, draft)
  const rule: InterestRule = { ...draft, createdAt: new Date().toISOString() }
  updateSettings((current) => putInterest(current, rule))
  const name = rule.label ?? rule.value
  showToast({
    presentation: 'paper', tone: 'success', durationMs: UNDO_MS, actionLabel: tr('r30.curation.undo'),
    message: tr(rule.stance === 'more' ? 'r35.interest.addedMore' : 'r35.interest.addedLess', { name })
      + (settings.reading.interestsPaused ? tr('r35.interest.pausedNote') : ''),
    onAction: () => updateSettings((current) => {
      if (findInterest(current, rule)?.createdAt !== rule.createdAt) return current
      return previous ? putInterest(current, previous) : dropInterest(current, rule)
    }),
  })
}
