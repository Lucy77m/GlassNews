import { useEffect, useState } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import type { DesktopDiagnosticsMeta } from '@/env'
import type { LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import type { PlatformStorageBackend } from '@/platform'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'
import { SettingsCollapsibleGroup } from '../controls/SettingsCollapsibleGroup'
import type { SettingsFocusAnchor } from '../useSettingsFocusAnchor'
import { DesktopBehaviorSettings } from './DesktopBehaviorSettings'
import { DbDiagnosticsPanel, LocalSyncPanel } from './r21/R21DiagnosticsPanels'
import { LanMobileTransferCard } from './LanMobileTransferCard'
import { UpdatesSettingsSection } from './optics/UpdatesSettingsSection'
import { StorageMaintenanceSection } from './optics/StorageMaintenanceSection'
import { BackupRestoreSection } from './optics/BackupRestoreSection'
import { DiagnosticsInfoSection } from './optics/DiagnosticsInfoSection'
import { DangerZoneSection } from './optics/DangerZoneSection'

type OpticsDiagnosticsSectionProps = {
  settings: SettingsV1
  probe: LiquidGlassProbe | null
  storageBackend: PlatformStorageBackend
  credentialCount: number
  onToast: ToastFn
  onRefreshBackend?: () => Promise<unknown>
  focusAnchor?: SettingsFocusAnchor
}

export function OpticsDiagnosticsSection({
  settings,
  probe,
  storageBackend,
  credentialCount,
  onToast,
  onRefreshBackend,
  focusAnchor,
}: OpticsDiagnosticsSectionProps) {
  const { t } = useI18n()
  const [meta, setMeta] = useState<DesktopDiagnosticsMeta | null>(null)
  const unlistedVault = credentialCount === 0 && meta?.credentialVaultPresent === true

  useEffect(() => {
    let active = true
    const desktop = getPlatformAdapter().desktop
    if (desktop?.getDiagnosticsMeta) {
      void desktop.getDiagnosticsMeta().then((res) => {
        if (active) setMeta(res)
      })
    }
    return () => {
      active = false
    }
  }, [])

  return (
    <div className="space-y-7">
      <DesktopBehaviorSettings settings={settings} onToast={onToast} />
      <UpdatesSettingsSection settings={settings} meta={meta} onToast={onToast} />
      <BackupRestoreSection onToast={onToast} />
      <StorageMaintenanceSection settings={settings} onToast={onToast} onRefreshBackend={onRefreshBackend} />
      <SettingsCollapsibleGroup groupId="diagnostics-transfer" focusAnchor={focusAnchor}
        title={t('r41.settings.transfer')} description={t('r41.settings.transferHint')}>
        <LocalSyncPanel />
        <LanMobileTransferCard />
      </SettingsCollapsibleGroup>
      <SettingsCollapsibleGroup groupId="diagnostics-runtime" focusAnchor={focusAnchor}
        title={t('r41.settings.runtime')} description={t('r41.settings.runtimeHint')}>
        <DiagnosticsInfoSection settings={settings} meta={meta} probe={probe} storageBackend={storageBackend} onToast={onToast} />
        <DbDiagnosticsPanel />
      </SettingsCollapsibleGroup>
      <SettingsCollapsibleGroup groupId="diagnostics-danger" focusAnchor={focusAnchor}
        title={t('r41.settings.danger')} description={t('r41.settings.dangerHint')}>
        <DangerZoneSection
          credentialCount={credentialCount}
          unlistedVault={unlistedVault}
          onVaultCleared={() => setMeta((prev) => prev && { ...prev, credentialVaultPresent: false })}
          onToast={onToast}
        />
      </SettingsCollapsibleGroup>
    </div>
  )
}
