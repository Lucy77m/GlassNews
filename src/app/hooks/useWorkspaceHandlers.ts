import { useCallback, useEffect, useRef } from 'react'
import { showToast } from '@/lib/toast-store'
import type { CaptureSubmitPayload } from '@/components/modals/capture-types'
import type { Platform, PredictionCapsule, SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { TopicTracking, TopicTrackingStatus } from '@/contracts/workspace'
import { formatLocalDateKey, isReminderMuted } from '@/lib/review-queue'
import { requestPulseTopicReading } from '@/lib/pulse-view-intent'
import { translateUnits } from '@/lib/translation-store'
import { captureMaterialToWorkspace, markSavedArticleRead, resumeWorkspaceCapsule, saveManualTopicSnapshot, setTopicTrackingStatus, snoozeWorkspaceCapsule, toggleSavedArticle, toggleTopicPinnedState, updateSavedArticleMeta } from '@/lib/workspace-actions'
import { applyCapsuleVerification, type VerificationPayload } from '@/lib/workspace-filters'
import { flushWorkspace, getDueReviewCapsules, updateWorkspace, useWorkspace } from '@/lib/workspace-store'
import type { SavedMetaResult } from '@/lib/saved-article-limits'
import { getPlatformAdapter } from '@/platform'
import { updateSessionMemory, updateSettings, useDesktopSettings } from '@/settings/store'
import type { useShellOverlays } from './useShellOverlays'
import type { useNavigationState } from './useNavigationState'
import type { useBackendSync } from './useBackendSync'
import { useI18n } from '@/i18n/useI18n'

type DesktopSettings = ReturnType<typeof useDesktopSettings>['settings']

export function useWorkspaceHandlers({ isCaptureWindow, settings, hydrated, workspace, workspaceHydrated, setAiDeskTab, setDomainFilter, domainFilter, setSelectedClusterId, setQuickCaptureOpen, backendClusters, refreshBackendState, ensureBackendCluster, activeCluster, effectiveTrackings, resolveEffectiveCluster, navigateView, openTranslationSettings }: {
  isCaptureWindow: boolean
  settings: DesktopSettings
  hydrated: boolean
  workspace: ReturnType<typeof useWorkspace>['workspace']
  workspaceHydrated: boolean
  setAiDeskTab: ReturnType<typeof useNavigationState>['setAiDeskTab']
  setDomainFilter: ReturnType<typeof useNavigationState>['setDomainFilter']
  domainFilter: ReturnType<typeof useNavigationState>['domainFilter']
  setSelectedClusterId: ReturnType<typeof useNavigationState>['setSelectedClusterId']
  setQuickCaptureOpen: ReturnType<typeof useShellOverlays>['setQuickCaptureOpen']
  backendClusters: TopicCluster[]
  refreshBackendState: ReturnType<typeof useBackendSync>['refreshBackendState']
  ensureBackendCluster: ReturnType<typeof useBackendSync>['ensureBackendCluster']
  activeCluster: TopicCluster | null
  effectiveTrackings: Record<string, TopicTracking>
  resolveEffectiveCluster: (id: string) => TopicCluster | null
  navigateView: ReturnType<typeof useNavigationState>['navigateView']
  openTranslationSettings: () => void
}) {
  const { t } = useI18n()
  
  const startupNotifiedRef = useRef(false)
  const saveCapsule = (capsule: Omit<PredictionCapsule, 'id' | 'status' | 'createdAt'>) => {
    if (
      workspace.capsules.some(
        (item) => item.clusterId === capsule.clusterId && item.claim === capsule.claim,
      )
    ) {
      showToast(t('common.thisPredictionIsAlreadyIn'), 'info')
      return
    }
    const created: PredictionCapsule = {
      ...capsule,
      id: `capsule-${Date.now()}`,
      status: 'pending',
      createdAt: new Date().toISOString(),
    }
    updateWorkspace((current) => ({ ...current, capsules: [created, ...current.capsules] }))
    showToast(t('common.alreadyIncludedInTheForecast'), 'success')
  }

  const handleVerifyCapsule = (id: string, payload: VerificationPayload) => {
    if (!workspace.capsules.some((item) => item.id === id)) return
    updateWorkspace((current) => ({
      ...current,
      capsules: applyCapsuleVerification(current.capsules, id, payload),
    }))
    showToast(t('common.theVerificationResultsHaveBeen'), 'success')
  }

  const handleDeleteCapsule = (id: string) => {
    if (!workspace.capsules.some((item) => item.id === id)) return
    updateWorkspace((current) => ({
      ...current,
      capsules: current.capsules.filter((item) => item.id !== id),
    }))
    showToast(t('common.thePredictionRecordHasBeen'), 'success')
  }

  const handleSnoozeCapsule = (id: string, days: number) => {
    if (!workspace.capsules.some((item) => item.id === id)) return
    updateWorkspace((current) => snoozeWorkspaceCapsule(current, id, days))
    showToast(t('common.theResumptionHasBeenPostponed', { days }), 'success')
  }

  const handleResumeCapsule = (id: string) => {
    if (!workspace.capsules.some((item) => item.id === id)) return
    updateWorkspace((current) => resumeWorkspaceCapsule(current, id))
    showToast(t('common.restoredToPendingVerificationQueue'), 'success')
  }

  const handleMuteReminders7d = () => {
    const mutedUntil = new Date(Date.now() + 7 * 24 * 3_600_000).toISOString()
    updateSettings((prev) => ({
      ...prev,
      reminders: { ...prev.reminders, mutedUntil },
    }))
    showToast(t('common.expirationRemindersPausedFor7'), 'success')
  }

  const handleSetTrackingStatus = useCallback((
    clusterId: string,
    status: TopicTrackingStatus,
    options?: { pauseDays?: number },
  ) => {
    updateWorkspace((current) => setTopicTrackingStatus(current, clusterId, status, options))
    if (status === 'watching') showToast(t('common.alreadySetAsFollowing'), 'success')
    else if (status === 'paused') showToast(t('common.trackingPausedForDays', { v0: options?.pauseDays ?? 3 }), 'success')
    else if (status === 'resolved') showToast(t('common.markedAsProcessed'), 'success')
    else if (status === 'closed') showToast(t('common.theHotspotHasBeenClosed'), 'success')
    else showToast(t('common.unfollowed'), 'success')
  }, [t])

  const handleTogglePin = (clusterId: string) => {
    const nextPinned = !effectiveTrackings[clusterId]?.pinned
    updateWorkspace((current) => toggleTopicPinnedState(current, clusterId))
    showToast(nextPinned ? t('common.markedForFocus') : t('common.emphasisRemoved'), 'success')
  }

  const handleSaveSnapshot = (clusterId: string) => {
    const target = resolveEffectiveCluster(clusterId)
    if (!target) {
      showToast(t('common.topicHasBeenCleared'), 'warning')
      return
    }
    const backendOwned = getPlatformAdapter().runtime === 'electron' && backendClusters.some(cluster => cluster.id === target.id)
    let diffCount = 0
    updateWorkspace((current) => {
      const res = saveManualTopicSnapshot(current, target, undefined, backendOwned ? 'sqlite' : 'workspace')
      diffCount = res.changeCount
      return res.workspace
    })
    showToast(
      diffCount > 0 ? t('common.snapshotSavedWithChangesRecorded', { diffCount }) : t(backendOwned ? 'dossier.savedSuccess' : 'common.hotspotSnapshotSavedNoIndicator'), 'success',
    )
  }

  /** The current offline save of each article. An older one, or one for an article since removed, reports nothing. */
  const offlineRuns = useRef(new Map<string, symbol>())
  const runOfflineSnapshotForArticle = useCallback(
    (source: { url: string; title: string; excerpt?: string; platform?: Platform }) => {
      const run = Symbol(source.url)
      offlineRuns.current.set(source.url, run)
      const finish = (result: { offlineStatus: 'ready' | 'failed'; offlineSavedAt?: string }) => {
        if (offlineRuns.current.get(source.url) !== run) return
        offlineRuns.current.delete(source.url)
        updateWorkspace((current) => updateSavedArticleMeta(current, source.url, result))
      }
      updateWorkspace((current) =>
        updateSavedArticleMeta(current, source.url, { offlineStatus: 'saving' }),
      )
      void getPlatformAdapter()
        .offlineMedia.cacheArticle({
          url: source.url,
          title: source.title,
          fallbackExcerpt: source.excerpt,
        })
        .then((res) => finish({ offlineStatus: res.ok ? 'ready' : 'failed', offlineSavedAt: res.savedAt }))
        .catch(() => finish({ offlineStatus: 'failed' }))
    },
    [],
  )

  const handleToggleSaveArticle = useCallback(
    (source: SourceItem, clusterId?: string) => {
      let savedNow = false
      const accepted = updateWorkspace((current) => {
        const res = toggleSavedArticle(current, source, clusterId)
        savedNow = res.saved
        return res.workspace
      })
      if (!accepted) {
        showToast(t('r43.saved.readOnly'), 'error')
        return
      }
      if (savedNow) {
        runOfflineSnapshotForArticle(source)
        showToast(t('common.alreadyCollectedAndStartedBackground'), 'success')
      } else {
        offlineRuns.current.delete(source.url)
        void getPlatformAdapter().offlineMedia.unpinArticle(source.url).catch(() => {})
        showToast(t('common.movedOutOfFavorites'), 'success')
      }
    },
    [runOfflineSnapshotForArticle, t],
  )

  const handleUpdateSavedArticleMeta = useCallback(
    async (url: string, patch: { tags?: string[]; note?: string }): Promise<SavedMetaResult> => {
      if (!updateWorkspace((current) => updateSavedArticleMeta(current, url, patch))) return 'read-only'
      try {
        await flushWorkspace()
        return 'saved'
      } catch {
        return 'failed'
      }
    },
    [],
  )

  const handleMarkArticleRead = useCallback((url: string) => {
    updateWorkspace((current) => markSavedArticleRead(current, url))
  }, [])

  const handleCaptureSubmit = useCallback(
    async (
      payload: CaptureSubmitPayload,
      saved?: { clusterId: string; source?: SourceItem; createdNew?: boolean },
      options?: { suppressToast?: boolean },
    ) => {
      let targetId = ''
      let capturedSource: SourceItem | undefined
      const createdNew = saved?.createdNew ?? payload.targetMode === 'new'
      const adapter = getPlatformAdapter()
      if (saved?.clusterId) {
        targetId = saved.clusterId
        capturedSource = saved.source
        if (createdNew) updateWorkspace(current => setTopicTrackingStatus(current,targetId,'watching'))
        await refreshBackendState()
        await ensureBackendCluster(targetId)
      } else if (adapter.runtime === 'electron') {
        try {
          const clipTitle = payload.clip?.title?.trim()
          const clipQuote = payload.clip?.quote?.trim()
          const captureTitle = payload.targetMode === 'new'
            ? payload.newTopicHeadline?.trim() || clipTitle
            : clipTitle || payload.newTopicHeadline
          const result = await adapter.backend.capture({
            rawInput: payload.rawInput, targetMode: payload.targetMode,
            title: captureTitle, domainTheme: payload.domainTheme,
            ...(clipQuote ? { excerpt: clipQuote.slice(0, 1200) } : {}),
            clusterId: createdNew ? undefined : payload.clusterId,
          })
          if (!result.ok || !result.cluster) throw new Error(result.error || t('common.quickCatchNotSaved'))
          targetId = result.cluster.id
          capturedSource = result.source
          if (createdNew) updateWorkspace(current => setTopicTrackingStatus(current,targetId,'watching'))
          await refreshBackendState()
          await ensureBackendCluster(targetId)
        } catch (error) {
          const message = error instanceof Error ? error.message : t('common.failedToSaveMaterialPlease')
          if (!options?.suppressToast) showToast(message, 'error')
          throw error instanceof Error ? error : new Error(message)
        }
      } else {
        updateWorkspace(current => {
          const result = captureMaterialToWorkspace(current,backendClusters,payload)
          targetId = result.targetClusterId
          capturedSource = result.capturedSource
          return result.workspace
        })
      }
      setQuickCaptureOpen(false)
      if (targetId) {
        setSelectedClusterId(targetId)
      }
      if (domainFilter !== 'all') {
        setDomainFilter('all')
        updateSessionMemory({ lastDomain: 'all', lastCustomTopicId: undefined })
      }

      if (payload.readLater && capturedSource) {
        handleToggleSaveArticle(capturedSource, targetId || undefined)
        const clipQuote = payload.clip?.quote?.trim()
        if (clipQuote) void handleUpdateSavedArticleMeta(capturedSource.url, { note: clipQuote })
      }

      if (payload.action === 'debate') {
        setAiDeskTab('debate')
        navigateView('ai_desk')
        showToast(createdNew ? t('common.aNewLocalTopicHas') : t('common.theMaterialHasBeenWritten'), 'success')
      } else if (payload.action === 'swarm') {
        setAiDeskTab('swarm')
        navigateView('ai_desk')
        showToast(createdNew ? t('common.aNewLocalTopicHas2') : t('common.theMaterialHasBeenWritten2'), 'success')
      } else {
        if (targetId) requestPulseTopicReading(targetId)
        navigateView('realtime')
        showToast(createdNew ? t('common.aNewLocalHotTopic') : t('common.theMaterialHasBeenWritten3'), 'success')
      }

      if (payload.translateImmediately && capturedSource) {
        const src = capturedSource
        void translateUnits(
          [
            { unitId: `capture-title:${targetId}:${src.id}`, text: src.title, fieldKind: 'title' },
            {
              unitId: `capture-excerpt:${targetId}:${src.id}`,
              text: src.excerpt,
              fieldKind: 'excerpt',
            },
          ],
          settings,
        ).then((res) => {
          if (res.errorMessage) {
            showToast(
              res.errorCode === 'missing_credential'
                ? {
                    message: res.errorMessage,
                    tone: 'warning',
                    actionLabel: t('common.goToConfiguration'),
                    onAction: openTranslationSettings,
                  }
                : { message: res.errorMessage, tone: 'error' },
            )
          } else if (res.translatedCount > 0) {
            showToast(t('common.theImportedForeignLanguageMaterials'), 'success')
          }
        })
      }
    },
    [
      backendClusters,
      domainFilter,
      ensureBackendCluster,
      handleToggleSaveArticle,
      handleUpdateSavedArticleMeta,
      navigateView,
      openTranslationSettings,
      refreshBackendState,
      settings,
      setAiDeskTab,
      setDomainFilter,
      setQuickCaptureOpen,
      setSelectedClusterId,
      t,
    ],
  )

  useEffect(() => {
    if (isCaptureWindow || !hydrated || !workspaceHydrated || startupNotifiedRef.current) return
    startupNotifiedRef.current = true
    if (
      !settings.reminders.desktopNotifications ||
      !settings.reminders.notifyOnStartup ||
      isReminderMuted(settings.reminders.mutedUntil)
    ) {
      return
    }
    const now = new Date()
    const todayKey = formatLocalDateKey(now)
    if (workspace.reminderLastNotifiedDate === todayKey) return
    const due = getDueReviewCapsules(workspace, settings, now)
    if (due.length === 0) return

    void getPlatformAdapter()
      .notifications.showDueReview({
        title: t('common.glassnewsExpirationForecastAlert'),
        body: t('common.thereArePredictionsToBe', { length: due.length }),
      })
      .then((shown) => {
        if (shown) {
          updateWorkspace((current) => ({
            ...current,
            reminderLastNotifiedDate: todayKey,
          }))
        }
      })
  }, [hydrated, isCaptureWindow, settings, workspace, workspaceHydrated, t])

  return {
    saveCapsule, handleVerifyCapsule, handleDeleteCapsule, handleSnoozeCapsule, handleResumeCapsule, handleMuteReminders7d, handleSetTrackingStatus,
    handleTogglePin, handleSaveSnapshot, runOfflineSnapshotForArticle, handleToggleSaveArticle, handleUpdateSavedArticleMeta, handleMarkArticleRead, handleCaptureSubmit,
  }
}
