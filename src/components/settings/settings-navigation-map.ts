import type { LegacySettingsSectionId, SettingsSectionId, SettingsTargetId } from '@/settings/schema'

/** 旧版单独成栏的设置，现在落在五栏中的哪一处。 */
export const LEGACY_SETTINGS_TARGETS: Record<LegacySettingsSectionId, { section: SettingsSectionId; anchor: string }> = {
  reading: { section: 'appearance', anchor: 'reading-defaults' },
  shortcuts: { section: 'automation', anchor: 'shortcuts-capture' },
  agent: { section: 'automation', anchor: 'agent-mcp' },
}

export function resolveSettingsTarget(id: SettingsTargetId): {
  section: SettingsSectionId
  anchor?: string
} {
  return Object.hasOwn(LEGACY_SETTINGS_TARGETS, id)
    ? LEGACY_SETTINGS_TARGETS[id as LegacySettingsSectionId]
    : { section: id as SettingsSectionId }
}

/** 默认折叠的分组，以及定位到哪些锚点时要先展开它。 */
export const SETTINGS_GROUP_ANCHORS = {
  'appearance-more': ['reading-tts', 'diagnostics-motion'],
  'sources-discovery': ['sources-packs', 'sources-directory', 'sources-discovery'],
  'sources-rules': ['sources-keywords', 'sources-interests', 'sources-personal-curation'],
  'sources-advanced': ['sources-sync', 'sources-github-pat', 'sources-web-watch', 'sources-search-watch'],
  'byok-more': ['byok-budgets'],
  'automation-advanced': ['automation-rules', 'automation-webhooks', 'automation-smtp', 'agent-mcp', 'agent-gates', 'agent-clients'],
  'diagnostics-transfer': [],
  'diagnostics-runtime': ['diagnostics-bundle'],
  'diagnostics-danger': [],
} as const satisfies Record<string, readonly string[]>

export type SettingsGroupId = keyof typeof SETTINGS_GROUP_ANCHORS

export function settingsGroupForAnchor(anchor: string | undefined): SettingsGroupId | null {
  if (!anchor) return null
  return (Object.keys(SETTINGS_GROUP_ANCHORS) as SettingsGroupId[])
    .find((id) => (SETTINGS_GROUP_ANCHORS[id] as readonly string[]).includes(anchor)) ?? null
}
