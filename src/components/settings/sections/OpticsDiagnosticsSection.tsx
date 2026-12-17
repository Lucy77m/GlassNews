import { useEffect, useRef, useState } from 'react'
import {
  Copy,
  Database,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  RefreshCw,
  RotateCw,
  ShieldOff,
  Trash2,
  Upload,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassSlideToConfirm,
} from '@/components/liquid-glass'
import type { BackupImportResult, DesktopDiagnosticsMeta, StorageStats } from '@/env'
import type { OfflineMediaStats, SearchIndexStats } from '@/contracts/r8'
import type { LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import { clearTranslationCache, useTranslationState } from '@/lib/translation-store'
import { useAppUpdater } from '@/lib/use-app-updater'
import { getPlatformAdapter, type PlatformStorageBackend } from '@/platform'
import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import {
  clearAllCredentials,
  exportSettingsJson,
  importSettingsJson,
  resetAllSettings,
  updateSettings,
} from '@/settings/store'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'
import { DesktopBehaviorSettings } from './DesktopBehaviorSettings'
import { ReclusterButton } from './sources/ReclusterButton'
import { DbDiagnosticsPanel, LocalSyncPanel } from './r21/R21DiagnosticsPanels'
import { useI18n } from '@/i18n/useI18n'

type OpticsDiagnosticsSectionProps = {
  settings: SettingsV1
  probe: LiquidGlassProbe | null
  storageBackend: PlatformStorageBackend
  credentialCount: number
  onToast: (message: string) => void
  onRefreshBackend?: () => Promise<unknown>
}

export function OpticsDiagnosticsSection({
  settings,
  probe,
  storageBackend,
  credentialCount,
  onToast,
  onRefreshBackend,
}: OpticsDiagnosticsSectionProps) {
  const { t } = useI18n()
  
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [confirmClearKeys, setConfirmClearKeys] = useState(false)
  const [clearingKeys, setClearingKeys] = useState(false)
  const [backupBusy, setBackupBusy] = useState<'export' | 'import' | null>(null)
  const [confirmFullRestore, setConfirmFullRestore] = useState(false)
  const [fullBackupError, setFullBackupError] = useState<string | null>(null)
  const [restoredResult, setRestoredResult] = useState<BackupImportResult | null>(null)
  const translationState = useTranslationState()
  const cachedTranslationCount = Object.keys(translationState.cache.entries).length
  const updater = useAppUpdater()
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null)
  const [pruningStorage, setPruningStorage] = useState(false)
  const [offlineMediaStats, setOfflineMediaStats] = useState<OfflineMediaStats | null>(null)
  const [clearingOfflineMedia, setClearingOfflineMedia] = useState(false)
  const [searchIndexStats, setSearchIndexStats] = useState<SearchIndexStats | null>(null)
  const [rebuildingSearchIndex, setRebuildingSearchIndex] = useState(false)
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
    if (desktop?.storage?.getStats) {
      void desktop.storage.getStats().then((res) => {
        if (active) setStorageStats(res)
      })
    }
    void getPlatformAdapter()
      .offlineMedia.getStats()
      .then((res) => {
        if (active) setOfflineMediaStats(res)
      })
      .catch(() => {})
    void getPlatformAdapter()
      .search.stats()
      .then((res) => {
        if (active) setSearchIndexStats(res)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const handleExportConfig = () => {
    const json = exportSettingsJson()
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `glassnews-settings-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
    onToast(t('settings.configurationFileExportedAllKeys'))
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
      onToast(t('settings.verifiedAndImportedConfiguration'))
    } catch {
      setImportError(t('settings.failedToReadFileCurrent'))
    }
  }

  const handleCopyDiagnostics = async () => {
    const report = {
      app: 'GlassNews',
      version: meta?.appVersion ?? '0.1.0',
      license: 'MIT',
      storageBackend,
      safeStorageAvailable: meta?.safeStorageAvailable ?? false,
      electron: meta?.electronVersion ?? 'browser-preview',
      chrome: meta?.chromeVersion ?? navigator.userAgent,
      platform: meta?.platform ?? navigator.platform,
      liquidGlass: probe ?? 'unavailable',
      typography: {
        fontScale: settings.appearance.fontScale,
        density: settings.appearance.density,
        motion: settings.motion.mode,
      },
    }
    await navigator.clipboard?.writeText(JSON.stringify(report, null, 2))
    onToast(t('settings.diagnosticInformationCopiedToClipboard'))
  }

  return (
    <div className="space-y-7">
      <DesktopBehaviorSettings settings={settings} onToast={onToast} />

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

      <section aria-label={t('settings.localStorageAndRetention')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.localStorageAndRetention')}</h2>

        <SettingRow
          label={t('settings.newsAndCacheRetentionPeriod')}
          description={t('settings.expiredCommonHotspotsTextCaches')}
          modified={settings.storage.retentionDays !== DEFAULT_SETTINGS.storage.retentionDays}
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              storage: { ...prev.storage, retentionDays: DEFAULT_SETTINGS.storage.retentionDays },
            }))
          }
        >
          <SegmentedControl
            ariaLabel={t('settings.newsAndCacheRetentionPeriod')}
            value={String(settings.storage.retentionDays)}
            onChange={(next) => {
              const parsed = Number(next) as 0 | 7 | 14 | 30 | 90
              updateSettings((prev) => ({
                ...prev,
                storage: { ...prev.storage, retentionDays: parsed },
              }))
            }}
            options={[
              { value: '7', label: t('common.7Days') },
              { value: '14', label: t('settings.14Days') },
              { value: '30', label: t('common.30Days') },
              { value: '90', label: t('settings.90Days') },
              { value: '0', label: t('settings.permanent') },
            ]}
          />
        </SettingRow>

        {!!storageStats?.pendingDocs && <p role="status">{t('settings.searchDocumentToBeUpdated')}{' '}{storageStats.pendingDocs}{' '}{t('settings.barTryAgainNextTime')}</p>}
        {storageStats?.conflicts?.map(item=><div key={item.legacy}>
          <p>{t('settings.oldQuickArrest')}{item.title}{t('settings.notAutomaticallyMergedTheOriginal')}</p>
          {item.candidates.map(c=><button key={c.id} type="button" onClick={()=>{
            if(window.confirm(t('settings.linkedTo')+c.title+t('settings.andReloadTheWorkbench')))
              void getPlatformAdapter().desktop?.storage?.resolveTopic?.(item.legacy,c.id).catch(()=>window.alert(t('settings.associationConflictOriginalHasBeen')))
          }}>{t('settings.associatedTo')}{' '}{c.title} · {c.id}</button>)}
        </div>)}
        <SettingRow
          label={t('settings.localDataOccupationAndMaintenance')}
          description={
            storageStats
              ? t('settings.currentTotalMbDatabaseMb', { v0: (storageStats.totalBytes / (1024 * 1024)).toFixed(2), v1: (storageStats.dbBytes / (1024 * 1024)).toFixed(2), sources: storageStats.counts.sources, topics: storageStats.counts.topics, articleCache: storageStats.counts.articleCache, readItems: storageStats.counts.readItems })
              : t('settings.checkTheLocalDatabaseUsage')
          }
        >
          <div className="flex flex-wrap items-center justify-end gap-2">
            <EditorialButton
              variant="secondary"
              size="sm"
              disabled={pruningStorage}
              icon={<Database size={13} />}
              onClick={() => {
                const storageApi = getPlatformAdapter().desktop?.storage
                if (!storageApi) {
                  onToast(t('settings.theCurrentOperatingEnvironmentDoes'))
                  return
                }
                setPruningStorage(true)
                void storageApi
                  .pruneNow(settings.storage.retentionDays)
                  .then(({ prune, stats }) => {
                    setStorageStats(stats)
                    const totalDeleted =
                      prune.deletedSources +
                      prune.deletedTopics +
                      prune.deletedArticleCache +
                      prune.deletedGithubCache +
                      prune.deletedReadItems
                    onToast(
                      totalDeleted > 0
                        ? t('settings.cleanedExpiredRecordsAndOrganized', { totalDeleted })
                        : t('settings.theDatabaseHasBeenSorted'),
                    )
                  })
                  .catch(() => {
                    onToast(t('settings.failedToOrganizeTheDatabase'))
                  })
                  .finally(() => {
                    setPruningStorage(false)
                  })
              }}
            >
              {pruningStorage ? t('settings.organizing') : t('settings.cleanAndOrganizeYourDatabase')}
            </EditorialButton>

            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<FolderOpen size={13} />}
              onClick={() => {
                const desktop = getPlatformAdapter().desktop
                if (!desktop?.openUserDataDir) return
                void desktop.openUserDataDir()
              }}
            >{t('settings.openLocalDataDirectory')}</EditorialButton>

            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<FileText size={13} />}
              onClick={() => {
                const desktop = getPlatformAdapter().desktop
                if (!desktop?.openLogsDir) return
                void desktop.openLogsDir()
              }}
            >{t('settings.openLogDirectory')}</EditorialButton>
          </div>
        </SettingRow>

        <SettingRow
          label={t('settings.maximumOfflineImageSpace')}
          description={t('settings.offlineSnapshotsOfCollectedArticles')}
          modified={
            settings.storage.offlineMediaLimitMb !== DEFAULT_SETTINGS.storage.offlineMediaLimitMb
          }
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              storage: {
                ...prev.storage,
                offlineMediaLimitMb: DEFAULT_SETTINGS.storage.offlineMediaLimitMb,
              },
            }))
          }
        >
          <SegmentedControl
            ariaLabel={t('settings.maximumOfflineImageSpace')}
            value={String(settings.storage.offlineMediaLimitMb)}
            onChange={(next) => {
              const parsed = Number(next) as 100 | 200 | 500
              updateSettings((prev) => ({
                ...prev,
                storage: { ...prev.storage, offlineMediaLimitMb: parsed },
              }))
            }}
            options={[
              { value: '100', label: '100 MB' },
              { value: '200', label: '200 MB' },
              { value: '500', label: '500 MB' },
            ]}
          />
        </SettingRow>

        <SettingRow
          label={t('settings.offlineSnapshotImageCaching')}
          description={
            offlineMediaStats
              ? t('settings.imagesHaveBeenCachedOccupying', { fileCount: offlineMediaStats.fileCount, v1: (offlineMediaStats.totalBytes / (1024 * 1024)).toFixed(2), offlineMediaLimitMb: settings.storage.offlineMediaLimitMb, pinnedArticleCount: offlineMediaStats.pinnedArticleCount })
              : t('settings.checkTheLocalOfflineImage')
          }
        >
          <EditorialButton
            variant="secondary"
            size="sm"
            disabled={clearingOfflineMedia || (offlineMediaStats?.fileCount ?? 0) === 0}
            icon={<Trash2 size={13} />}
            onClick={() => {
              setClearingOfflineMedia(true)
              void getPlatformAdapter()
                .offlineMedia.clear()
                .then(({ deletedFiles, freedBytes, stats }) => {
                  setOfflineMediaStats(stats)
                  onToast(
                    deletedFiles > 0
                      ? t('settings.cleanedOfflinePicturesReleasedMb', { deletedFiles, v1: (freedBytes / (1024 * 1024)).toFixed(2) })
                      : t('settings.thereIsCurrentlyNoOffline'),
                  )
                })
                .catch(() => {
                  onToast(t('settings.failedToCleanUpOffline'))
                })
                .finally(() => {
                  setClearingOfflineMedia(false)
                })
            }}
          >
            {clearingOfflineMedia ? t('settings.cleaningUp') : t('settings.cleanUpOfflineImages')}
          </EditorialButton>
        </SettingRow>

        <SettingRow label={t('settings.localHotspotRecalculation')} description={t('settings.reorganizeRecentHotTopicsAccording')}>
          <ReclusterButton sensitivity={settings.sources.clusterSensitivity} onRefresh={onRefreshBackend} onToast={onToast} />
        </SettingRow>
        <SettingRow
          label={t('settings.localFullTextSearchIndex')}
          description={
            searchIndexStats
              ? t('settings.indexedRecordsHotspotSourceText', { totalDocs: searchIndexStats.totalDocs, topic: searchIndexStats.byKind.topic, source: searchIndexStats.byKind.source, article: searchIndexStats.byKind.article, saved: searchIndexStats.byKind.saved, highlight: searchIndexStats.byKind.highlight, github: searchIndexStats.byKind.github, debate: searchIndexStats.byKind.debate })
              : t('settings.checkTheNumberOfSqlite')
          }
        >
          <EditorialButton
            variant="secondary"
            size="sm"
            disabled={rebuildingSearchIndex}
            icon={<RefreshCw size={13} />}
            onClick={() => {
              setRebuildingSearchIndex(true)
              void getPlatformAdapter()
                .search.rebuild()
                .then((stats) => {
                  setSearchIndexStats(stats)
                  onToast(t('settings.theSearchIndexHasBeen', { totalDocs: stats.totalDocs }))
                })
                .catch(() => {
                  onToast(t('settings.rebuildingTheSearchIndexFailed'))
                })
                .finally(() => {
                  setRebuildingSearchIndex(false)
                })
            }}
          >
            {rebuildingSearchIndex ? t('settings.rebuilding') : t('settings.rebuildSearchIndex')}
          </EditorialButton>
        </SettingRow>
      </section>

      <section aria-label={t('settings.animationAndDisplayEffects')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.animationAndDisplayEffects')}</h2>

        <SettingRow
          label={t('settings.reduceInterfaceAnimation')}
          description={t('settings.turnOffDisplacementAndScale')}
          modified={settings.motion.mode !== DEFAULT_SETTINGS.motion.mode}
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              motion: { mode: DEFAULT_SETTINGS.motion.mode },
            }))
          }
        >
          <SegmentedControl
            ariaLabel={t('settings.reduceInterfaceAnimation')}
            value={settings.motion.mode}
            onChange={(mode) =>
              updateSettings((prev) => ({
                ...prev,
                motion: { mode },
              }))
            }
            options={[
              { value: 'system', label: t('language.system') },
              { value: 'off', label: t('settings.forcedWeakening') },
            ]}
          />
        </SettingRow>
      </section>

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
                <Download size={13} />
                <span>{t('settings.exportConfiguration')}</span>
              </GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem onClick={() => fileInputRef.current?.click()}>
                <Upload size={13} />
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
                  icon={<Download size={13} />}
                  onClick={() => {
                    const backupApi = getPlatformAdapter().desktop?.backup
                    if (!backupApi) {
                      onToast(t('settings.fullWorkbenchBackupIsOnly'))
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
                        onToast(t('settings.theFullWorkbenchBackupHas'))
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
                  icon={<Upload size={13} />}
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
                        onToast(t('settings.fullWorkbenchRecoveryIsOnly'))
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
                          onToast(t('settings.theFullWorkbenchBackupHas2'))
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
                <span className="gn-meta text-[var(--accent)]">{t('settings.workbenchDataRestoredSubscription')}{' '}{restoredResult.counts?.feeds ?? 0}{' '}{t('settings.researchAndJudgment')}{' '}
                  {restoredResult.counts?.debateRuns ?? 0}{' '}{t('settings.storehouse')}{' '}
                  {restoredResult.counts?.githubTrackedRepos ?? 0}{' '}{t('settings.read')}{' '}
                  {restoredResult.counts?.readItems ?? 0}）
                </span>
                <EditorialButton
                  variant="primary"
                  size="sm"
                  icon={<RotateCw size={13} />}
                  onClick={() => {
                    const desktop = getPlatformAdapter().desktop
                    if (desktop?.relaunchApp) {
                      void desktop.relaunchApp().then((ok) => {
                        if (!ok) onToast(t('settings.unableToAutomaticallyRestartPlease'))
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

      <section aria-label={t('settings.operatingEnvironmentAndDiagnostics')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.operatingEnvironmentAndDiagnostics')}</h2>

        <SettingRow
          label={t('settings.glassnewsVMitOpenSource', { v0: meta?.appVersion ?? '0.1.0' })}
          description={t('settings.storageMethod', { v0: storageBackend === 'electron-ipc'
              ? t('settings.nativeConfigurationIsEnabled', { v0: meta?.safeStorageAvailable ? t('settings.systemKeychainEncryptionAvailable') : t('settings.systemKeychainEncryptionIsNot') })
              : t('settings.browserPreviewStorage') })}
        >
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Copy size={13} />}
            onClick={() => void handleCopyDiagnostics()}
          >{t('settings.copyDiagnosticInformation')}</EditorialButton>
        </SettingRow>

        <SettingRow
          label={t('settings.localTranslationCacheCurrentlyItems', { cachedTranslationCount })}
          description={t('settings.translatedForeignLanguageNewsItems')}
        >
          <EditorialButton
            variant="secondary"
            size="sm"
            disabled={cachedTranslationCount === 0}
            icon={<Trash2 size={13} />}
            onClick={() => {
              void clearTranslationCache().then(() => {
                onToast(t('settings.localTranslationCacheCleared'))
              })
            }}
          >{t('settings.clearTranslationCache')}</EditorialButton>
        </SettingRow>
      </section>

      <section aria-label={t('settings.dangerousOperationsAndReset')}>
        <h2 className="gn-caption border-b border-[var(--vermilion-border)] pb-1.5 font-semibold text-[var(--vermilion)]">{t('settings.resetAndKeyCleanup')}</h2>

        <div>
          <SettingRow
            label={t('settings.clearAllSavedKeys')}
            description={unlistedVault
              ? t('settings.keyFileDetectedButFailed')
              : t('settings.groupKeysHaveBeenRead', { credentialCount })}
          >
            {!confirmClearKeys ? (
              <EditorialButton
                variant="danger"
                size="sm"
                disabled={credentialCount === 0 && !unlistedVault}
                icon={<ShieldOff size={13} />}
                onClick={() => setConfirmClearKeys(true)}
              >{t('settings.clearAllKeys')}</EditorialButton>
            ) : (
              <div className="flex items-center gap-2">
                <EditorialButton
                  variant="danger"
                  size="sm"
                  disabled={clearingKeys}
                  onClick={async () => {
                    setClearingKeys(true)
                    try {
                      await clearAllCredentials()
                      setMeta((prev) => prev && { ...prev, credentialVaultPresent: false })
                      onToast(t('settings.allSavedKeysCleared'))
                    } catch {
                      onToast(t('settings.clearingFailedPleaseCheckThe2'))
                    } finally {
                      setClearingKeys(false)
                      setConfirmClearKeys(false)
                    }
                  }}
                >
                  {clearingKeys ? t('settings.clearing') : t('settings.confirmPermanentErasure')}
                </EditorialButton>
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  disabled={clearingKeys}
                  onClick={() => setConfirmClearKeys(false)}
                >{t('common.cancel')}</EditorialButton>
              </div>
            )}
          </SettingRow>

          <SettingRow
            label={t('settings.restoreAllDefaultSettings')}
            description={t('settings.restoreAllAppearanceReadingExport')}
          >
            <div className="w-[270px] max-w-full">
              <GlassSlideToConfirm
                size="sm"
                fillClassName="bg-[var(--vermilion)] text-[var(--surface)]"
                pendingLabel={t('settings.restoring')}
                successLabel={t('settings.restoredToDefault')}
                resetAfter={1200}
                onConfirm={async () => {
                  await resetAllSettings()
                  onToast(t('settings.allDefaultSettingsRestoredLocal'))
                }}
              >{t('settings.slideToConfirmRestoreAll')}</GlassSlideToConfirm>
            </div>
          </SettingRow>
        </div>
      </section>
      <LocalSyncPanel />
      <DbDiagnosticsPanel />
    </div>
  )
}
