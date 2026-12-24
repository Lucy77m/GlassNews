import type { I18nKey } from '@/i18n'
import type { SettingsSectionId } from './schema'

/** Describes what "restore this page" really covers wherever that is less than the whole page. */
export function resetScope(section: SettingsSectionId): { label?: I18nKey; kept?: I18nKey } {
  if (section === 'diagnostics') return { label: 'r31.settings.motionOnly', kept: 'r31.settings.diagnosticsKept' }
  if (section === 'reading') return { kept: 'r31.settings.readingKept' }
  return {}
}
