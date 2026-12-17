import { Download, ExternalLink, RefreshCw, RotateCw } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { DesktopDiagnosticsMeta } from '@/env'
import { useAppUpdater } from '@/lib/use-app-updater'
import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import { SegmentedControl } from '../../controls/SegmentedControl'
import { SettingRow } from '../../SettingRow'

export function UpdatesSettingsSection({
  settings,
  meta,
  onToast,
}: {
  settings: SettingsV1
  meta: DesktopDiagnosticsMeta | null
  onToast: (message: string) => void
}) {
  const { t } = useI18n()
  const updater = useAppUpdater()

  return (
      <section aria-label={t('settings.versionsAndCheckingForUpdates')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.versionsAndCheckingForUpdates')}</h2>

        <SettingRow
          label={t('settings.currentVersionV', { v0: updater.state.currentVersion || meta?.appVersion || '0.1.0', v1: updater.state.portable ? t('settings.portableVersion') : '' })}
          description={
            updater.state.message ??
            (updater.state.status === 'available' && updater.state.latestVersion
              ? t('settings.foundNewVersionV', { latestVersion: updater.state.latestVersion })
              : t('settings.checkForReleaseChannelUpdates'))
          }
        >
          <div className="flex flex-wrap items-center justify-end gap-2">
            {updater.state.configured && (
              <EditorialButton
                variant="secondary"
                size="sm"
                disabled={updater.state.status === 'checking' || updater.state.status === 'downloading'}
                icon={<RefreshCw size={13} />}
                onClick={() => {
                  void updater.checkForUpdates(settings.updates.includePrerelease).then((res) => {
                    if (res.message) onToast(res.message)
                  })
                }}
              >
                {updater.state.status === 'checking' ? t('settings.checking') : t('tray.checkUpdates')}
              </EditorialButton>
            )}

            {updater.state.status === 'available' && !updater.state.portable && !updater.state.manualOnly && (
              <EditorialButton
                variant="primary"
                size="sm"
                icon={<Download size={13} />}
                onClick={() => {
                  void updater.downloadUpdate()
                }}
              >{t('settings.downloadUpdates')}</EditorialButton>
            )}

            {updater.state.status === 'downloaded' && !updater.state.portable && !updater.state.manualOnly && (
              <EditorialButton
                variant="primary"
                size="sm"
                icon={<RotateCw size={13} />}
                onClick={() => {
                  void updater.installUpdate()
                }}
              >{t('settings.restartAndInstall')}</EditorialButton>
            )}

            {(updater.state.manualOnly || updater.state.portable || updater.state.status === 'error') &&
              updater.state.downloadUrl && (
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  icon={<ExternalLink size={13} />}
                  onClick={() => {
                    void updater.openDownloadPage().then((ok) => {
                      if (!ok) onToast(t('settings.unableToOpenThePublishing'))
                    })
                  }}
                >
                  {updater.state.manualOnly ? t('settings.goToTheCorrespondingRelease') : t('settings.goToDownloadPage')}
                </EditorialButton>
              )}
          </div>
        </SettingRow>

        {updater.state.configured && (
          <>
            {!updater.state.manualOnly && (
              <SettingRow
                label={t('settings.automaticallyCheckForUpdatesOn')}
                description={t('settings.theAppWillSilentlyCheck')}
                modified={settings.updates.autoCheckOnStartup !== DEFAULT_SETTINGS.updates.autoCheckOnStartup}
                onReset={() =>
                  updateSettings((prev) => ({
                    ...prev,
                    updates: {
                      ...prev.updates,
                      autoCheckOnStartup: DEFAULT_SETTINGS.updates.autoCheckOnStartup,
                    },
                  }))
                }
              >
                <SegmentedControl
                  ariaLabel={t('settings.automaticallyCheckForUpdatesOn')}
                  value={settings.updates.autoCheckOnStartup ? 'on' : 'off'}
                  onChange={(next) =>
                    updateSettings((prev) => ({
                      ...prev,
                      updates: { ...prev.updates, autoCheckOnStartup: next === 'on' },
                    }))
                  }
                  options={[
                    { value: 'off', label: t('common.close') },
                    { value: 'on', label: t('settings.turnOn') },
                  ]}
                />
              </SettingRow>
            )}

            <SettingRow
              label={t('settings.receivePreviewUpdates')}
              description={t('settings.byDefaultOnlyTheOfficial')}
              modified={settings.updates.includePrerelease !== DEFAULT_SETTINGS.updates.includePrerelease}
              onReset={() =>
                updateSettings((prev) => ({
                  ...prev,
                  updates: {
                    ...prev.updates,
                    includePrerelease: DEFAULT_SETTINGS.updates.includePrerelease,
                  },
                }))
              }
            >
              <SegmentedControl
                ariaLabel={t('settings.receivePreviewUpdates')}
                value={settings.updates.includePrerelease ? 'on' : 'off'}
                onChange={(next) =>
                  updateSettings((prev) => ({
                    ...prev,
                    updates: { ...prev.updates, includePrerelease: next === 'on' },
                  }))
                }
                options={[
                  { value: 'off', label: t('settings.stableVersionOnly') },
                  { value: 'on', label: t('settings.containsPreviewVersion') },
                ]}
              />
            </SettingRow>
          </>
        )}
      </section>
  )
}
