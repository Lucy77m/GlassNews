import { useCallback, useRef, useState, type SetStateAction } from 'react'
import type { SettingsSectionId } from '@/settings/schema'
import type { SettingsFocusAnchor } from '@/components/settings/useSettingsFocusAnchor'

export interface SettingsFocusRequest extends SettingsFocusAnchor {
  section: SettingsSectionId
}

export const SETTINGS_SHORTCUT_TARGETS = {
  'github-pat': { section: 'sources', anchor: 'sources-github-pat' },
  'model-providers': { section: 'byok', anchor: 'byok-providers' },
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
  const setSettingsOpen = useCallback((value: SetStateAction<boolean>) => {
    setNavigation((prev) => {
      const open = stateValue(value, prev.open)
      return open === prev.open && (open || !prev.request) ? prev
        : { ...prev, open, request: open ? prev.request : undefined }
    })
  }, [])
  const setSettingsSection = useCallback((value: SetStateAction<SettingsSectionId>) => {
    setNavigation((prev) => {
      const section = stateValue(value, prev.section)
      return section === prev.section && !prev.request ? prev : { ...prev, section, request: undefined }
    })
  }, [])
  const openAtSettingsTarget = useCallback((target: SettingsShortcutTarget) => {
    const request = { ...SETTINGS_SHORTCUT_TARGETS[target], nonce: ++nonce.current }
    setNavigation({ open: true, section: request.section, request })
  }, [])
  return {
    settingsOpen: navigation.open, settingsSection: navigation.section,
    settingsFocusRequest: navigation.request, setSettingsOpen, setSettingsSection, openAtSettingsTarget,
  }
}
