import { useCallback, useRef, useState, type SetStateAction } from 'react'
import { leaveUnsaved } from '@/lib/unsaved-guard'
import type { SettingsSectionId, SettingsTargetId } from '@/settings/schema'
import { resolveSettingsTarget } from '@/components/settings/settings-navigation-map'
import type { SettingsFocusAnchor } from '@/components/settings/useSettingsFocusAnchor'

export interface SettingsFocusRequest extends SettingsFocusAnchor {
  section: SettingsSectionId
}

export const SETTINGS_SHORTCUT_TARGETS = {
  'github-pat': { section: 'sources', anchor: 'sources-github-pat' },
  'model-providers': { section: 'byok', anchor: 'byok-providers' },
  interests: { section: 'sources', anchor: 'sources-interests' },
  'personal-curation': { section: 'sources', anchor: 'sources-personal-curation' },
  'source-keywords': { section: 'sources', anchor: 'sources-keywords' },
  'reading-tts': { section: 'appearance', anchor: 'reading-tts' },
  'automation-rules': { section: 'automation', anchor: 'automation-rules' },
} as const satisfies Record<string, Omit<SettingsFocusRequest, 'nonce'>>

export type SettingsShortcutTarget = keyof typeof SETTINGS_SHORTCUT_TARGETS

interface SettingsNavigation {
  open: boolean
  section: SettingsSectionId
  request?: SettingsFocusRequest
}

function stateValue<T>(value: SetStateAction<T>, current: T): T {
  return typeof value === 'function' ? (value as (previous: T) => T)(current) : value
}

export function useSettingsPanelNavigation() {
  const nonce = useRef(0)
  const [navigation, setNavigation] = useState<SettingsNavigation>({ open: false, section: 'appearance' })
  const latest = useRef(navigation)
  /** Leaving the section or the page asks first when a form on it holds unsaved text. */
  const go = useCallback((change: (current: SettingsNavigation) => SettingsNavigation) => {
    const apply = () => {
      latest.current = change(latest.current)
      setNavigation(latest.current)
    }
    const current = latest.current
    const next = change(current)
    if (current.open && (!next.open || next.section !== current.section)) leaveUnsaved(apply)
    else apply()
  }, [])
  const setSettingsOpen = useCallback((value: SetStateAction<boolean>) => go((prev) => {
    const open = stateValue(value, prev.open)
    return open === prev.open && (open || !prev.request) ? prev
      : { ...prev, open, request: open ? prev.request : undefined }
  }), [go])
  /** Old section names still work: they open the column that took them over, at the matching place. */
  const setSettingsSection = useCallback((value: SetStateAction<SettingsTargetId>) => go((prev) => {
    const { section, anchor } = resolveSettingsTarget(stateValue(value, prev.section))
    if (!anchor && section === prev.section && !prev.request) return prev
    return { ...prev, section, request: anchor ? { section, anchor, nonce: ++nonce.current } : undefined }
  }), [go])
  const openAtSettingsTarget = useCallback((target: SettingsShortcutTarget) => {
    const request = { ...SETTINGS_SHORTCUT_TARGETS[target], nonce: ++nonce.current }
    go(() => ({ open: true, section: request.section, request }))
  }, [go])
  return {
    settingsOpen: navigation.open, settingsSection: navigation.section,
    settingsFocusRequest: navigation.request, setSettingsOpen, setSettingsSection, openAtSettingsTarget,
  }
}
