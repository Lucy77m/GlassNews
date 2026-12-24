import { useEffect, useState } from 'react'
import { Database, FileText, FolderOpen, RefreshCw, Trash2 } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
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

  useEffect(() => {
    let active = true
    const desktop = getPlatformAdapter().desktop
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
        {!!storageStats?.pendingDocs && <p role="status">{t('settings.searchDocumentToBeUpdated')}{' '}{storageStats.pendingDocs}{' '}{t('settings.barTryAgainNextTime')}</p>}
        {storageStats?.conflicts?.map(item=><div key={item.legacy}>
          <p>{t('settings.oldQuickArrest')}{item.title}{t('settings.notAutomaticallyMergedTheOriginal')}</p>
          {item.candidates.map(c=><button key={c.id} type="button" onClick={()=>{
            if(window.confirm(t('settings.linkedTo')+c.title+t('settings.andReloadTheWorkbench')))
              void getPlatformAdapter().desktop?.storage?.resolveTopic?.(item.legacy,c.id).catch(()=>window.alert(t('settings.associationConflictOriginalHasBeen')))
          }}>{t('settings.associatedTo')}{' '}{c.title} · {c.id}</button>)}
        </div>)}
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
              icon={<Database size={13} />}
              onClick={() => {
                const storageApi = getPlatformAdapter().desktop?.storage
                if (!storageApi) {
                  onToast(t('settings.theCurrentOperatingEnvironmentDoes'), 'warning')
                  return
                }
                setPruningStorage(true)
                const days = settings.storage.retentionDays
                const cleanup = async () => {
                  if (stability && days > 0) {
                    const {rows,bytes} = await stability.preview(days)
                    const summary = Object.entries(rows).filter(([,n])=>n).map(([key,n])=>t(`r24.${key}` as import('@/i18n').I18nKey)+' '+n)
                    if (!window.confirm([t('r24.clean'), ...summary, t('r24.estimate')+' '+bytes+' B'].join('\n'))) return
                  }
                  return storageApi.pruneNow(days)
                }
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
            icon={<RefreshCw size={13} />}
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
