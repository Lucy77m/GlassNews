import { EditorialToggle } from '../controls/EditorialToggle'
import { useEffect, useState } from 'react'
import { Copy } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import type { DeepLinkProtocolStatus } from '@/contracts/r23'
import { getR23Bridge } from '@/platform/r23-bridge'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { DesktopRuntimeCapabilities } from '@/env'
import { getPlatformAdapter } from '@/platform'
import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'
import { useI18n } from '@/i18n/useI18n'

/** 只复制不执行的浏览器剪藏书签：仅把当前页链接与标题交给 glassnews://clip，由用户确认后再导入。 */
const CLIP_BOOKMARKLET =
  "javascript:(function(){var p='glassnews://clip?url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title);location.href=p;})()"

interface DesktopBehaviorProps {
  settings: DesktopSettingsV1
  onToast: ToastFn
}

export function DesktopBehaviorSettings({ settings, onToast }: DesktopBehaviorProps) {
  const { t } = useI18n()

  const [capabilities, setCapabilities] = useState<DesktopRuntimeCapabilities | null>(null)
  const desktop = getPlatformAdapter().desktop
  const [protocolStatus, setProtocolStatus] = useState<DeepLinkProtocolStatus | null>(null)
  const [bookmarkletCopied, setBookmarkletCopied] = useState(false)
  useEffect(() => {
    let active = true
    void desktop?.getRuntimeCapabilities?.().then((value) => {
      if (active) setCapabilities(value)
    }).catch(() => { /* Do not offer desktop integration before capabilities are known. */ })
    return () => { active = false }
  }, [desktop])
  useEffect(() => {
    const deepLink = getR23Bridge()?.deepLink
    if (!deepLink) return
    let active = true
    void deepLink
      .getStatus()
      .then((status) => {
        if (active && status) setProtocolStatus(status)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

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
    onToast(t('settings.unableToChangeLoginAuto'), 'error')
  }

  const updateProtocolEnabled = async (enabled: boolean) => {
    const deepLink = getR23Bridge()?.deepLink
    if (!deepLink) {
      onToast(t('r23.deeplink.toggleFailed'), 'error')
      return
    }
    try {
      const next = await deepLink.setEnabled(enabled)
      if (next) setProtocolStatus(next)
      updateDesktop({ enableProtocolHandler: next?.enabled ?? enabled })
      onToast(t('r23.deeplink.protocolUpdated'), 'success')
    } catch {
      onToast(t('r23.deeplink.toggleFailed'), 'error')
    }
  }

  const copyBookmarklet = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(CLIP_BOOKMARKLET)
      setBookmarkletCopied(true)
      onToast(t('r23.deeplink.bookmarkletCopied'), 'success')
    } catch {
      onToast(t('r23.deeplink.bookmarkletCopyFailed'), 'error')
    }
  }

  const renderTrayOptions = () => (
    canSetLoginItem && trayEnabled && (!linux || launch) && (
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
    )
  )

  const renderSystemIntegration = () => (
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
  )

  const renderStartupOptions = () => (
    <SettingRow
      anchor="diagnostics-protocol"
      label={t('r23.deeplink.protocolLabel')}
      description={protocolStatus?.portable
        ? t('r23.deeplink.portableDisabled')
        : t('r23.deeplink.protocolDesc')}
      modified={(settings.desktop.enableProtocolHandler ?? true) !== (DEFAULT_SETTINGS.desktop.enableProtocolHandler ?? true)}
      onReset={() => void updateProtocolEnabled(DEFAULT_SETTINGS.desktop.enableProtocolHandler ?? true)}
    >
      {protocolStatus && (protocolStatus.portable || !protocolStatus.supported) ? (
        <span className="gn-caption text-[var(--ink-muted)]">{t('settings.notAvailable')}</span>
      ) : (
        <SegmentedControl
          ariaLabel={t('r23.deeplink.protocolLabel')}
          value={settings.desktop.enableProtocolHandler === false ? 'off' : 'on'}
          onChange={(next) => void updateProtocolEnabled(next === 'on')}
          options={[
            { value: 'off', label: t('common.close') },
            { value: 'on', label: t('settings.turnOn') },
          ]}
        />
      )}
    </SettingRow>
  )

  return (
    <section aria-label={t('settings.desktopBehaviorAndStartup')}>
      <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.desktopBehaviorAndStartup')}</h2>

      <div data-settings-anchor="diagnostics-desktop-low-load">
        <SettingRow anchor="desktop-low-load" label={t('r33.low')} description={t('r33.lowHelp')}
          modified={settings.desktop.lowLoadMode} onReset={() => updateDesktop({ lowLoadMode: false })}>
          <EditorialToggle ariaLabel={t('r33.low')} checked={Boolean(settings.desktop.lowLoadMode)}
            onChange={lowLoadMode => updateDesktop({ lowLoadMode })} />
        </SettingRow>
      </div>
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

      {renderSystemIntegration()}

      {renderTrayOptions()}

      {renderStartupOptions()}
      {protocolStatus && protocolStatus.supported && !protocolStatus.portable && (
        <p className="gn-meta -mt-1 mb-3 text-[var(--ink-muted)]">
          {protocolStatus.registered ? t('r23.deeplink.registered') : t('r23.deeplink.notRegistered')}
        </p>
      )}

      <div className="mt-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="gn-caption font-semibold text-[var(--ink)]">{t('r23.deeplink.bookmarkletTitle')}</p>
            <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{t('r23.deeplink.bookmarkletDesc')}</p>
          </div>
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Copy size={14} />}
            onClick={() => void copyBookmarklet()}
          >{t('r23.deeplink.bookmarkletCopy')}</EditorialButton>
        </div>
        <code className="mt-2 block max-h-24 overflow-y-auto break-all rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2.5 py-2 gn-meta font-mono text-[var(--ink)]">
          {CLIP_BOOKMARKLET}
        </code>
        {bookmarkletCopied && (
          <p role="status" className="gn-meta mt-1.5 text-[var(--ink-muted)]">{t('r23.deeplink.bookmarkletCopied')}</p>
        )}
      </div>
    </section>
  )
}
