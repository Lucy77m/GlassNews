import { useEffect, useState } from 'react'
import type { DesktopRuntimeCapabilities } from '@/env'
import { getPlatformAdapter } from '@/platform'
import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'

interface DesktopBehaviorProps {
  settings: DesktopSettingsV1
  onToast: (message: string) => void
}

export function DesktopBehaviorSettings({ settings, onToast }: DesktopBehaviorProps) {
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
    onToast('无法更改登录自启，请检查系统自启目录的权限。')
  }

  return (
    <section aria-label="桌面行为与启动">
      <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
        桌面行为与启动
      </h2>

      <SettingRow
        label="关闭窗口时"
        description={trayEnabled
          ? '默认收起至系统托盘继续后台同步；直接退出会结束进程。'
          : '当前未检测到可用的系统托盘，关闭主窗口将退出应用。'}
        modified={trayEnabled && settings.desktop.closeBehavior !== DEFAULT_SETTINGS.desktop.closeBehavior}
        onReset={() => updateDesktop({ closeBehavior: DEFAULT_SETTINGS.desktop.closeBehavior })}
      >
        {trayEnabled ? (
          <SegmentedControl
            ariaLabel="关闭窗口时行为"
            value={settings.desktop.closeBehavior}
            onChange={(closeBehavior) => updateDesktop({ closeBehavior })}
            options={[
              { value: 'tray', label: '最小化到托盘' },
              { value: 'quit', label: '直接退出' },
            ]}
          />
        ) : <span className="gn-caption text-[var(--ink-muted)]">直接退出</span>}
      </SettingRow>

      <SettingRow
        label="开机自动启动"
        description={canSetLoginItem
          ? linux ? '仅在此电脑登录桌面时启动，不随工作台备份迁移。' : '随系统登录自动启动 GlassNews，保持热点持续同步。'
          : capabilities?.loginItemHint ?? '仅正式安装的桌面版支持开机自启。'}
        modified={canSetLoginItem && launch}
        onReset={() => void updateLogin(false, hidden)}
      >
        {canSetLoginItem ? (
          <SegmentedControl
            ariaLabel="开机自动启动"
            value={launch ? 'on' : 'off'}
            onChange={(next) => void updateLogin(next === 'on', hidden)}
            options={[
              { value: 'off', label: '关闭' },
              { value: 'on', label: '开启' },
            ]}
          />
        ) : <span className="gn-caption text-[var(--ink-muted)]">不可用</span>}
      </SettingRow>

      {canSetLoginItem && trayEnabled && (!linux || launch) && (
        <SettingRow
          label="开机自启时静默进托盘"
          description="随系统自动启动时隐藏主界面，仅在系统托盘常驻。"
          modified={hidden}
          onReset={() => void updateLogin(launch, false)}
        >
          <SegmentedControl
            ariaLabel="开机自启时静默进托盘"
            value={hidden ? 'on' : 'off'}
            onChange={(next) => void updateLogin(launch, next === 'on')}
            options={[
              { value: 'off', label: '显示主界面' },
              { value: 'on', label: '静默进托盘' },
            ]}
          />
        </SettingRow>
      )}
    </section>
  )
}
