import { useTopicHistory } from './useTopicHistory'
import { useI18n } from '@/i18n/useI18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { showToast } from '@/lib/toast-store'
import type { ArticleHighlight } from '@/contracts/r8'
import type { SwarmCohortSnapshot } from '@/contracts/glassnews'
import type { TopicChange, TopicSnapshot, TopicTracking } from '@/contracts/workspace'
import { filterCapsulesByCategory, isCustomCategoryKey } from '@/lib/workspace-filters'
import { alignSnapshotBacktest, buildSwarmDigest } from '@/lib/swarm-engine'
import { mergeTopicChanges } from '@/core/topic-change-identity'
import { getDueReviewCapsules, getEffectiveTracking, getWatchingTimelineUnreadCounts, useWorkspace } from '@/lib/workspace-store'
import { updateSettings } from '@/settings/store'
import { useDebateRunner } from './useDebateRunner'
import { useSwarmRunner } from './useSwarmRunner'
import type { useWorkspaceData } from './useWorkspaceData'
import type { WorkspaceBase } from './workspace-base'

const EMPTY_SAVED_ARTICLES: NonNullable<ReturnType<typeof useWorkspace>['workspace']['savedArticles']> = []

/** What belongs to the open story and the reader's own record: history, forecasts, saved articles and runs. */
export function useWorkspaceReading({ desktop, store, overlays, nav, data }: Pick<WorkspaceBase, 'desktop' | 'store' | 'overlays' | 'nav'> & { data: ReturnType<typeof useWorkspaceData> }) {
  const { t } = useI18n()
  const { settings, credentials } = desktop
  const { workspace } = store
  const { drawer, setDrawer } = overlays
  const { view, setAiDeskTab, activeCustomTopic, domainFilter, setSelectedClusterId, navigateView } = nav
  const { clustersRevision, ensureBackendCluster, effectiveClusters, keywordFiltered, includeBroadAi, activeCluster } = data

  const [readingTarget, setReadingTarget] = useState<{ id: string; highlight?: ArticleHighlight; requestId?: number }>()

  const {
    setBackendDebates, backendDebateRuns, debateRunning, debateError, activeDebate, runActiveDebate, retryDebateHistory,
  } = useDebateRunner({ settings, activeCluster, credentials })

  const swarmRunner = useSwarmRunner({ settings, cluster: activeCluster, credentials })

  const historyId=drawer?.kind==='changelog'?drawer.clusterId:activeCluster?.id
  const watchedTopicIds = useMemo(
    () => Object.keys(workspace.trackings).filter((topicId) => {
      const tracking = getEffectiveTracking(workspace, topicId)
      return tracking.pinned || tracking.status !== 'untracked'
    }),
    [workspace],
  )
  const {backendSnapshots,backendChanges}=useTopicHistory(historyId,view==='watchlist',watchedTopicIds,clustersRevision)
  const ensuredTrackedRef = useRef(new Set<string>())
  useEffect(() => {
    if (view !== 'watchlist') return
    const present = new Set(effectiveClusters.map((cluster) => cluster.id))
    for (const topicId of watchedTopicIds) {
      if (present.has(topicId) || ensuredTrackedRef.current.has(topicId)) continue
      ensuredTrackedRef.current.add(topicId)
      void ensureBackendCluster(topicId)
    }
  }, [effectiveClusters, ensureBackendCluster, view, watchedTopicIds])
  const visibleSnapshots = useMemo<TopicSnapshot[]>(
    () => [
      ...workspace.snapshots,
      ...backendSnapshots.map((snapshot) => ({ ...snapshot, version: 1 as const })),
    ],
    [backendSnapshots, workspace.snapshots],
  )
  const visibleChanges = useMemo<TopicChange[]>(
    () => mergeTopicChanges([...backendChanges, ...workspace.changes], workspace.backendChangeReadAt),
    [backendChanges, workspace.changes, workspace.backendChangeReadAt],
  )

  const swarmDigest = useMemo(() => {
    const run = swarmRunner.activeRun ?? swarmRunner.baselineRun
    if (!run) return null
    return buildSwarmDigest(run)
  }, [swarmRunner.activeRun, swarmRunner.baselineRun])

  const swarmBacktest = useMemo(() => {
    const run = swarmRunner.activeRun ?? swarmRunner.baselineRun
    if (!run) return []
    const scoped = visibleSnapshots.filter((snapshot) => snapshot.topicId === run.topicId)
    return alignSnapshotBacktest(
      scoped.map((snapshot) => ({
        id: snapshot.id,
        createdAt: snapshot.createdAt,
        cnSentimentAvg: snapshot.cnSentimentAvg,
        enSentimentAvg: snapshot.enSentimentAvg,
        sourceIds: snapshot.sourceIds,
      })),
      run.startedAt,
    )
  }, [swarmRunner.activeRun, swarmRunner.baselineRun, visibleSnapshots])

  const openSwarmForCluster = useCallback((clusterId: string) => {
    setSelectedClusterId(clusterId)
    setDrawer(null)
    setAiDeskTab('swarm')
    navigateView('ai_desk')
  }, [navigateView, setAiDeskTab, setDrawer, setSelectedClusterId])

  const applySuggestedSwarmModel = useCallback(() => {
    const suggestion = swarmRunner.slot.suggestion
    if (!suggestion) return
    updateSettings((current) => ({
      ...current,
      byok: {
        ...current.byok,
        slots: {
          ...current.byok.slots,
          swarmAgentModel: { providerId: suggestion.providerId, model: suggestion.model },
        },
      },
    }))
    showToast(t('common.theDeductionModelHasBeen', { label: suggestion.label }), 'success')
  }, [swarmRunner.slot.suggestion, t])

  const openSwarmInterview = useCallback(
    (payload: {
      runId: string
      cohort: SwarmCohortSnapshot['cohorts'][number]
      stepHour: number
      activeVariables: string[]
    }) => {
      if (!activeCluster) return
      setDrawer({
        kind: 'interview',
        clusterId: activeCluster.id,
        cohort: payload.cohort,
        stepHour: payload.stepHour,
        activeVariables: payload.activeVariables,
        runId: payload.runId,
      })
    },
    [activeCluster, setDrawer],
  )

  const filteredCapsules = useMemo(
    () => filterCapsulesByCategory(workspace.capsules, keywordFiltered.visible, activeCustomTopic?.scope ?? (isCustomCategoryKey(domainFilter) ? 'all' : domainFilter), { includeBroad: includeBroadAi }),
    [workspace.capsules, keywordFiltered.visible, domainFilter, activeCustomTopic?.scope, includeBroadAi],
  )

  const effectiveTrackings = useMemo(() => {
    const map: Record<string, TopicTracking> = {}
    for (const item of effectiveClusters) {
      map[item.id] = getEffectiveTracking(workspace, item.id)
    }
    return map
  }, [effectiveClusters, workspace])

  const { byTopic: unreadCountByTopic, total: unreadWatchingCount } = useMemo(
    () => getWatchingTimelineUnreadCounts(workspace, visibleChanges),
    [workspace, visibleChanges],
  )

  const savedArticles = workspace.savedArticles ?? EMPTY_SAVED_ARTICLES
  const savedUrlSet = useMemo(
    () => new Set(savedArticles.map((item) => item.url)),
    [savedArticles],
  )

  const dueReviewCapsules = useMemo(
    () => getDueReviewCapsules(workspace, settings),
    [settings, workspace],
  )

  return {
    readingTarget, setReadingTarget, setBackendDebates, backendDebateRuns, debateRunning, debateError, activeDebate,
    runActiveDebate, retryDebateHistory, swarmRunner, visibleSnapshots, visibleChanges, swarmDigest, swarmBacktest,
    openSwarmForCluster, applySuggestedSwarmModel, openSwarmInterview, filteredCapsules, effectiveTrackings,
    unreadCountByTopic, unreadWatchingCount, savedArticles, savedUrlSet, dueReviewCapsules,
  }
}
