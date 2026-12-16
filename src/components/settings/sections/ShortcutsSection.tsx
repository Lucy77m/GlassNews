import type { PlatformStorageBackend } from '@/platform'
import { getPlatformAdapter } from '@/platform'
import { formatAcceleratorForDisplay } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { applyGlobalCaptureShortcut } from '@/settings/store'
import { ShortcutRecorder } from '../controls/ShortcutRecorder'
import { SettingRow } from '../SettingRow'

type ShortcutsSectionProps = {
  settings: SettingsV1
  shortcutStatus: { activeAccelerator: string; error?: string }
  storageBackend: PlatformStorageBackend
  onToast: (message: string) => void
}

export function ShortcutsSection({
  settings,
  shortcutStatus,
  storageBackend,
  onToast,
}: ShortcutsSectionProps) {
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const modKey = isMac ? '⌘' : 'Ctrl'

  const builtinShortcuts = [
    { action: '打开快速命令面板', keys: `${modKey} + K`, scope: '全局跳转、切纸面与命令' },
    {
      action: '切换专注阅读模式',
      keys: isMac ? '⌘ ⇧ F' : 'Ctrl + Shift + F',
      scope: '一键收起双侧栏居中精读',
    },
    { action: '文内查找', keys: `${modKey} + F`, scope: '纯净阅读，按 Enter 到下一处，Shift + Enter 到上一处' },
    { action: '打开 / 关闭今日速览', keys: isMac ? '⌘ ⇧ B' : 'Ctrl + Shift + B', scope: '主窗口全局' },
    { action: '打开 / 关闭设置', keys: `${modKey} + ,`, scope: '主窗口全局' },
    { action: '折叠 / 展开左侧导航栏', keys: `${modKey} + \\`, scope: '主窗口全局' },
    {
      action: '折叠 / 展开右侧辅栏',
      keys: isMac ? '⌘ ⇧ \\' : 'Ctrl + Shift + \\',
      scope: '工作区与设置页',
    },
    { action: '切换主视图', keys: getPlatformAdapter().desktop?.github ? '1 2 3 4 5' : '1 2 4 5', scope: '非输入焦点' },
    { action: '上一条 / 下一条', keys: 'K / J', scope: '支持快捷键的新闻列表，非输入焦点' },
    { action: '打开原文 / 切换收藏', keys: 'O / S', scope: '支持相应操作的新闻列表，非输入焦点' },
    { action: '逐层关闭抽屉、弹窗与设置页', keys: 'Esc', scope: '优先关闭顶层浮层' },
  ]

  return (
    <div className="space-y-7">
      <section aria-label="可自定义全局快捷键">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          系统级全局快捷键
        </h2>

        <SettingRow
          label="全局快速导入窗口"
          description={
            storageBackend === 'electron-ipc'
              ? getPlatformAdapter().desktop?.platform === 'linux'
                ? '跨应用快捷键需桌面支持和授权。若系统未响应，可在 GlassNews 内使用相同快捷键。'
                : '设置系统级全局快捷键，在其他应用中也能随时打开快速导入窗口。'
              : '当前为浏览器预览模式，仅在页面内生效；桌面应用中会注册为系统全局快捷键。'
          }
        >
          <ShortcutRecorder
            accelerator={settings.shortcuts.globalCapture}
            error={shortcutStatus.error}
            onCommit={async (accelerator) => {
              const res = await applyGlobalCaptureShortcut(accelerator)
              if (res.ok) {
                onToast(
                  `全局导入快捷键已更新为 ${formatAcceleratorForDisplay(res.activeAccelerator, isMac)}`,
                )
              }
              return res
            }}
          />
        </SettingRow>
      </section>

      <section aria-label="内置快捷键速查">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          内置快捷键速查
        </h2>

        <div className="divide-y divide-[var(--rule)]">
          {builtinShortcuts.map((item) => (
            <div
              key={item.action}
              className="gn-caption flex items-center justify-between gap-4 py-3"
            >
              <div>
                <div className="font-medium text-[var(--ink)]">{item.action}</div>
                <div className="gn-meta text-[var(--ink-subtle)]">{item.scope}</div>
              </div>
              <kbd className="gn-kbd shrink-0 tabular-nums">{item.keys}</kbd>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
