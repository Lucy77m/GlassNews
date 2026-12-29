import type {
  SourceItem,
  TopicCluster,
  TopicDomainTheme,
} from '@/contracts/glassnews'
import type { SavedArticleItem, TopicChange, TopicTracking, TopicTrackingStatus, WorkspaceV1 } from '@/contracts/workspace'
import { mergeTopicChanges, topicChangeFingerprint } from '@/core/topic-change-identity'
import { resumeCapsule, snoozeCapsule } from './review-queue'
import {
  applyDemoRefreshStep,
  buildTopicSnapshot,
  computeTopicDiff,
} from './topic-diff'
import { detectTextLanguage } from './translation-lang'
import { getEffectiveClusters, getEffectiveTracking } from './workspace-store'
import { tr } from '@/i18n/runtime'

export type CaptureActionMode = 'save' | 'debate' | 'swarm'
export type CaptureTargetMode = 'existing' | 'new'

export interface CaptureClipPayload {
  source: 'deeplink' | 'bridge'
  title?: string
  quote?: string
  intent?: import('@/contracts/r37').ClipIntent
  feeds?: string[]
}

export interface CapturePayload {
  action: CaptureActionMode
  targetMode: CaptureTargetMode
  clusterId?: string
  newTopicHeadline?: string
  domainTheme?: TopicDomainTheme
  rawInput: string
  translateImmediately?: boolean
  /** 「存入稍后读」：保存后同时加入收藏文章列表。 */
  readLater?: boolean
  /** R37：富剪藏元数据（仅用户确认后随提交传入，决定标题、稍后读备注与选题单摘录）。 */
  clip?: CaptureClipPayload
}

function getLatestSnapshotForTopic(workspace: WorkspaceV1, topicId: string) {
  for (let i = workspace.snapshots.length - 1; i >= 0; i -= 1) {
    if (workspace.snapshots[i].topicId === topicId) {
      return workspace.snapshots[i]
    }
  }
  return undefined
}

export function setTopicTrackingStatus(
  workspace: WorkspaceV1,
  topicId: string,
  status: TopicTrackingStatus,
  options?: { pauseDays?: number },
  now = new Date(),
): WorkspaceV1 {
  const existing = getEffectiveTracking(workspace, topicId, now)
  const iso = now.toISOString()
  const pauseDays = Math.max(1, Math.floor(options?.pauseDays ?? 3))

  const nextTracking: TopicTracking = {
    ...existing,
    topicId,
    status,
    createdAt: existing.createdAt || iso,
  }

  if (status === 'paused') {
    nextTracking.mutedUntil = new Date(now.getTime() + pauseDays * 24 * 3_600_000).toISOString()
  } else {
    delete nextTracking.mutedUntil
  }

  if (status === 'resolved') {
    nextTracking.resolvedAt = iso
  } else {
    delete nextTracking.resolvedAt
  }

  return {
    ...workspace,
    trackings: {
      ...workspace.trackings,
      [topicId]: nextTracking,
    },
  }
}

export function toggleTopicPinnedState(
  workspace: WorkspaceV1,
  topicId: string,
  now = new Date(),
): WorkspaceV1 {
  const existing = getEffectiveTracking(workspace, topicId, now)
  const nextPinned = !existing.pinned
  const nextStatus: TopicTrackingStatus =
    existing.status === 'untracked' && nextPinned ? 'watching' : existing.status

  return {
    ...workspace,
    trackings: {
      ...workspace.trackings,
      [topicId]: {
        ...existing,
        topicId,
        pinned: nextPinned,
        status: nextStatus,
        createdAt: existing.createdAt || now.toISOString(),
      },
    },
  }
}

export function saveManualTopicSnapshot(
  workspace: WorkspaceV1,
  effectiveCluster: TopicCluster,
  now = new Date(),
  owner: 'workspace' | 'sqlite' = 'workspace',
): { workspace: WorkspaceV1; changeCount: number } {
  const iso = now.toISOString()
  const prevSnapshot = getLatestSnapshotForTopic(workspace, effectiveCluster.id)
  const nextSnapshot = buildTopicSnapshot(effectiveCluster, 'manual_save', iso)
  // Double-clicks at the same instant reuse a checkpoint. A genuinely different state at
  // that instant needs a distinct snapshot ID so its changes still refer to the right row.
  if (prevSnapshot?.createdAt === iso) {
    if (prevSnapshot.trigger === nextSnapshot.trigger && prevSnapshot.heatIndex === nextSnapshot.heatIndex &&
        prevSnapshot.temperatureGapScore === nextSnapshot.temperatureGapScore && prevSnapshot.cnSentimentAvg === nextSnapshot.cnSentimentAvg &&
        prevSnapshot.enSentimentAvg === nextSnapshot.enSentimentAvg && prevSnapshot.dominantNarrative === nextSnapshot.dominantNarrative &&
        prevSnapshot.debateVerdictHash === nextSnapshot.debateVerdictHash &&
        JSON.stringify([...prevSnapshot.sourceIds].sort()) === JSON.stringify([...nextSnapshot.sourceIds].sort())) {
      return { workspace, changeCount: 0 }
    }
    const base = nextSnapshot.id
    const occupied = new Set(workspace.snapshots.map(s => s.id))
    let suffix = 1
    while (occupied.has(nextSnapshot.id)) nextSnapshot.id = `${base}:${++suffix}`
  }
  const diffChanges = prevSnapshot
    ? computeTopicDiff(prevSnapshot, nextSnapshot, effectiveCluster.sources)
        .filter(change => owner === 'workspace' || !['new_sources', 'volume_shift', 'temperature_shift'].includes(change.kind))
    : []

  const existing = getEffectiveTracking(workspace, effectiveCluster.id, now)
  const nextTracking: TopicTracking = {
    ...existing,
    topicId: effectiveCluster.id,
    createdAt: existing.createdAt || iso,
    lastChangedAt: diffChanges.length > 0 ? iso : existing.lastChangedAt,
  }

  return {
    changeCount: diffChanges.length,
    workspace: {
      ...workspace,
      trackings: {
        ...workspace.trackings,
        [effectiveCluster.id]: nextTracking,
      },
      snapshots: [...workspace.snapshots, nextSnapshot],
      changes: mergeTopicChanges([...workspace.changes, ...diffChanges]),
    },
  }
}

export function applyTopicDemoRefresh(
  workspace: WorkspaceV1,
  effectiveCluster: TopicCluster,
  now = new Date(),
): { workspace: WorkspaceV1; changeCount: number; nextStep: number } {
  const iso = now.toISOString()
  const nextStep = (workspace.demoRefreshStepByCluster[effectiveCluster.id] ?? 0) + 1
  const nextCluster = applyDemoRefreshStep(effectiveCluster, nextStep)
  const addedSource = nextCluster.sources[nextCluster.sources.length - 1]
  const existingAppended = workspace.appendedSourcesByCluster[effectiveCluster.id] ?? []
  const nextAppended =
    addedSource && !existingAppended.some((item) => item.id === addedSource.id)
      ? [...existingAppended, addedSource]
      : existingAppended

  const existingLatest = getLatestSnapshotForTopic(workspace, effectiveCluster.id)
  const prevSnapshot =
    existingLatest ?? buildTopicSnapshot(effectiveCluster, 'seed', effectiveCluster.updatedAt)
  const nextSnapshot = buildTopicSnapshot(nextCluster, 'demo_refresh', iso)
  const diffChanges = computeTopicDiff(prevSnapshot, nextSnapshot, nextCluster.sources)
  const snapshotsToAdd = existingLatest ? [nextSnapshot] : [prevSnapshot, nextSnapshot]

  const existing = getEffectiveTracking(workspace, effectiveCluster.id, now)
  const nextTracking: TopicTracking = {
    ...existing,
    topicId: effectiveCluster.id,
    status: existing.status === 'untracked' ? 'watching' : existing.status,
    createdAt: existing.createdAt || iso,
    lastChangedAt: diffChanges.length > 0 ? iso : existing.lastChangedAt,
  }

  return {
    changeCount: diffChanges.length,
    nextStep,
    workspace: {
      ...workspace,
      trackings: {
        ...workspace.trackings,
        [effectiveCluster.id]: nextTracking,
      },
      snapshots: [...workspace.snapshots, ...snapshotsToAdd],
      changes: mergeTopicChanges([...workspace.changes, ...diffChanges]),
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
    },
  }
}

function markTimelineRowsRead(
  workspace: WorkspaceV1,
  topicId: string,
  selected: readonly TopicChange[],
  now: Date,
): WorkspaceV1 {
  if (!selected.length) return workspace
  const iso = now.toISOString()
  const keys = new Set(selected.map(topicChangeFingerprint))
  const localIds = new Set(workspace.changes.map(change => change.id))
  const receipts: Record<string, string> = Object.assign(Object.create(null), workspace.backendChangeReadAt)
  let modified = false
  for (const item of selected) {
    // Native IDs imported from earlier versions need not follow today's "change_<hash>" format.
    if (!localIds.has(item.id) && !receipts[item.id] && !item.readAt) {
      receipts[item.id] = iso
      modified = true
    }
  }
  const nextChanges = workspace.changes.map((item) => {
    if (item.topicId === topicId && !item.readAt && keys.has(topicChangeFingerprint(item))) {
      modified = true
      return { ...item, readAt: iso }
    }
    return item
  })

  const existingTracking = workspace.trackings[topicId]
  if (!modified) return workspace

  return {
    ...workspace,
    changes: nextChanges,
    ...(Object.keys(receipts).length ? { backendChangeReadAt: receipts } : {}),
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

export function markSingleChangeRead(
  workspace: WorkspaceV1, changeId: string, now = new Date(), visible: readonly TopicChange[] = workspace.changes,
): WorkspaceV1 {
  const item = visible.find(row => row.id === changeId)
  return item ? markTimelineRowsRead(workspace, item.topicId, [item], now) : workspace
}

export function markAllTopicChangesRead(
  workspace: WorkspaceV1, topicId: string, now = new Date(), visible: readonly TopicChange[] = workspace.changes,
): WorkspaceV1 {
  return markTimelineRowsRead(workspace, topicId, visible.filter(row => row.topicId === topicId && !row.readAt), now)
}

export function parseRawCaptureInput(rawInput: string): {
  title: string
  excerpt: string
  url?: string
} {
  const trimmed = rawInput.trim()
  if (!trimmed) {
    return { title: tr('common.importFootageManually'), excerpt: tr('common.manuallyImportDiscussionExcerpts') }
  }

  const urlMatch = trimmed.match(/https?:\/\/[^\s<>"']+/i)
  const detectedUrl = urlMatch?.[0]
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  const nonUrlLine = lines.find((line) => !/^https?:\/\/\S+$/i.test(line))
  let title = ''
  if (nonUrlLine) {
    const cleaned = nonUrlLine.replace(/https?:\/\/[^\s<>"']+/gi, '').trim()
    title = (cleaned || nonUrlLine).slice(0, 42)
  } else if (detectedUrl) {
    try {
      const parsed = new URL(detectedUrl)
      const tail = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/').pop()
      title = tail ? `${parsed.hostname} · ${tail.slice(0, 28)}` : parsed.hostname
    } catch {
      title = detectedUrl.slice(0, 42)
    }
  } else {
    title = trimmed.slice(0, 42)
  }

  const excerpt =
    trimmed.length > 220
      ? `${trimmed.slice(0, 217)}…`
      : detectedUrl && trimmed === detectedUrl
        ? tr('common.manuallyImportExternalLinks', { detectedUrl })
        : trimmed

  return { title, excerpt, url: detectedUrl }
}

function nextClusterSourceId(cluster: TopicCluster): string {
  const maxNum = cluster.sources.reduce((max, source) => {
    const match = source.id.match(/^S(\d+)$/)
    return match ? Math.max(max, Number(match[1])) : max
  }, 0)
  return `S${maxNum + 1}`
}

export function captureMaterialToWorkspace(
  workspace: WorkspaceV1,
  baseClusters: TopicCluster[],
  payload: CapturePayload,
  now = new Date(),
): {
  workspace: WorkspaceV1
  targetClusterId: string
  createdNewTopic: boolean
  sourceId: string
  capturedSource?: SourceItem
} {
  const iso = now.toISOString()
  const parsed = parseRawCaptureInput(payload.rawInput)
  const clipTitle = payload.clip?.title?.trim()
  const clipQuote = payload.clip?.quote?.trim()
  const sourceTitle = clipTitle || parsed.title
  const sourceExcerpt = clipQuote ? clipQuote.slice(0, 1200) : parsed.excerpt
  const detectedLang = detectTextLanguage(`${sourceTitle} ${sourceExcerpt}`)
  const isZh = detectedLang === 'zh'

  if (payload.targetMode === 'new') {
    const newClusterId = `custom-topic-${now.getTime()}`
    const sourceId = 'S1'
    const headline = payload.newTopicHeadline?.trim() || sourceTitle
    const newSource: SourceItem = {
      id: sourceId,
      platform: 'manual',
      region: isZh ? 'cn' : 'en',
      detectedLang,
      title: sourceTitle,
      excerpt: sourceExcerpt,
      url: parsed.url ?? '',
      publishedAt: iso,
      capturedAt: iso,
      engagementScore: 60,
      sentiment: 'neutral',
    }

    const newCluster: TopicCluster = {
      id: newClusterId,
      headline,
      neutralSummary: parsed.excerpt,
      domainTheme: payload.domainTheme ?? 'ai',
      tags: [tr('common.manualCollection')],
      heatIndex: 62,
      temperatureGapScore: 28,
      temperatureGapLabel: tr('common.manuallyIncludedPendingFurtherComparison'),
      sparkline24h: [44, 48, 52, 57, 62],
      cnStances: [
        {
          platform: 'manual',
          region: 'cn',
          sentimentScore: 0.05,
          heatShare: isZh ? 70 : 35,
          stanceSummary: isZh ? parsed.excerpt.slice(0, 64) : tr('common.toBeSupplementedTheComparative'),
          representativeQuotes: [
            {
              text: isZh ? parsed.excerpt : tr('common.firstHandForeignLanguageMaterials'),
              sourceId,
              url: newSource.url,
            },
          ],
        },
      ],
      enStances: [
        {
          platform: 'rss',
          region: 'en',
          sentimentScore: 0,
          heatShare: isZh ? 30 : 65,
          stanceSummary: isZh ? tr('common.englishCommunityReferencePointsTo') : tr('common.collectedPrimaryForeignLanguageSources'),
          representativeQuotes: [
            {
              text: isZh
                ? parsed.url
                  ? `Reference link captured: ${parsed.url}`
                  : 'Awaiting English cross-reference sources.'
                : parsed.excerpt,
              sourceId,
              url: newSource.url,
            },
          ],
        },
      ],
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
      createdNewTopic: true,
      sourceId,
      capturedSource: newSource,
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
            lastChangedAt: diffChanges.length > 0 ? iso : undefined,
          },
        },
        snapshots: [...workspace.snapshots, seedSnap, capturedSnap],
        changes: mergeTopicChanges([...workspace.changes, ...diffChanges]),
      },
    }
  }

  const effective = getEffectiveClusters(workspace, baseClusters)
  const target =
    (payload.clusterId ? effective.find((c) => c.id === payload.clusterId) : undefined) ??
    effective[0]

  if (!target) {
    return {
      workspace,
      targetClusterId: payload.clusterId ?? '',
      createdNewTopic: false,
      sourceId: 'S1',
    }
  }

  const sourceId = nextClusterSourceId(target)
  const newSource: SourceItem = {
    id: sourceId,
    platform: 'manual',
    region: isZh ? 'cn' : 'en',
    detectedLang,
    title: sourceTitle,
    excerpt: sourceExcerpt,
    url: parsed.url ?? '',
    publishedAt: iso,
    capturedAt: iso,
    engagementScore: 60,
    sentiment: 'neutral',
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

  const existingTracking = getEffectiveTracking(workspace, target.id, now)
  const nextTracking: TopicTracking = {
    ...existingTracking,
    topicId: target.id,
    status: existingTracking.status === 'untracked' ? 'watching' : existingTracking.status,
    createdAt: existingTracking.createdAt || iso,
    lastChangedAt: diffChanges.length > 0 ? iso : existingTracking.lastChangedAt,
  }

  const existingAppended = workspace.appendedSourcesByCluster[target.id] ?? []

  return {
    targetClusterId: target.id,
    createdNewTopic: false,
    sourceId,
    capturedSource: newSource,
    workspace: {
      ...workspace,
      trackings: {
        ...workspace.trackings,
        [target.id]: nextTracking,
      },
      snapshots: [...workspace.snapshots, ...snapshotsToAdd],
      changes: mergeTopicChanges([...workspace.changes, ...diffChanges]),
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

export function snoozeWorkspaceCapsule(
  workspace: WorkspaceV1,
  capsuleId: string,
  days: number,
  now = new Date(),
): WorkspaceV1 {
  return {
    ...workspace,
    capsules: workspace.capsules.map((item) =>
      item.id === capsuleId ? snoozeCapsule(item, days, now) : item,
    ),
  }
}

export function resumeWorkspaceCapsule(
  workspace: WorkspaceV1,
  capsuleId: string,
): WorkspaceV1 {
  return {
    ...workspace,
    capsules: workspace.capsules.map((item) =>
      item.id === capsuleId ? resumeCapsule(item) : item,
    ),
  }
}

export function toggleSavedArticle(
  workspace: WorkspaceV1,
  source: SourceItem,
  clusterId?: string,
  now = new Date(),
): { workspace: WorkspaceV1; saved: boolean } {
  const existing = workspace.savedArticles ?? []
  const already = existing.some((item) => item.url === source.url)
  if (already) {
    return {
      saved: false,
      workspace: {
        ...workspace,
        savedArticles: existing.filter((item) => item.url !== source.url),
      },
    }
  }

  const entry: SavedArticleItem = {
    id: `saved-${source.id}-${now.getTime()}`,
    url: source.url,
    title: source.title,
    excerpt: source.excerpt,
    platform: source.platform,
    sourceLabel: source.sourceLabel,
    publishedAt: source.publishedAt,
    savedAt: now.toISOString(),
    clusterId,
  }

  return {
    saved: true,
    workspace: {
      ...workspace,
      savedArticles: [entry, ...existing],
    },
  }
}

export function markSavedArticleRead(
  workspace: WorkspaceV1,
  url: string,
  now = new Date(),
): WorkspaceV1 {
  const existing = workspace.savedArticles ?? []
  if (!existing.some((item) => item.url === url && !item.readAt)) return workspace
  const iso = now.toISOString()
  return {
    ...workspace,
    savedArticles: existing.map((item) =>
      item.url === url && !item.readAt ? { ...item, readAt: iso } : item,
    ),
  }
}

export function markSavedArticleUnread(workspace: WorkspaceV1, url: string): WorkspaceV1 {
  const existing = workspace.savedArticles ?? []
  if (!existing.some((item) => item.url === url && item.readAt)) return workspace
  return {
    ...workspace,
    savedArticles: existing.map((item) =>
      item.url === url && item.readAt ? { ...item, readAt: undefined } : item,
    ),
  }
}

export function updateSavedArticleMeta(
  workspace: WorkspaceV1,
  url: string,
  patch: {
    tags?: string[]
    note?: string
    offlineStatus?: SavedArticleItem['offlineStatus']
    offlineSavedAt?: string
  },
): WorkspaceV1 {
  const existing = workspace.savedArticles ?? []
  if (!existing.some((item) => item.url === url)) return workspace
  return {
    ...workspace,
    savedArticles: existing.map((item) => {
      if (item.url !== url) return item
      const nextTags =
        patch.tags !== undefined
          ? Array.from(
              new Set(
                patch.tags
                  .map((tag) => tag.trim().slice(0, 24))
                  .filter(Boolean),
              ),
            ).slice(0, 12)
          : item.tags
      const nextNote =
        patch.note !== undefined ? patch.note.trim().slice(0, 2000) : item.note
      return {
        ...item,
        tags: nextTags && nextTags.length > 0 ? nextTags : undefined,
        note: nextNote ? nextNote : undefined,
        offlineStatus:
          patch.offlineStatus !== undefined ? patch.offlineStatus : item.offlineStatus,
        offlineSavedAt:
          patch.offlineSavedAt !== undefined ? patch.offlineSavedAt : item.offlineSavedAt,
      }
    }),
  }
}
