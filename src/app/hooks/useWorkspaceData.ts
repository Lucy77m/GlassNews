import { saveGeneratedFile } from '@/platform/save-generated-file'
import { useI18n } from '@/i18n/useI18n'
import { buildChannelDirectory, resolveActiveChannel, type ChannelDirectoryModel } from '@/lib/channel-directory'
import { useCallback, useMemo } from 'react'
import { showToast } from '@/lib/toast-store'
import { resolveModelSlotReadiness } from '@/core/model-slot-pure'
import { resetWorkspaceStore } from '@/lib/workspace-store'
import { getPlatformAdapter } from '@/platform'
import { formatAcceleratorForDisplay } from '@/settings/defaults'
import { useBackendSync } from './useBackendSync'
import { useWorkspaceTopicProjection } from './useWorkspaceTopicProjection'
import type { WorkspaceBase } from './workspace-base'

/** Everything the views read: synced stories, the filtered list, channels, model readiness and recovery. */
export function useWorkspaceData({ isCaptureWindow, desktop, store, overlays, nav }: Pick<WorkspaceBase, 'isCaptureWindow' | 'desktop' | 'store' | 'overlays' | 'nav'>) {
  const { t } = useI18n()
  const { settings, credentials } = desktop
  const { workspace, persistence } = store
  const { topicEditor } = overlays
  const { view, channelTarget, customTopics, domainFilter, selectedClusterId } = nav

  const {
    directoryFeeds, syncingChannelKey, backendClusters, clustersRevision, backendSyncStatuses, adapterStatuses, backendSyncing, syncProgress, syncingAdapterId, lastSyncedAt, hasMoreClusters, loadMoreBackendClusters, ensureBackendCluster, refreshBackendState, syncAllSources, handleSwitchNetworkMode, syncSingleAdapter, refreshChannel, syncConfiguredFeeds, syncFolderFeeds,
  } = useBackendSync({ settings, isCaptureWindow, view })

  const { topicVisibility, effectiveClusters, categoryExclusions, keywordFiltered, customTopicIndex, customTopicMatches,
    includeBroadAi, filteredClusters, activeCluster, categoryCounts } = useWorkspaceTopicProjection({
    backendClusters, workspace, hasTopicEditor: Boolean(topicEditor), isCaptureWindow, view,
    settings, t, customTopics, domainFilter, selectedClusterId,
  })

  const resolveEffectiveCluster = useCallback(
    (id: string) => effectiveClusters.find((item) => item.id === id) ?? null,
    [effectiveClusters],
  )

  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const captureShortcutLabel = formatAcceleratorForDisplay(
    settings.shortcuts.globalCapture,
    isMac,
  )

  const hasConfiguredAiProvider = useMemo(
    () =>
      settings.byok.providers.some(
        (provider) =>
          provider.enabled &&
          (provider.kind === 'ollama' || Boolean(credentials[provider.id]?.configured)),
      ),
    [credentials, settings.byok.providers],
  )

  const debateSlotReadiness = useMemo(
    () => resolveModelSlotReadiness(settings.byok, credentials, 'fastDebateModel'),
    [credentials, settings.byok],
  )
  const debateModelReady = debateSlotReadiness.ready
  const debateModelBlockedReason = debateSlotReadiness.ready ? undefined : debateSlotReadiness.reason

  const translationEngineReady = useMemo(() => {
    if (settings.translation.engine === 'free-direct') {
      return true
    }
    if (settings.translation.engine === 'deepl') {
      return Boolean(credentials.deepl?.configured)
    }
    const slot = settings.byok.slots.translateModel
    const provider =
      settings.byok.providers.find((p) => p.id === slot.providerId) ?? settings.byok.providers[0]
    if (!provider || !provider.enabled) return false
    return provider.kind === 'ollama' || Boolean(credentials[provider.id]?.configured)
  }, [credentials, settings])

  const handleExportRecoveryReport = useCallback(async () => {
    const report = [
      t('common.glassnewsWorkbenchRecoveryDiagnosticReport'),
      t('common.generationTime', { v0: new Date().toISOString() }),
      t('common.runtime', { runtime: getPlatformAdapter().runtime }),
      t('common.storageBackend', { storageBackend: getPlatformAdapter().storageBackend }),
      '',
      t('common.readError'),
      persistence.recovery ?? t('common.unknownError'),
      '',
      t('common.noteTheOriginalArchiveFile'),
    ].join('\n')
    try {
      const filename = `glassnews-recovery-${Date.now()}.txt`
      const result = await saveGeneratedFile(filename, report)
      if (result === 'canceled') return
      if (result === 'failed') return showToast(t('common.exportFailedPleaseManuallyRecord'), 'error')
      showToast(t('common.recoveryDiagnosticReportExported'), 'success')
    } catch {
      showToast(t('common.exportFailedPleaseManuallyRecord'), 'error')
    }
  }, [persistence.recovery, t])

  const handleBackupAndReset = useCallback(() => {
    void resetWorkspaceStore([], [])
      .then(() => window.location.reload())
      .catch(() => showToast(t('common.resetFailedOriginalArchiveIs'), 'error'))
  }, [t])

  const activeClusterHasBilingual = Boolean(
    activeCluster && activeCluster.cnStances.length > 0 && activeCluster.enStances.length > 0,
  )

  const channelDirectory: ChannelDirectoryModel = useMemo(
    () => view === 'channels'
      ? buildChannelDirectory(settings, adapterStatuses, directoryFeeds)
      : { groups: [], entries: [], pinned: [], customSubscriptions: [] },
    [view, settings, adapterStatuses, directoryFeeds],
  )
  const activeChannel = resolveActiveChannel(channelDirectory, channelTarget)

  return {
    directoryFeeds, syncingChannelKey, backendClusters, clustersRevision, backendSyncStatuses, adapterStatuses,
    backendSyncing, syncProgress, syncingAdapterId, lastSyncedAt, hasMoreClusters, loadMoreBackendClusters,
    ensureBackendCluster, refreshBackendState, syncAllSources, handleSwitchNetworkMode, syncSingleAdapter,
    refreshChannel, syncConfiguredFeeds, syncFolderFeeds, topicVisibility, effectiveClusters, categoryExclusions, keywordFiltered,
    customTopicIndex, customTopicMatches, includeBroadAi, filteredClusters, activeCluster, categoryCounts,
    resolveEffectiveCluster, captureShortcutLabel, hasConfiguredAiProvider, debateModelReady, debateModelBlockedReason,
    translationEngineReady, handleExportRecoveryReport, handleBackupAndReset, activeClusterHasBilingual,
    channelDirectory, activeChannel,
  }
}
