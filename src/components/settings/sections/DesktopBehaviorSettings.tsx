import { useEffect, useState } from 'react'
import type { DesktopRuntimeCapabilities } from '@/env'
import { getPlatformAdapter } from '@/platform'
import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'
import { useI18n } from '@/i18n/useI18n'

interface DesktopBehaviorProps {
  settings: DesktopSettingsV1
  onToast: (message: string) => void
}

export function DesktopBehaviorSettings({ settings, onToast }: DesktopBehaviorProps) {
  const { t } = useI18n()
  
  const [capabilities, setCapabilities] = useState<DesktopRuntimeCapabilities | null>(null)
  const desktop = getPlatformAdapter().desktop
  useEffect(() => {
    let active = true
    void desktop?.getRuntimeCapabilities?.().then((value) => {
      if (active) setCapabilities(value)
    }).catch(() => { /* Do not offer desktop integration before capabilities are known. */ })
    return () => { active = false }
  }, [desktop])

  if (!desktop) return null
  const trayEnabled = capabilities?.trayEnabled === true
  const canSetLoginItem = capabilities?.canSetLoginItem === true
  const linux = desktop.platform === 'linux'
  const loginMode = capabilities?.linuxLogin ?? 'off'
  const launch = linux ? loginMode !== 'off' : settings.desktop.launchAtLogin
  const hidden = linux ? loginMode === 'hidden' : settings.desktop.startHiddenInTray
  const updateDesktop = (patch: Partial<DesktopSettingsV1['desktop']>) => {
    updateSettings((prev) => ({ ...prev, desktop: { ...prev.desktop, ...patch } }))
  }

  // Linux startup is a preference of this computer only. Reading or importing
  // a settings file must never opt another machine into running at login.
  const updateLogin = async (enabled: boolean, hide: boolean) => {
    if (!canSetLoginItem) return
    if (!linux) {
      updateDesktop({ launchAtLogin: enabled, startHiddenInTray: hide })
      return
    }
    const mode = !enabled ? 'off' : hide && trayEnabled ? 'hidden' : 'visible'
    try {
      if (await desktop.setLinuxLogin?.(mode)) {
        setCapabilities((previous) => previous && { ...previous, linuxLogin: mode })
        return
      }
    } catch { /* Keep showing the last verified state after a failed write. */ }
    onToast(t('settings.unableToChangeLoginAuto'))
  }

  return (
    <section aria-label={t('settings.desktopBehaviorAndStartup')}>
      <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.desktopBehaviorAndStartup')}</h2>

      <SettingRow
        label={t('settings.whenClosingTheWindow')}
        description={trayEnabled
          ? t('settings.byDefaultItIsFolded')
          : t('settings.noAvailableSystemTrayIs')}
        modified={trayEnabled && settings.desktop.closeBehavior !== DEFAULT_SETTINGS.desktop.closeBehavior}
        onReset={() => updateDesktop({ closeBehavior: DEFAULT_SETTINGS.desktop.closeBehavior })}
      >
        {trayEnabled ? (
          <SegmentedControl
            ariaLabel={t('settings.behaviorWhenClosingWindow')}
            value={settings.desktop.closeBehavior}
            onChange={(closeBehavior) => updateDesktop({ closeBehavior })}
            options={[
              { value: 'tray', label: t('settings.minimizeToTray') },
              { value: 'quit', label: t('settings.exitDirectly') },
            ]}
          />
        ) : <span className="gn-caption text-[var(--ink-muted)]">{t('settings.exitDirectly')}</span>}
      </SettingRow>

      <SettingRow
        label={t('settings.startAutomaticallyAtBoot')}
        description={canSetLoginItem
          ? linux ? t('settings.itIsOnlyStartedWhen') : t('settings.automaticallyLaunchGlassnewsWhenYou')
          : capabilities?.loginItemHint ?? t('settings.onlyTheOfficiallyInstalledDesktop')}
        modified={canSetLoginItem && launch}
        onReset={() => void updateLogin(false, hidden)}
      >
        {canSetLoginItem ? (
          <SegmentedControl
            ariaLabel={t('settings.startAutomaticallyAtBoot')}
            value={launch ? 'on' : 'off'}
            onChange={(next) => void updateLogin(next === 'on', hidden)}
            options={[
              { value: 'off', label: t('common.close') },
              { value: 'on', label: t('settings.turnOn') },
            ]}
          />
        ) : <span className="gn-caption text-[var(--ink-muted)]">{t('settings.notAvailable')}</span>}
      </SettingRow>

      {canSetLoginItem && trayEnabled && (!linux || launch) && (
        <SettingRow
          label={t('settings.silentlyEnterTheTrayWhen')}
          description={t('settings.hideTheMainInterfaceWhen')}
          modified={hidden}
          onReset={() => void updateLogin(launch, false)}
        >
          <SegmentedControl
            ariaLabel={t('settings.silentlyEnterTheTrayWhen')}
            value={hidden ? 'on' : 'off'}
            onChange={(next) => void updateLogin(launch, next === 'on')}
            options={[
              { value: 'off', label: t('settings.showMainInterface') },
              { value: 'on', label: t('settings.silentlyEnterTray') },
            ]}
          />
        </SettingRow>
      )}
    </section>
  )
}
