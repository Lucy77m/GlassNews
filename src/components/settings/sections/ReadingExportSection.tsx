import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { ReadingDefaultsSection } from './reading-export/ReadingDefaultsSection'
import { TranslationSettingsSection } from './reading-export/TranslationSettingsSection'
import { ExportDefaultsSection } from './reading-export/ExportDefaultsSection'
import { VaultSettingsSection } from './reading-export/VaultSettingsSection'
import { BriefingRemindersSection } from './reading-export/BriefingRemindersSection'

export function ReadingExportSection({ settings }: { settings: SettingsV1 }) {
  return (
    <div className="space-y-7">
      <ReadingDefaultsSection settings={settings} />
      <TranslationSettingsSection settings={settings} />
      <ExportDefaultsSection settings={settings} />
      <VaultSettingsSection settings={settings} />
      <BriefingRemindersSection settings={settings} />
    </div>
  )
}
