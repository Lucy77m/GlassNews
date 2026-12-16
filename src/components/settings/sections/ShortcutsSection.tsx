import type { PlatformStorageBackend } from '@/platform'
import { getPlatformAdapter } from '@/platform'
import { formatAcceleratorForDisplay } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { applyGlobalCaptureShortcut } from '@/settings/store'
import { ShortcutRecorder } from '../controls/ShortcutRecorder'
import { SettingRow } from '../SettingRow'
import { useI18n } from '@/i18n/useI18n'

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
  const { t } = useI18n()
  
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const modKey = isMac ? '⌘' : 'Ctrl'

  const builtinShortcuts = [
    { action: t('settings.openTheQuickCommandPanel'), keys: `${modKey} + K`, scope: t('settings.globalJumpCuttingPlaneAnd') },
    {
      action: t('settings.switchToFocusedReadingMode'),
      keys: isMac ? '⌘ ⇧ F' : 'Ctrl + Shift + F',
      scope: t('settings.closeTheDoubleSidebarsWith'),
    },
    { action: t('common.searchWithinTheText'), keys: `${modKey} + F`, scope: t('settings.forPureReadingPressEnter') },
    { action: t('settings.openCloseTodaySQuick'), keys: isMac ? '⌘ ⇧ B' : 'Ctrl + Shift + B', scope: t('settings.mainWindowGlobal') },
    { action: t('modals.turnSettingsOnOff'), keys: `${modKey} + ,`, scope: t('settings.mainWindowGlobal') },
    { action: t('settings.collapseExpandLeftNavigationBar'), keys: `${modKey} + \\`, scope: t('settings.mainWindowGlobal') },
    {
      action: t('settings.collapseExpandTheRightAuxiliary'),
      keys: isMac ? '⌘ ⇧ \\' : 'Ctrl + Shift + \\',
      scope: t('settings.workspaceAndSettingsPage'),
    },
    { action: t('settings.switchMainView'), keys: getPlatformAdapter().desktop?.github ? '1 2 3 4 5' : '1 2 4 5', scope: t('settings.nonInputFocus') },
    { action: t('settings.previousArticleNextArticle'), keys: 'K / J', scope: t('settings.newsListThatSupportsShortcut') },
    { action: t('settings.openOriginalTextSwitchFavorites'), keys: 'O / S', scope: t('settings.newsListThatSupportsCorresponding') },
    { action: t('settings.closeDrawersPopUpsAnd'), keys: 'Esc', scope: t('settings.prioritizeClosingTheTopFloating') },
  ]

  return (
    <div className="space-y-7">
      <section aria-label={t('settings.customizableGlobalShortcutKeys')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.systemLevelGlobalShortcutKeys')}</h2>

        <SettingRow
          label={t('settings.globalQuickImportWindow')}
          description={
            storageBackend === 'electron-ipc'
              ? getPlatformAdapter().desktop?.platform === 'linux'
                ? t('settings.crossApplicationShortcutKeysRequire')
                : t('settings.setASystemLevelGlobal')
              : t('settings.itIsCurrentlyInBrowser2')
          }
        >
          <ShortcutRecorder
            accelerator={settings.shortcuts.globalCapture}
            error={shortcutStatus.error}
            onCommit={async (accelerator) => {
              const res = await applyGlobalCaptureShortcut(accelerator)
              if (res.ok) {
                onToast(
                  t('settings.globalImportShortcutHasBeen', { v0: formatAcceleratorForDisplay(res.activeAccelerator, isMac) }),
                )
              }
              return res
            }}
          />
        </SettingRow>
      </section>

      <section aria-label={t('settings.builtInShortcutKeys')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.builtInShortcutKeys')}</h2>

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
