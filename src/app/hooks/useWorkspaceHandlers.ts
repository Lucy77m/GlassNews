import { useCallback, useEffect, useRef } from 'react'
import { showToast } from '@/lib/toast-store'
import { type CaptureSubmitPayload } from '@/components/modals/QuickCaptureModal'
import type { Platform, PredictionCapsule, SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { TopicTracking, TopicTrackingStatus } from '@/contracts/workspace'
import { formatLocalDateKey, isReminderMuted } from '@/lib/review-queue'
import { translateUnits } from '@/lib/translation-store'
import { captureMaterialToWorkspace, markSavedArticleRead, resumeWorkspaceCapsule, saveManualTopicSnapshot, setTopicTrackingStatus, snoozeWorkspaceCapsule, toggleSavedArticle, toggleTopicPinnedState, updateSavedArticleMeta } from '@/lib/workspace-actions'
import { applyCapsuleVerification, type VerificationPayload } from '@/lib/workspace-filters'
import { getDueReviewCapsules, updateWorkspace, useWorkspace } from '@/lib/workspace-store'
import { getPlatformAdapter } from '@/platform'
import { updateSessionMemory, updateSettings, useDesktopSettings } from '@/settings/store'
import type { useShellOverlays } from './useShellOverlays'
import type { useNavigationState } from './useNavigationState'
import type { useBackendSync } from './useBackendSync'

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
  const startupNotifiedRef = useRef(false)
  const saveCapsule = (capsule: Omit<PredictionCapsule, 'id' | 'status' | 'createdAt'>) => {
    if (
      workspace.capsules.some(
        (item) => item.clusterId === capsule.clusterId && item.claim === capsule.claim,
      )
    ) {
      showToast('该预测已在预测复盘中，无需重复记录')
      return
    }
    const created: PredictionCapsule = {
      ...capsule,
      id: `capsule-${Date.now()}`,
      status: 'pending',
      createdAt: new Date().toISOString(),
    }
    updateWorkspace((current) => ({ ...current, capsules: [created, ...current.capsules] }))
    showToast('已记入预测复盘')
  }

  const handleVerifyCapsule = (id: string, payload: VerificationPayload) => {
    if (!workspace.capsules.some((item) => item.id === id)) return
    updateWorkspace((current) => ({
      ...current,
      capsules: applyCapsuleVerification(current.capsules, id, payload),
    }))
    showToast('核验结果已更新至预测复盘')
  }

  const handleDeleteCapsule = (id: string) => {
    if (!workspace.capsules.some((item) => item.id === id)) return
    updateWorkspace((current) => ({
      ...current,
      capsules: current.capsules.filter((item) => item.id !== id),
    }))
    showToast('已删除该预测记录')
  }

  const handleSnoozeCapsule = (id: string, days: number) => {
    if (!workspace.capsules.some((item) => item.id === id)) return
    updateWorkspace((current) => snoozeWorkspaceCapsule(current, id, days))
    showToast(`已延后 ${days} 天复盘`)
  }

  const handleResumeCapsule = (id: string) => {
    if (!workspace.capsules.some((item) => item.id === id)) return
    updateWorkspace((current) => resumeWorkspaceCapsule(current, id))
    showToast('已恢复至待验证队列')
  }

  const handleMuteReminders7d = () => {
    const mutedUntil = new Date(Date.now() + 7 * 24 * 3_600_000).toISOString()
    updateSettings((prev) => ({
      ...prev,
      reminders: { ...prev.reminders, mutedUntil },
    }))
    showToast('已暂停到期提醒 7 天')
  }

  const handleSetTrackingStatus = useCallback((
    clusterId: string,
    status: TopicTrackingStatus,
    options?: { pauseDays?: number },
  ) => {
    updateWorkspace((current) => setTopicTrackingStatus(current, clusterId, status, options))
    if (status === 'watching') showToast('已设为关注中')
    else if (status === 'paused') showToast(`已暂停追踪 ${options?.pauseDays ?? 3} 天`)
    else if (status === 'resolved') showToast('已标记为已处理')
    else if (status === 'closed') showToast('已关闭该热点')
    else showToast('已取消关注')
  }, [])

  const handleTogglePin = (clusterId: string) => {
    const nextPinned = !effectiveTrackings[clusterId]?.pinned
    updateWorkspace((current) => toggleTopicPinnedState(current, clusterId))
    showToast(nextPinned ? '已标记为重点关注' : '已取消重点标记')
  }

  const handleSaveSnapshot = (clusterId: string) => {
    const target = resolveEffectiveCluster(clusterId)
    if (!target) return
    let diffCount = 0
    updateWorkspace((current) => {
      const res = saveManualTopicSnapshot(current, target)
      diffCount = res.changeCount
      return res.workspace
    })
    showToast(
      diffCount > 0 ? `已保存快照并记录 ${diffCount} 处变化` : '已保存热点快照（暂无指标变动）',
    )
  }

  const runOfflineSnapshotForArticle = useCallback(
    (source: { url: string; title: string; excerpt?: string; platform?: Platform }) => {
      updateWorkspace((current) =>
        updateSavedArticleMeta(current, source.url, { offlineStatus: 'saving' }),
      )
      void getPlatformAdapter()
        .offlineMedia.cacheArticle({
          url: source.url,
          title: source.title,
          fallbackExcerpt: source.excerpt,
        })
        .then((res) => {
          updateWorkspace((current) =>
            updateSavedArticleMeta(current, source.url, {
              offlineStatus: res.ok ? 'ready' : 'failed',
              offlineSavedAt: res.savedAt,
            }),
          )
        })
        .catch(() => {
          updateWorkspace((current) =>
            updateSavedArticleMeta(current, source.url, { offlineStatus: 'failed' }),
          )
        })
    },
    [],
  )

  const handleToggleSaveArticle = useCallback(
    (source: SourceItem, clusterId?: string) => {
      let savedNow = false
      updateWorkspace((current) => {
        const res = toggleSavedArticle(current, source, clusterId)
        savedNow = res.saved
        return res.workspace
      })
      if (savedNow) {
        runOfflineSnapshotForArticle(source)
        showToast('已收藏并开始后台离线快照，可在「关注与收藏」精读')
      } else {
        void getPlatformAdapter().offlineMedia.unpinArticle(source.url).catch(() => {})
        showToast('已移出收藏夹')
      }
    },
    [runOfflineSnapshotForArticle],
  )

  const handleUpdateSavedArticleMeta = useCallback(
    (url: string, patch: { tags?: string[]; note?: string }) => {
      updateWorkspace((current) => updateSavedArticleMeta(current, url, patch))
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
          const result = await adapter.backend.capture({
            rawInput: payload.rawInput, targetMode: payload.targetMode,
            title: payload.newTopicHeadline, domainTheme: payload.domainTheme,
            clusterId: createdNew ? undefined : payload.clusterId,
          })
          if (!result.ok || !result.cluster) throw new Error(result.error || '快捕未保存')
          targetId = result.cluster.id
          capturedSource = result.source
          if (createdNew) updateWorkspace(current => setTopicTrackingStatus(current,targetId,'watching'))
          await refreshBackendState()
          await ensureBackendCluster(targetId)
        } catch (error) {
          const message = error instanceof Error ? error.message : '素材保存失败，请重试'
          if (!options?.suppressToast) showToast(message)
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

      if (payload.action === 'debate') {
        setAiDeskTab('debate')
        navigateView('ai_desk')
        showToast(createdNew ? '已新建本地专题并进入多方研判' : '素材已写入并进入多方研判')
      } else if (payload.action === 'swarm') {
        setAiDeskTab('swarm')
        navigateView('ai_desk')
        showToast(createdNew ? '已新建本地专题并进入趋势推演' : '素材已写入并进入趋势推演')
      } else {
        navigateView('realtime')
        showToast(createdNew ? '已新建本地热点专题' : '素材已写入实时热点')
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
                    actionLabel: '前往配置',
                    onAction: openTranslationSettings,
                  }
                : res.errorMessage,
            )
          } else if (res.translatedCount > 0) {
            showToast('导入的外文素材已完成翻译')
          }
        })
      }
    },
    [
      activeCluster?.id,
      backendClusters,
      domainFilter,
      ensureBackendCluster,
      navigateView,
      openTranslationSettings,
      refreshBackendState,
      settings,
      setAiDeskTab,
      setDomainFilter,
      setQuickCaptureOpen,
      setSelectedClusterId,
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
        title: 'GlassNews 到期预测提醒',
        body: `今日有 ${due.length} 条预测待核验，点击查看详情。`,
      })
      .then((shown) => {
        if (shown) {
          updateWorkspace((current) => ({
            ...current,
            reminderLastNotifiedDate: todayKey,
          }))
        }
      })
  }, [hydrated, isCaptureWindow, settings, workspace, workspaceHydrated])

  return {
    saveCapsule, handleVerifyCapsule, handleDeleteCapsule, handleSnoozeCapsule, handleResumeCapsule, handleMuteReminders7d, handleSetTrackingStatus,
    handleTogglePin, handleSaveSnapshot, runOfflineSnapshotForArticle, handleToggleSaveArticle, handleUpdateSavedArticleMeta, handleMarkArticleRead, handleCaptureSubmit,
  }
}
