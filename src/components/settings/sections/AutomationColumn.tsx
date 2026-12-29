import { useI18n } from '@/i18n/useI18n'
import type { ToastFn } from '@/lib/toast-store'
import { getPlatformAdapter, type PlatformStorageBackend } from '@/platform'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { SettingsCollapsibleGroup } from '../controls/SettingsCollapsibleGroup'
import type { SettingsFocusAnchor } from '../useSettingsFocusAnchor'
import { AgentAccessSection } from './AgentAccessSection'
import { AutomationPushSection } from './AutomationPushSection'
import { ClipperCompanionCard } from './ClipperCompanionCard'
import { BriefingRemindersSection } from './reading-export/BriefingRemindersSection'
import { ExportDefaultsSection } from './reading-export/ExportDefaultsSection'
import { VaultSettingsSection } from './reading-export/VaultSettingsSection'
import { ShortcutsSection } from './ShortcutsSection'
import { useProtocolStatus } from './useProtocolStatus'

export function AutomationColumn({ settings, shortcutStatus, storageBackend, onToast, focusAnchor }: {
  settings: DesktopSettingsV1
  shortcutStatus: { activeAccelerator: string; error?: string }
  storageBackend: PlatformStorageBackend
  onToast: ToastFn
  focusAnchor?: SettingsFocusAnchor
}) {
  const { t } = useI18n()
  const [protocolStatus] = useProtocolStatus()
  return (
    <div className="space-y-7">
      <ShortcutsSection settings={settings} shortcutStatus={shortcutStatus} storageBackend={storageBackend} onToast={onToast} />
      <BriefingRemindersSection settings={settings} />
      <ExportDefaultsSection settings={settings} />
      <VaultSettingsSection settings={settings} />
      {getPlatformAdapter().desktop && (
        <ClipperCompanionCard settings={settings} protocolStatus={protocolStatus} onToast={onToast} />
      )}
      <SettingsCollapsibleGroup groupId="automation-advanced" focusAnchor={focusAnchor}
        title={t('r41.settings.advancedAutomation')} description={t('r41.settings.advancedAutomationHint')}>
        <AutomationPushSection settings={settings} onToast={onToast} />
        <AgentAccessSection settings={settings} onToast={onToast} />
      </SettingsCollapsibleGroup>
    </div>
  )
}
