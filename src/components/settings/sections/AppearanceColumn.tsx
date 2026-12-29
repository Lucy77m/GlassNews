import { useI18n } from '@/i18n/useI18n'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { SettingsCollapsibleGroup } from '../controls/SettingsCollapsibleGroup'
import type { SettingsFocusAnchor } from '../useSettingsFocusAnchor'
import { AppearanceSection } from './AppearanceSection'
import { MotionSettingsSection } from './optics/MotionSettingsSection'
import { ReadingDefaultsSection } from './reading-export/ReadingDefaultsSection'
import { TranslationSettingsSection } from './reading-export/TranslationSettingsSection'
import { TtsAudioSettings } from './TtsAudioSettings'

export function AppearanceColumn({ settings, onPreviewChange, focusAnchor }: {
  settings: DesktopSettingsV1
  onPreviewChange: (override: Partial<DesktopSettingsV1['appearance']> | null) => void
  focusAnchor?: SettingsFocusAnchor
}) {
  const { t } = useI18n()
  return (
    <div className="space-y-7">
      <AppearanceSection settings={settings} onPreviewChange={onPreviewChange} />
      <ReadingDefaultsSection settings={settings} />
      <TranslationSettingsSection settings={settings} />
      <SettingsCollapsibleGroup groupId="appearance-more" focusAnchor={focusAnchor}
        title={t('r41.settings.listenMotion')} description={t('r41.settings.listenMotionHint')}>
        <TtsAudioSettings />
        <MotionSettingsSection settings={settings} />
      </SettingsCollapsibleGroup>
    </div>
  )
}
