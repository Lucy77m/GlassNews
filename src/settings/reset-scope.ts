import type { I18nKey } from '@/i18n'
import type { SettingsSectionId } from './schema'

/** Names what "restore this page" leaves alone; null when the page has nothing to restore as a whole. */
export function resetScope(section: SettingsSectionId): { kept?: I18nKey } | null {
  if (section === 'diagnostics') return null
  if (section === 'appearance') return { kept: 'r41.settings.appearanceKept' }
  if (section === 'automation') return { kept: 'r41.settings.automationKept' }
  return {}
}
