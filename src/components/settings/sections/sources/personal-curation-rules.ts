import type { DesktopSettingsV1 } from '@/settings/schema'

export type PersonalRuleKind = 'muted' | 'demoted' | 'by-category' | 'hidden'
export type PersonalRule =
  | { kind: 'muted' | 'demoted' | 'hidden'; id: string }
  | { kind: 'by-category'; id: string; category: string }

export function personalRuleRows(settings: DesktopSettingsV1, kind: PersonalRuleKind): PersonalRule[] {
  if (kind === 'by-category') {
    return Object.entries(settings.reading.categoryExclusions ?? {}).flatMap(([category, ids]) =>
      [...ids].reverse().map((id): PersonalRule => ({ kind, id, category })))
  }
  const list = kind === 'muted' ? settings.sources.mutedSources
    : kind === 'demoted' ? settings.sources.demotedSources
    : settings.reading.hiddenTopicIds
  return [...(list ?? [])].reverse().map((id) => ({ kind, id }))
}

export function removePersonalRule(settings: DesktopSettingsV1, rule: PersonalRule): DesktopSettingsV1 {
  if (rule.kind === 'by-category') {
    const map = settings.reading.categoryExclusions ?? {}
    const before = map[rule.category] ?? []
    if (!before.includes(rule.id)) return settings
    const remaining = before.filter((item) => item !== rule.id)
    const next = { ...map }
    if (remaining.length) next[rule.category] = remaining
    else delete next[rule.category]
    return { ...settings, reading: { ...settings.reading, categoryExclusions: next } }
  }
  if (rule.kind === 'hidden') {
    const before = settings.reading.hiddenTopicIds ?? []
    if (!before.includes(rule.id)) return settings
    return { ...settings, reading: { ...settings.reading, hiddenTopicIds: before.filter((id) => id !== rule.id) } }
  }
  const field = rule.kind === 'muted' ? 'mutedSources' : 'demotedSources'
  const before = settings.sources[field] ?? []
  if (!before.includes(rule.id)) return settings
  return { ...settings, sources: { ...settings.sources, [field]: before.filter((id) => id !== rule.id) } }
}

export function clearPersonalRuleGroup(settings: DesktopSettingsV1, kind: PersonalRuleKind): DesktopSettingsV1 {
  if (kind === 'by-category') return { ...settings, reading: { ...settings.reading, categoryExclusions: {} } }
  if (kind === 'hidden') return { ...settings, reading: { ...settings.reading, hiddenTopicIds: [] } }
  const field = kind === 'muted' ? 'mutedSources' : 'demotedSources'
  return { ...settings, sources: { ...settings.sources, [field]: [] } }
}
