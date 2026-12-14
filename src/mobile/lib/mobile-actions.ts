import type {
  PredictionCapsule,
  SourceItem,
  TopicCluster,
  TopicDomainTheme,
} from '@/contracts/glassnews'
import type { TopicTracking, WorkspaceV1 } from '@/contracts/workspace'
import { computeDueAtFromPreset, type ReviewDuePresetId } from '@/lib/review-queue'
import {
  applyDemoRefreshStep,
  buildTopicSnapshot,
  computeTopicDiff,
} from '@/lib/topic-diff'
import { getEffectiveClusters } from '@/lib/workspace-store'

export type CaptureSourceInput = {
  clusterId: string
  newTopicHeadline?: string
  domainTheme?: TopicDomainTheme
  title: string
  excerpt: string
  url?: string
}

export type CapturePredictionInput = {
  clusterId: string
  clusterHeadline: string
  claim: string
  checkCriteria: string
  duePreset: ReviewDuePresetId
  confidenceLabel?: string
}

function getLatestSnapshotForTopic(workspace: WorkspaceV1, topicId: string) {
  for (let i = workspace.snapshots.length - 1; i >= 0; i -= 1) {
    if (workspace.snapshots[i].topicId === topicId) {
      return workspace.snapshots[i]
    }
  }
  return undefined
}

export function toggleTopicTracking(
  workspace: WorkspaceV1,
  topicId: string,
  now = new Date(),
): WorkspaceV1 {
  const existing = workspace.trackings[topicId]
  const iso = now.toISOString()
  const nextStatus: TopicTracking['status'] =
    existing?.status === 'watching' ? 'paused' : 'watching'

  const nextTracking: TopicTracking = existing
    ? {
        ...existing,
        status: nextStatus,
        mutedUntil: undefined,
      }
    : {
        topicId,
        status: nextStatus,
        pinned: false,
        createdAt: iso,
      }

  return {
    ...workspace,
    trackings: {
      ...workspace.trackings,
      [topicId]: nextTracking,
    },
  }
}

export function toggleTopicPinned(
  workspace: WorkspaceV1,
  topicId: string,
  now = new Date(),
): WorkspaceV1 {
  const existing = workspace.trackings[topicId]
  const iso = now.toISOString()
  const nextPinned = !(existing?.pinned ?? false)
  const nextStatus: TopicTracking['status'] =
    existing && existing.status !== 'untracked'
      ? existing.status
      : nextPinned
        ? 'watching'
        : 'untracked'

  const nextTracking: TopicTracking = existing
    ? {
        ...existing,
        pinned: nextPinned,
        status: nextStatus,
      }
    : {
        topicId,
        status: nextStatus,
        pinned: nextPinned,
        createdAt: iso,
      }

  return {
    ...workspace,
    trackings: {
      ...workspace.trackings,
      [topicId]: nextTracking,
    },
  }
}

export function markTopicChangesRead(
  workspace: WorkspaceV1,
  topicId: string,
  now = new Date(),
): WorkspaceV1 {
  const iso = now.toISOString()
  let changed = false
  const nextChanges = workspace.changes.map((item) => {
    if (item.topicId === topicId && !item.readAt) {
      changed = true
      return { ...item, readAt: iso }
    }
    return item
  })

  const existingTracking = workspace.trackings[topicId]
  if (!changed && !existingTracking) return workspace

  return {
    ...workspace,
    changes: nextChanges,
    trackings: existingTracking
      ? {
          ...workspace.trackings,
          [topicId]: {
            ...existingTracking,
            lastSeenAt: iso,
          },
        }
      : workspace.trackings,
  }
}

export function refreshTopicDemo(
  workspace: WorkspaceV1,
  effectiveCluster: TopicCluster,
  now = new Date(),
): WorkspaceV1 {
  const iso = now.toISOString()
  const nextStep = (workspace.demoRefreshStepByCluster[effectiveCluster.id] ?? 0) + 1
  const nextCluster = applyDemoRefreshStep(effectiveCluster, nextStep)
  const addedSource = nextCluster.sources[nextCluster.sources.length - 1]
  const existingAppended = workspace.appendedSourcesByCluster[effectiveCluster.id] ?? []
  const nextAppended =
    addedSource && !existingAppended.some((item) => item.id === addedSource.id)
      ? [...existingAppended, addedSource]
      : existingAppended

  const prevSnapshot =
    getLatestSnapshotForTopic(workspace, effectiveCluster.id) ??
    buildTopicSnapshot(effectiveCluster, 'seed', effectiveCluster.updatedAt)
  const nextSnapshot = buildTopicSnapshot(nextCluster, 'demo_refresh', iso)
  const diffChanges = computeTopicDiff(prevSnapshot, nextSnapshot, nextCluster.sources)

  const snapshotsToAdd = getLatestSnapshotForTopic(workspace, effectiveCluster.id)
    ? [nextSnapshot]
    : [prevSnapshot, nextSnapshot]

  const existingTracking = workspace.trackings[effectiveCluster.id]
  const nextTracking: TopicTracking = existingTracking
    ? {
        ...existingTracking,
        lastChangedAt: diffChanges.length > 0 ? iso : existingTracking.lastChangedAt,
      }
    : {
        topicId: effectiveCluster.id,
        status: 'watching',
        pinned: false,
        createdAt: iso,
        lastChangedAt: diffChanges.length > 0 ? iso : undefined,
      }

  return {
    ...workspace,
    trackings: {
      ...workspace.trackings,
      [effectiveCluster.id]: nextTracking,
    },
    snapshots: [...workspace.snapshots, ...snapshotsToAdd],
    changes: [...workspace.changes, ...diffChanges],
    appendedSourcesByCluster: {
      ...workspace.appendedSourcesByCluster,
      [effectiveCluster.id]: nextAppended,
    },
    clusterOverrides: {
      ...workspace.clusterOverrides,
      [effectiveCluster.id]: {
        heatIndex: nextCluster.heatIndex,
        temperatureGapScore: nextCluster.temperatureGapScore,
        temperatureGapLabel: nextCluster.temperatureGapLabel,
        sparkline24h: nextCluster.sparkline24h,
        updatedAt: nextCluster.updatedAt,
      },
    },
    demoRefreshStepByCluster: {
      ...workspace.demoRefreshStepByCluster,
      [effectiveCluster.id]: nextStep,
    },
  }
}

export function captureSourceToWorkspace(
  workspace: WorkspaceV1,
  baseClusters: TopicCluster[],
  input: CaptureSourceInput,
  now = new Date(),
): { workspace: WorkspaceV1; targetClusterId: string } {
  const iso = now.toISOString()
  const title = input.title.trim()
  const excerpt = input.excerpt.trim() || title
  const rawUrl = input.url?.trim() ?? ''
  // Plain-text captures have no source URL — leave it empty instead of forging
  // a glassnews.local link that looks like a real, clickable source.
  const validUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : ''
  const isCjk = /[\u4e00-\u9fa5]/.test(`${title} ${excerpt}`)
  const newSource: SourceItem = {
    id: `M-${now.getTime()}`,
    platform: 'manual',
    region: isCjk ? 'cn' : 'en',
    title,
    excerpt,
    url: validUrl,
    publishedAt: iso,
    capturedAt: iso,
    engagementScore: 60,
    sentiment: 'neutral',
  }

  if (input.clusterId === '__new__') {
    const headline = input.newTopicHeadline?.trim() || title
    const newClusterId = `custom-topic-${now.getTime()}`
    const newCluster: TopicCluster = {
      id: newClusterId,
      headline,
      neutralSummary: excerpt,
      domainTheme: input.domainTheme ?? 'ai',
      tags: ['手动速记'],
      heatIndex: 62,
      temperatureGapScore: 28,
      temperatureGapLabel: '手动收录，待进一步对照信源',
      sparkline24h: [44, 48, 52, 57, 62],
      cnStances: [],
      enStances: [],
      sources: [newSource],
      hasDebate: false,
      hasSwarm: false,
      updatedAt: iso,
    }
    const seedSnap = buildTopicSnapshot(
      { ...newCluster, sources: [] },
      'seed',
      new Date(now.getTime() - 1000).toISOString(),
    )
    const capturedSnap = buildTopicSnapshot(newCluster, 'source_captured', iso)
    const diffChanges = computeTopicDiff(seedSnap, capturedSnap, newCluster.sources)

    return {
      targetClusterId: newClusterId,
      workspace: {
        ...workspace,
        customClusters: [newCluster, ...workspace.customClusters],
        trackings: {
          ...workspace.trackings,
          [newClusterId]: {
            topicId: newClusterId,
            status: 'watching',
            pinned: false,
            createdAt: iso,
            lastChangedAt: iso,
          },
        },
        snapshots: [...workspace.snapshots, seedSnap, capturedSnap],
        changes: [...workspace.changes, ...diffChanges],
      },
    }
  }

  const effective = getEffectiveClusters(workspace, baseClusters)
  const target = effective.find((item) => item.id === input.clusterId) ?? effective[0]
  if (!target) {
    return { workspace, targetClusterId: input.clusterId }
  }

  const nextCluster: TopicCluster = {
    ...target,
    sources: [...target.sources, newSource],
    updatedAt: iso,
  }

  const existingLatest = getLatestSnapshotForTopic(workspace, target.id)
  const prevSnapshot = existingLatest ?? buildTopicSnapshot(target, 'seed', target.updatedAt)
  const nextSnapshot = buildTopicSnapshot(nextCluster, 'source_captured', iso)
  const diffChanges = computeTopicDiff(prevSnapshot, nextSnapshot, nextCluster.sources)
  const snapshotsToAdd = existingLatest ? [nextSnapshot] : [prevSnapshot, nextSnapshot]

  const existingTracking = workspace.trackings[target.id]
  const nextTracking: TopicTracking = existingTracking
    ? {
        ...existingTracking,
        status: existingTracking.status === 'untracked' ? 'watching' : existingTracking.status,
        lastChangedAt: diffChanges.length > 0 ? iso : existingTracking.lastChangedAt,
      }
    : {
        topicId: target.id,
        status: 'watching',
        pinned: false,
        createdAt: iso,
        lastChangedAt: diffChanges.length > 0 ? iso : undefined,
      }

  const existingAppended = workspace.appendedSourcesByCluster[target.id] ?? []

  return {
    targetClusterId: target.id,
    workspace: {
      ...workspace,
      trackings: {
        ...workspace.trackings,
        [target.id]: nextTracking,
      },
      snapshots: [...workspace.snapshots, ...snapshotsToAdd],
      changes: [...workspace.changes, ...diffChanges],
      appendedSourcesByCluster: {
        ...workspace.appendedSourcesByCluster,
        [target.id]: [...existingAppended, newSource],
      },
      clusterOverrides: {
        ...workspace.clusterOverrides,
        [target.id]: {
          ...workspace.clusterOverrides[target.id],
          updatedAt: iso,
        },
      },
    },
  }
}

export function capturePredictionToWorkspace(
  workspace: WorkspaceV1,
  input: CapturePredictionInput,
  now = new Date(),
): { workspace: WorkspaceV1; capsule: PredictionCapsule } {
  const iso = now.toISOString()
  const capsule: PredictionCapsule = {
    id: `capsule-${now.getTime()}`,
    clusterId: input.clusterId,
    clusterHeadline: input.clusterHeadline,
    originMode: 'debate',
    claim: input.claim.trim(),
    checkCriteria: input.checkCriteria.trim() || '依据到期前公开证据核验',
    confidenceLabel: input.confidenceLabel ?? '中等把握',
    modelUsed: '手机速记',
    createdAt: iso,
    dueAt: computeDueAtFromPreset(input.duePreset, now),
    status: 'pending',
  }

  return {
    capsule,
    workspace: {
      ...workspace,
      capsules: [capsule, ...workspace.capsules],
    },
  }
}
