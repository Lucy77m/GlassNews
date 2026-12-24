import { useEffect, useState } from 'react'
import { Database, FileText, FolderOpen, RefreshCw, Trash2 } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import { StateLine } from '@/components/common/PaneState'
import { requestConfirm } from '@/lib/confirm-store'
import type { I18nKey } from '@/i18n'
import type { StorageStats } from '@/env'
import type { OfflineMediaStats, SearchIndexStats } from '@/contracts/r8'
import { getPlatformAdapter } from '@/platform'
import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import { SegmentedControl } from '../../controls/SegmentedControl'
import { SettingRow } from '../../SettingRow'
import { inSafeMode, stability } from '@/platform/stability'
import { StabilitySettings } from './HealthPanel'
import { ReclusterButton } from '../sources/ReclusterButton'

export function StorageMaintenanceSection({
  settings,
  onToast,
  onRefreshBackend,
}: {
  settings: SettingsV1
  onToast: ToastFn
  onRefreshBackend?: () => Promise<unknown>
}) {
  const { t } = useI18n()
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null)
  const [pruningStorage, setPruningStorage] = useState(false)
  const [offlineMediaStats, setOfflineMediaStats] = useState<OfflineMediaStats | null>(null)
  const [clearingOfflineMedia, setClearingOfflineMedia] = useState(false)
  const [searchIndexStats, setSearchIndexStats] = useState<SearchIndexStats | null>(null)
  const [rebuildingSearchIndex, setRebuildingSearchIndex] = useState(false)
  const [statsFailed, setStatsFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    const adapter = getPlatformAdapter()
    void Promise.allSettled([
      adapter.desktop?.storage?.getStats?.().then((res) => { if (active) setStorageStats(res) }),
      adapter.offlineMedia.getStats().then((res) => { if (active) setOfflineMediaStats(res) }),
      adapter.search.stats().then((res) => { if (active) setSearchIndexStats(res) }),
    ]).then((results) => { if (active) setStatsFailed(results.some(({ status }) => status === 'rejected')) })
    return () => {
      active = false
    }
  }, [attempt])

  const linkCapture = async (legacy: string, name: string, topic: { id: string; title: string }) => {
    if (!await requestConfirm({
      title: t('r31.confirm.linkCaptureTitle', { name, topic: topic.title }), body: t('r31.confirm.linkCaptureBody'),
      confirmLabel: t('r31.confirm.linkCapture'),
    })) return
    try {
      await getPlatformAdapter().desktop?.storage?.resolveTopic?.(legacy, topic.id)
    } catch {
      onToast(t('settings.associationConflictOriginalHasBeen'), 'error')
    }
  }

  /** Names what expires before anything is deleted; tidying alone needs no question. */
  const confirmCleanup = async (days: number) => {
    if (!stability || days <= 0) return true
    const { rows, bytes } = await stability.preview(days)
    const expired = Object.entries(rows).filter(([, count]) => count).map(([key, count]) => `${t(`r24.${key}` as I18nKey)} ${count}`)
    return expired.length === 0 || requestConfirm({
      title: t('r31.confirm.cleanTitle', { days }),
      body: t('r31.confirm.cleanBody', { items: expired.join(' · '), size: (bytes / (1024 * 1024)).toFixed(2) }),
      confirmLabel: t('r24.clean'), danger: true,
    })
  }

  return (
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

        <StabilitySettings settings={settings}/>
        {statsFailed && (
          <StateLine kind="error" title={t('r31.storage.statsFailed')}
            action={<EditorialButton onClick={() => setAttempt((value) => value + 1)}>{t('common.retry')}</EditorialButton>}>
            {t('r31.state.localReadHint')}
          </StateLine>
        )}
        {!!storageStats?.pendingDocs && <p role="status" className="gn-meta py-2 text-[var(--ink-muted)]">{t('settings.searchDocumentToBeUpdated')}{' '}{storageStats.pendingDocs}{' '}{t('settings.barTryAgainNextTime')}</p>}
        {storageStats?.conflicts?.map((item) => (
          <div key={item.legacy} className="space-y-2 border-b border-[var(--rule)] py-3">
            <p className="gn-ui text-[var(--ink)]">{t('settings.oldQuickArrest')}{item.title}{t('settings.notAutomaticallyMergedTheOriginal')}</p>
            <div className="flex flex-wrap gap-2">
              {item.candidates.map((topic) => (
                <EditorialButton key={topic.id} title={topic.id} onClick={() => void linkCapture(item.legacy, item.title, topic)}>{t('settings.associatedTo')}{' '}{topic.title}</EditorialButton>
              ))}
            </div>
          </div>
        ))}
        <SettingRow
          anchor="diagnostics-db"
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
              disabled={pruningStorage || inSafeMode}
              icon={<Database size={14} />}
              onClick={() => {
                const storageApi = getPlatformAdapter().desktop?.storage
                if (!storageApi) {
                  onToast(t('settings.theCurrentOperatingEnvironmentDoes'), 'warning')
                  return
                }
                setPruningStorage(true)
                const days = settings.storage.retentionDays
                const cleanup = async () => await confirmCleanup(days) ? storageApi.pruneNow(days) : undefined
                void cleanup()
                  .then(result => {
                    if (!result) return
                    const {prune,stats}=result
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
                        : t('settings.theDatabaseHasBeenSorted'), 'success',
                    )
                  })
                  .catch(() => {
                    onToast(t('settings.failedToOrganizeTheDatabase'), 'error')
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
              icon={<FolderOpen size={14} />}
              onClick={() => {
                const desktop = getPlatformAdapter().desktop
                if (!desktop?.openUserDataDir) return
                void desktop.openUserDataDir()
              }}
            >{t('settings.openLocalDataDirectory')}</EditorialButton>

            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<FileText size={14} />}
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
            icon={<Trash2 size={14} />}
            onClick={() => {
              setClearingOfflineMedia(true)
              void getPlatformAdapter()
                .offlineMedia.clear()
                .then(({ deletedFiles, freedBytes, stats }) => {
                  setOfflineMediaStats(stats)
                  onToast(
                    deletedFiles > 0
                      ? t('settings.cleanedOfflinePicturesReleasedMb', { deletedFiles, v1: (freedBytes / (1024 * 1024)).toFixed(2) })
                      : t('settings.thereIsCurrentlyNoOffline'), 'success',
                  )
                })
                .catch(() => {
                  onToast(t('settings.failedToCleanUpOffline'), 'error')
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
            icon={<RefreshCw size={14} />}
            onClick={() => {
              setRebuildingSearchIndex(true)
              void getPlatformAdapter()
                .search.rebuild()
                .then((stats) => {
                  setSearchIndexStats(stats)
                  onToast(t('settings.theSearchIndexHasBeen', { totalDocs: stats.totalDocs }), 'success')
                })
                .catch(() => {
                  onToast(t('settings.rebuildingTheSearchIndexFailed'), 'error')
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
  )
}
