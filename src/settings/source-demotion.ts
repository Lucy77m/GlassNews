import { sanitizeCurationSourceKeys } from '@/core/personal-curation-key-pure'
import type { DesktopSettingsV1 } from './schema'

export type SourceLabelKeys = Readonly<Record<string, string>>

/**
 * R35 之前的「降权」只存了来源名，从未影响排序。这里只负责把旧标签对应到稳定键，
 * 是否启用由用户逐个决定。
 */
export function legacyDownweightRows(settings: DesktopSettingsV1, keys: SourceLabelKeys): { label: string; key?: string }[] {
  return (settings.sources.downweightedSources ?? []).map((label) =>
    Object.hasOwn(keys, label) ? { label, key: keys[label]! } : { label })
}

export function clearLegacyDownweight(settings: DesktopSettingsV1, label?: string): DesktopSettingsV1 {
  const before = settings.sources.downweightedSources ?? []
  const next = label === undefined ? [] : before.filter((item) => item !== label)
  return next.length === before.length ? settings : { ...settings, sources: { ...settings.sources, downweightedSources: next } }
}

export function enableLegacyDownweight(settings: DesktopSettingsV1, label: string, key: string): DesktopSettingsV1 {
  const cleared = clearLegacyDownweight(settings, label)
  const demotedSources = sanitizeCurationSourceKeys([...(cleared.sources.demotedSources ?? []), key])
  return { ...cleared, sources: { ...cleared.sources, demotedSources } }
}

export function restoreDemotedSource(settings: DesktopSettingsV1, key: string): DesktopSettingsV1 {
  const before = settings.sources.demotedSources ?? []
  return before.includes(key)
    ? { ...settings, sources: { ...settings.sources, demotedSources: before.filter((item) => item !== key) } }
    : settings
}
