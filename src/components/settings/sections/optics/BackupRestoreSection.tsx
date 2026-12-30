import type { ToastFn } from '@/lib/toast-store'
import { saveGeneratedFile } from '@/platform/save-generated-file'
import { useRef, useState } from 'react'
import { Download, RotateCw, Upload } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from '@/components/liquid-glass'
import type { BackupImportResult } from '@/env'
import { getPlatformAdapter } from '@/platform'
import { exportSettingsJson, importSettingsJson } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import { SettingRow } from '../../SettingRow'

export function BackupRestoreSection({ onToast }: { onToast: ToastFn }) {
  const { t } = useI18n()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [backupBusy, setBackupBusy] = useState<'export' | 'import' | null>(null)
  const [confirmFullRestore, setConfirmFullRestore] = useState(false)
  const [fullBackupError, setFullBackupError] = useState<string | null>(null)
  const [restoredResult, setRestoredResult] = useState<BackupImportResult | null>(null)

  const handleExportConfig = async () => {
    const json = exportSettingsJson()
    const filename = `glassnews-settings-${new Date().toISOString().slice(0, 10)}.json`
    const result = await saveGeneratedFile(filename, json)
    if (result === 'canceled') return
    if (result === 'failed') return onToast(t('r21.export.failed'), 'error')
    onToast(t('settings.configurationFileExportedAllKeys'), 'success')
  }

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return
    setImportError(null)
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error(t('settings.settingsFileCannotExceed5'))
      const text = await file.text()
      const res = importSettingsJson(text)
      if (!res.ok) {
        setImportError(res.error)
        return
      }
      onToast(t('settings.verifiedAndImportedConfiguration'), 'success')
    } catch {
      setImportError(t('settings.failedToReadFileCurrent'))
    }
  }

  return (
      <section aria-label={t('settings.configurationBackupAndRecovery')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.configurationBackupAndRecovery')}</h2>

        <SettingRow
          label={t('settings.exportImportConfiguration')}
          description={t('settings.allApiKeysWillBe')}
        >
          <div className="flex flex-col items-end gap-1.5">
            <GlassButtonGroup
              aria-label={t('settings.configureImportAndExportOperations')}
              material="clear"
              size="sm"
              tint={0.55}
            >
              <GlassButtonGroupItem onClick={handleExportConfig}>
                <Download size={14} />
                <span>{t('settings.exportConfiguration')}</span>
              </GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem onClick={() => fileInputRef.current?.click()}>
                <Upload size={14} />
                <span>{t('settings.importConfiguration')}</span>
              </GlassButtonGroupItem>
            </GlassButtonGroup>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(ev) => {
                void handleImportFile(ev.target.files?.[0])
                ev.target.value = ''
              }}
            />
            {importError && <div className="gn-meta text-[var(--vermilion)]">{importError}</div>}
          </div>
        </SettingRow>

        <SettingRow
          anchor="diagnostics-fullbackup"
          label={t('settings.fullWorkbenchBackupAndRecovery')}
          description={t('settings.packageSettingsWorkbenchFollowsAnd')}
        >
          <div className="flex flex-col items-end gap-2">
            {!confirmFullRestore ? (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  disabled={backupBusy !== null}
                  icon={<Download size={14} />}
                  onClick={() => {
                    const backupApi = getPlatformAdapter().desktop?.backup
                    if (!backupApi) {
                      onToast(t('settings.fullWorkbenchBackupIsOnly'), 'warning')
                      return
                    }
                    setFullBackupError(null)
                    setBackupBusy('export')
                    void backupApi
                      .exportFile()
                      .then((res) => {
                        if (res.canceled) return
                        if (!res.ok) {
                          setFullBackupError(res.error ?? t('settings.failedToExportFullBackup'))
                          return
                        }
                        if (res.skippedDocs) onToast(t('r43.backup.docsSkipped', { count: res.skippedDocs }), 'warning')
                        else onToast(t('settings.theFullWorkbenchBackupHas'), 'success')
                      })
                      .catch(() => {
                        setFullBackupError(t('settings.anExceptionOccurredWhileExporting'))
                      })
                      .finally(() => {
                        setBackupBusy(null)
                      })
                  }}
                >
                  {backupBusy === 'export' ? t('settings.exporting') : t('settings.exportFullWorkbenchBackup')}
                </EditorialButton>

                <EditorialButton
                  variant="secondary"
                  size="sm"
                  disabled={backupBusy !== null}
                  icon={<Upload size={14} />}
                  onClick={() => {
                    setFullBackupError(null)
                    setConfirmFullRestore(true)
                  }}
                >{t('settings.restoreFromFullBackup')}</EditorialButton>
              </div>
            ) : (
              <div className="flex flex-col items-end gap-1.5">
                <span className="gn-meta text-right text-[var(--ink-muted)]">{t('settings.theVerificationBackupWillBe')}</span>
                <div className="flex items-center gap-2">
                  <EditorialButton
                    variant="danger"
                    size="sm"
                    disabled={backupBusy !== null}
                    onClick={() => {
                      const backupApi = getPlatformAdapter().desktop?.backup
                      if (!backupApi) {
                        setConfirmFullRestore(false)
                        onToast(t('settings.fullWorkbenchRecoveryIsOnly'), 'warning')
                        return
                      }
                      setFullBackupError(null)
                      setBackupBusy('import')
                      void backupApi
                        .importFile()
                        .then((res) => {
                          setConfirmFullRestore(false)
                          if (res.canceled) return
                          if (!res.ok) {
                            setFullBackupError(
                              res.error ??
                                (res.rolledBack
                                  ? t('settings.recoveryFailedAutomaticallyRolledBack')
                                  : t('settings.recoveryFailedCurrentDataIs')),
                            )
                            return
                          }
                          setRestoredResult(res)
                          onToast(typeof res.mobileSubsetRecords === 'number'
                            ? t('settings.mobileBackupSubsetImported', { count: res.mobileSubsetRecords })
                            : t('settings.theFullWorkbenchBackupHas2'), 'success')
                        })
                        .catch(() => {
                          setConfirmFullRestore(false)
                          setFullBackupError(t('settings.anExceptionOccurredWhileRestoring'))
                        })
                        .finally(() => {
                          setBackupBusy(null)
                        })
                    }}
                  >
                    {backupBusy === 'import' ? t('settings.verifyingAndRestoring') : t('settings.confirmSelectionOfBackupFile')}
                  </EditorialButton>
                  <EditorialButton
                    variant="secondary"
                    size="sm"
                    disabled={backupBusy !== null}
                    onClick={() => setConfirmFullRestore(false)}
                  >{t('common.cancel')}</EditorialButton>
                </div>
              </div>
            )}

            {fullBackupError && (
              <div className="gn-meta text-right text-[var(--vermilion)]">{fullBackupError}</div>
            )}

            {restoredResult?.ok && (
              <div className="flex flex-wrap items-center justify-end gap-2 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5">
                <span className="gn-meta text-[var(--accent)]">
                  {typeof restoredResult.mobileSubsetRecords === 'number'
                    ? t('settings.mobileBackupSubsetImported', { count: restoredResult.mobileSubsetRecords })
                    : <>{t('settings.workbenchDataRestoredSubscription')}{' '}{restoredResult.counts?.feeds ?? 0}{' '}{t('settings.researchAndJudgment')}{' '}
                      {restoredResult.counts?.debateRuns ?? 0}{' '}{t('settings.storehouse')}{' '}
                      {restoredResult.counts?.githubTrackedRepos ?? 0}{' '}{t('settings.read')}{' '}
                      {restoredResult.counts?.readItems ?? 0}）</>}
                </span>
                <EditorialButton
                  variant="primary"
                  size="sm"
                  icon={<RotateCw size={14} />}
                  onClick={() => {
                    const desktop = getPlatformAdapter().desktop
                    if (desktop?.relaunchApp) {
                      void desktop.relaunchApp().then((ok) => {
                        if (!ok) onToast(t('settings.unableToAutomaticallyRestartPlease'), 'error')
                      })
                    } else {
                      window.location.reload()
                    }
                  }}
                >{t('settings.immediatelyReloadTheWorkbench')}</EditorialButton>
              </div>
            )}
          </div>
        </SettingRow>
      </section>
  )
}
