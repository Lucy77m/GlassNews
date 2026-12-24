import {
  isCurationCategoryKey, isCurationSourceKey, MAX_CATEGORY_EXCLUSIONS, sanitizeCurationSourceKeys,
} from '@/core/personal-curation-key-pure'
import { tr } from '@/i18n/runtime'
import type { I18nKey } from '@/i18n'
import type { DesktopSettingsV1 as Settings } from '@/settings/schema'
import { getSettingsSnapshot, subscribeSettings, updateSettings } from '@/settings/store'
import { showToast } from './toast-store'

export const EDITORIAL_UNDO_MS = 5000
const MAX_KEYWORDS = 100

export type EditorialRule =
  | { kind: 'exclude'; category: string; topicId: string }
  | { kind: 'demote' | 'mute'; sourceKey: string }
  | { kind: 'block' | 'boost'; keyword: string }

type RuleState = 'ready' | 'present' | 'blocked' | 'full' | 'invalid'
type Delta = { rule: EditorialRule; added: string; evicted?: string }

const normalizeKeyword = (value: string) => value.trim().slice(0, 60)
const foldedKeyword = (value: string) => normalizeKeyword(value).toLowerCase()

function isKeywordRule(rule: EditorialRule): rule is Extract<EditorialRule, { keyword: string }> {
  return rule.kind === 'block' || rule.kind === 'boost'
}

function valueOf(rule: EditorialRule): string {
  if (rule.kind === 'exclude') return rule.topicId.trim()
  if (isKeywordRule(rule)) return normalizeKeyword(rule.keyword)
  return rule.sourceKey
}

function readRules(settings: Settings, rule: EditorialRule): readonly string[] {
  switch (rule.kind) {
    case 'exclude': return settings.reading.categoryExclusions?.[rule.category] ?? []
    case 'demote': return settings.sources.demotedSources ?? []
    case 'mute': return settings.sources.mutedSources ?? []
    case 'block': return settings.sources.mutedKeywords
    case 'boost': return settings.sources.boostKeywords
  }
}

function sameRule(rule: EditorialRule, a: string, b: string) {
  return isKeywordRule(rule) ? foldedKeyword(a) === foldedKeyword(b) : a === b
}

function hasRule(values: readonly string[], rule: EditorialRule, value = valueOf(rule)) {
  return values.some((item) => sameRule(rule, item, value))
}

function writeRules(settings: Settings, rule: EditorialRule, values: string[]): Settings {
  switch (rule.kind) {
    case 'exclude': {
      const rules = { ...settings.reading.categoryExclusions }
      if (values.length) rules[rule.category] = values
      else delete rules[rule.category]
      return { ...settings, reading: { ...settings.reading, categoryExclusions: rules } }
    }
    case 'demote': return { ...settings, sources: { ...settings.sources, demotedSources: values } }
    case 'mute': return { ...settings, sources: { ...settings.sources, mutedSources: values } }
    case 'block': return { ...settings, sources: { ...settings.sources, mutedKeywords: values } }
    case 'boost': return { ...settings, sources: { ...settings.sources, boostKeywords: values } }
  }
}

export function getEditorialRuleState(settings: Settings, rule: EditorialRule): RuleState {
  const value = valueOf(rule)
  if (!value) return 'invalid'
  if (rule.kind === 'exclude' && !isCurationCategoryKey(rule.category)) return 'invalid'
  if (!isKeywordRule(rule) && rule.kind !== 'exclude' && !isCurationSourceKey(value)) return 'invalid'
  if (rule.kind === 'boost' && hasRule(settings.sources.mutedKeywords, rule)) return 'blocked'
  const current = readRules(settings, rule)
  if (hasRule(current, rule, value)) return 'present'
  if (isKeywordRule(rule) && current.length >= MAX_KEYWORDS) return 'full'
  return 'ready'
}

export function planEditorialRule(settings: Settings, rule: EditorialRule): { next: Settings; delta?: Delta } {
  if (getEditorialRuleState(settings, rule) !== 'ready') return { next: settings }
  const current = readRules(settings, rule)
  const added = valueOf(rule)
  if (rule.kind === 'demote' || rule.kind === 'mute') {
    const values = sanitizeCurationSourceKeys([...current, added])
    const retained = new Set(values)
    return { next: writeRules(settings, rule, values), delta: { rule, added, evicted: current.find((key) => !retained.has(key)) } }
  }
  const evict = rule.kind === 'exclude' && current.length >= MAX_CATEGORY_EXCLUSIONS
  const values = [...(evict ? current.slice(-MAX_CATEGORY_EXCLUSIONS + 1) : current), added]
  return { next: writeRules(settings, rule, values), delta: { rule, added, evicted: evict ? current[0] : undefined } }
}

export function reverseEditorialDelta(settings: Settings, delta: Delta, restoreEvicted = true): Settings {
  const { rule, added, evicted } = delta
  const current = readRules(settings, rule)
  if (!current.includes(added)) return settings
  const next = current.filter((item) => item !== added)
  if (restoreEvicted && evicted && !hasRule(next, rule, evicted)) next.unshift(evicted)
  return writeRules(settings, rule, next)
}

function trackUndo(delta: Delta, now: () => number) {
  let expiry = now() + EDITORIAL_UNDO_MS
  let held: number | undefined
  const saved = () => readRules(getSettingsSnapshot().settings, delta.rule)
  let active = true
  let restoreEvicted = true
  let timer: ReturnType<typeof setTimeout> | undefined
  const unsubscribe = subscribeSettings(() => {
    // A later restore/clear wins, including when the same rule is added again.
    if (!saved().includes(delta.added)) invalidate()
    if (delta.evicted && hasRule(saved(), delta.rule, delta.evicted)) restoreEvicted = false
  })
  function invalidate() {
    active = false
    unsubscribe()
    if (timer !== undefined) clearTimeout(timer)
  }
  timer = setTimeout(invalidate, EDITORIAL_UNDO_MS)

  /** The countdown stops while the reader is on the notification and continues with what was left. */
  const hold = (next: boolean) => {
    if (!active || next === (held !== undefined)) return
    if (next) {
      held = Math.max(0, expiry - now())
      clearTimeout(timer)
    } else {
      expiry = now() + held!
      timer = setTimeout(invalidate, held)
      held = undefined
    }
  }

  const undo = () => {
    if (!active || (held === undefined ? now() >= expiry : held <= 0)) {
      invalidate()
      return false
    }
    invalidate()
    updateSettings((current) => reverseEditorialDelta(current, delta, restoreEvicted))
    return true
  }
  return { undo, hold }
}

export const EDITORIAL_RULE_MESSAGES: Record<EditorialRule['kind'], I18nKey> = {
  exclude: 'r30.curation.excluded',
  demote: 'r30.curation.demoted',
  mute: 'r30.curation.muted',
  block: 'r30.curation.blocked',
  boost: 'r30.curation.boosted',
}

export function applyEditorialCurationRule(rule: EditorialRule, now: () => number = () => performance.now()): boolean {
  const current = getSettingsSnapshot().settings
  const { delta } = planEditorialRule(current, rule)
  if (!delta) return false
  updateSettings((latest) => planEditorialRule(latest, rule).next)
  // Migration may reject an over-capacity/unsupported input. Never promise an undo for a non-write.
  if (!readRules(getSettingsSnapshot().settings, rule).includes(delta.added)) return false
  const { undo, hold } = trackUndo(delta, now)
  showToast({
    presentation: 'paper', tone: 'success', message: tr(EDITORIAL_RULE_MESSAGES[rule.kind]),
    actionLabel: tr('r30.curation.undo'), durationMs: EDITORIAL_UNDO_MS,
    onHoldChange: hold,
    onAction: () => {
      if (undo()) showToast({ message: tr('r30.curation.undone'), tone: 'success', presentation: 'paper' })
    },
  })
  return true
}
