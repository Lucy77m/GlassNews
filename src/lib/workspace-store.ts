import { ALL_ADAPTER_CATALOG } from '@/settings/schema'
import { useSyncExternalStore } from 'react'
import { createSerializedSave, type SaveStatus } from './serialized-save'
import type { PredictionCapsule, SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { SavedArticleItem, TopicTracking, WorkspaceV1 } from '@/contracts/workspace'
import { clusters as defaultClusters } from '@/data/mock/clusters'
import { capsules as defaultCapsules } from '@/data/mock/capsules'
import { getPlatformAdapter } from '@/platform'
import { MODEL_LABEL_VERSION, normalizeRecordModelLabel } from './model-label-compat'
import { createSeedBaselines } from './topic-diff'
import { resolveReviewBucket, sortCapsulesByUrgency } from './review-queue'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { tr } from '@/i18n/runtime'

const STORAGE_KEY = 'glassnews.workspace.v1'

export interface WorkspaceRepository {
  load(): Promise<WorkspaceV1 | null>
  save(data: WorkspaceV1): Promise<void>
  reset(): Promise<void>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
}

function browserRepository(): WorkspaceRepository {
  return {
    async load() {
      if (typeof localStorage === 'undefined') return null
      const raw = localStorage.getItem(STORAGE_KEY)
      return raw ? (JSON.parse(raw) as WorkspaceV1) : null
    },
    async save(data) {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
    },
    async reset() {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY)
    },
  }
}

export const localStorageWorkspaceRepository = browserRepository()

export const electronWorkspaceRepository: WorkspaceRepository = {
  async load() {
    return getPlatformAdapter().workspace.load()
  },
  async save(data) {
    await getPlatformAdapter().workspace.save(data)
  },
  async reset() {
    await getPlatformAdapter().workspace.reset()
  },
}

function isTracking(value: unknown): value is TopicTracking {
  if (!isRecord(value)) return false
  return typeof value.topicId === 'string' && ['untracked', 'watching', 'paused', 'resolved', 'closed'].includes(String(value.status)) && typeof value.pinned === 'boolean' && isDate(value.createdAt)
}

function sanitizeSource(value: unknown): SourceItem | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.platform !== 'string' || typeof value.region !== 'string' || typeof value.title !== 'string' || typeof value.excerpt !== 'string' || typeof value.url !== 'string' || typeof value.publishedAt !== 'string') return null
  if (
    ![...ALL_ADAPTER_CATALOG.map(a => a.id), 'reddit', 'x', 'rss', 'manual'].includes(value.platform) ||
    !['cn', 'en', 'global'].includes(value.region)
  )
    return null
  if (!Number.isFinite(value.engagementScore) || !['positive', 'neutral', 'mixed', 'negative'].includes(String(value.sentiment))) return null
  return value as unknown as SourceItem
}

function sanitizeCapsule(value: unknown, normalizeLabels = false): PredictionCapsule | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.clusterId !== 'string' || typeof value.claim !== 'string' || typeof value.dueAt !== 'string') return null
  if (!['pending', 'verified_true', 'verified_partial', 'verified_reversed', 'verified_unclear'].includes(String(value.status))) return null
  const capsule = {
    ...value,
    verificationSourceIds: Array.isArray(value.verificationSourceIds) ? value.verificationSourceIds.filter((id): id is string => typeof id === 'string') : undefined,
  } as unknown as PredictionCapsule
  if (!normalizeLabels || typeof capsule.modelUsed !== 'string') return capsule
  const normalized = normalizeRecordModelLabel(capsule.modelUsed)
  if (normalized === capsule.modelUsed) return capsule
  // 归一前先留档原展示名，供史实追溯与回滚；已有原值则不覆盖。
  return {
    ...capsule,
    modelUsed: normalized,
    originalModelUsed: capsule.originalModelUsed ?? capsule.modelUsed,
  }
}

function sanitizeSavedArticle(value: unknown): SavedArticleItem | null {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.url !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.platform !== 'string' ||
    !isDate(value.savedAt)
  ) {
    return null
  }
  const rawTags = Array.isArray(value.tags)
    ? Array.from(
        new Set(
          value.tags
            .filter((tag): tag is string => typeof tag === 'string')
            .map((tag) => tag.trim().slice(0, 24))
            .filter(Boolean),
        ),
      ).slice(0, 12)
    : undefined
  const rawNote = typeof value.note === 'string' ? value.note.trim().slice(0, 2000) : undefined
  const rawOfflineStatus =
    value.offlineStatus === 'none' ||
    value.offlineStatus === 'saving' ||
    value.offlineStatus === 'ready' ||
    value.offlineStatus === 'failed'
      ? value.offlineStatus
      : undefined
  return {
    id: value.id,
    url: value.url,
    title: value.title,
    excerpt: typeof value.excerpt === 'string' ? value.excerpt : value.title,
    sourceLabel: typeof value.sourceLabel === 'string' ? value.sourceLabel : undefined,
    platform: value.platform as SourceItem['platform'],
    publishedAt: typeof value.publishedAt === 'string' ? value.publishedAt : value.savedAt,
    savedAt: value.savedAt,
    clusterId: typeof value.clusterId === 'string' ? value.clusterId : undefined,
    readAt: typeof value.readAt === 'string' && isDate(value.readAt) ? value.readAt : undefined,
    tags: rawTags && rawTags.length > 0 ? rawTags : undefined,
    note: rawNote ? rawNote : undefined,
    offlineStatus: rawOfflineStatus,
    offlineSavedAt:
      typeof value.offlineSavedAt === 'string' && isDate(value.offlineSavedAt)
        ? value.offlineSavedAt
        : undefined,
  }
}

function emptyWorkspace(now: Date): WorkspaceV1 {
  const seed = createSeedBaselines(defaultClusters, now)
  return {
    version: 1,
    updatedAt: now.toISOString(),
    trackings: seed.trackings,
    snapshots: seed.snapshots,
    changes: seed.changes,
    capsules: defaultCapsules.map((capsule) => ({ ...capsule })),
    customClusters: [],
    appendedSourcesByCluster: {},
    clusterOverrides: {},
    demoRefreshStepByCluster: {},
    savedArticles: [],
    labelVersion: MODEL_LABEL_VERSION,
  }
}

export function createWorkspaceFromSeeds(seedClusters: TopicCluster[], seedCapsules: PredictionCapsule[], now = new Date()): WorkspaceV1 {
  const seed = createSeedBaselines(seedClusters, now)
  return {
    version: 1,
    updatedAt: now.toISOString(),
    trackings: seed.trackings,
    snapshots: seed.snapshots,
    changes: seed.changes,
    capsules: seedCapsules.map((capsule) => ({ ...capsule })),
    customClusters: [],
    appendedSourcesByCluster: {},
    clusterOverrides: {},
    demoRefreshStepByCluster: {},
    savedArticles: [],
    labelVersion: MODEL_LABEL_VERSION,
  }
}

export function sanitizeWorkspace(raw: unknown, seedClusters: TopicCluster[] = defaultClusters, seedCapsules: PredictionCapsule[] = defaultCapsules, now = new Date()): WorkspaceV1 {
  if (raw === null || raw === undefined) return createWorkspaceFromSeeds(seedClusters, seedCapsules, now)
  validateWorkspaceStructure(raw)
  if (!isRecord(raw)) throw new Error(tr('common.invalidWorkbenchFormat'))
  const rawTrackings = isRecord(raw.trackings) ? raw.trackings : {}
  const trackings: Record<string, TopicTracking> = {}
  for (const [key, value] of Object.entries(rawTrackings)) {
    if (!isTracking(value)) continue
    const tracking = { ...value }
    if (tracking.status === 'paused' && tracking.mutedUntil && Date.parse(tracking.mutedUntil) <= now.getTime()) {
      tracking.status = 'watching'
      delete tracking.mutedUntil
    }
    trackings[key] = tracking
  }
  const snapshots = Array.isArray(raw.snapshots) ? raw.snapshots.filter((snapshot): snapshot is WorkspaceV1['snapshots'][number] => isRecord(snapshot) && snapshot.version === 1 && typeof snapshot.id === 'string' && typeof snapshot.topicId === 'string' && Array.isArray(snapshot.sourceIds)) : []
  const changes = Array.isArray(raw.changes) ? raw.changes.filter((change): change is WorkspaceV1['changes'][number] => isRecord(change) && typeof change.id === 'string' && typeof change.topicId === 'string' && typeof change.kind === 'string') : []
  const rawLabelVersion =
    typeof raw.labelVersion === 'number' && Number.isFinite(raw.labelVersion) ? raw.labelVersion : 0
  const needsLabelNormalization = rawLabelVersion < MODEL_LABEL_VERSION
  const capsules = Array.isArray(raw.capsules)
    ? raw.capsules
        .map((item) => sanitizeCapsule(item, needsLabelNormalization))
        .filter((capsule): capsule is PredictionCapsule => Boolean(capsule))
    : []
  const customClusters = Array.isArray(raw.customClusters) ? raw.customClusters.filter((cluster): cluster is TopicCluster => isRecord(cluster) && typeof cluster.id === 'string' && typeof cluster.headline === 'string') : []
  const appendedSourcesByCluster: Record<string, SourceItem[]> = {}
  if (isRecord(raw.appendedSourcesByCluster)) {
    for (const [clusterId, values] of Object.entries(raw.appendedSourcesByCluster)) {
      if (Array.isArray(values)) appendedSourcesByCluster[clusterId] = values.map(sanitizeSource).filter((source): source is SourceItem => Boolean(source))
    }
  }
  const result: WorkspaceV1 = {
    version: 1,
    updatedAt: isDate(raw.updatedAt) ? raw.updatedAt : now.toISOString(),
    trackings,
    snapshots,
    changes,
    ...(isRecord(raw.backendChangeReadAt) ? {
      backendChangeReadAt: Object.fromEntries(Object.entries(raw.backendChangeReadAt)
        .filter((entry): entry is [string, string] => entry[0].length > 0 && isDate(entry[1]))),
    } : {}),
    capsules,
    customClusters,
    appendedSourcesByCluster,
    clusterOverrides: isRecord(raw.clusterOverrides) ? raw.clusterOverrides as WorkspaceV1['clusterOverrides'] : {},
    demoRefreshStepByCluster: isRecord(raw.demoRefreshStepByCluster) ? Object.fromEntries(Object.entries(raw.demoRefreshStepByCluster).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]))) : {},
    savedArticles: Array.isArray(raw.savedArticles)
      ? raw.savedArticles
          .map(sanitizeSavedArticle)
          .filter((item): item is SavedArticleItem => Boolean(item))
      : [],
    reminderLastNotifiedDate: isDate(raw.reminderLastNotifiedDate) ? raw.reminderLastNotifiedDate : undefined,
    labelVersion: needsLabelNormalization ? MODEL_LABEL_VERSION : rawLabelVersion,
  }
  return result
}

function validateWorkspaceStructure(raw: unknown): void {
  const invalid = () => { throw new Error(tr('common.theWorkbenchArchiveStructureIs')) }
  if (!isRecord(raw) || raw.version !== 1) return invalid()
  for (const key of ['snapshots', 'changes', 'capsules', 'customClusters']) {
    if (!Array.isArray(raw[key])) return invalid()
  }
  if (!isRecord(raw.trackings) || !Object.values(raw.trackings).every(isTracking)) return invalid()
  for (const capsule of raw.capsules as unknown[]) {
    if (!sanitizeCapsule(capsule) || !isRecord(capsule)) return invalid()
    if (!['clusterHeadline', 'checkCriteria', 'confidenceLabel', 'createdAt'].every((key) => typeof capsule[key] === 'string')) return invalid()
    if (!['debate', 'swarm'].includes(String(capsule.originMode))) return invalid()
    for (const key of ['modelUsed', 'originalModelUsed', 'verificationNote', 'verifiedAt', 'snoozedUntil']) {
      if (capsule[key] !== undefined && typeof capsule[key] !== 'string') return invalid()
    }
    for (const key of ['evidenceUrls', 'missedVariables', 'verificationSourceIds']) {
      if (capsule[key] !== undefined && (!Array.isArray(capsule[key]) || !(capsule[key] as unknown[]).every((item) => typeof item === 'string'))) return invalid()
    }
  }
  for (const cluster of raw.customClusters as unknown[]) {
    if (!isRecord(cluster) || !['id', 'headline', 'neutralSummary', 'updatedAt', 'temperatureGapLabel'].every((key) => typeof cluster[key] === 'string')) return invalid()
    if (!Number.isFinite(cluster.heatIndex) || !Number.isFinite(cluster.temperatureGapScore) || typeof cluster.hasDebate !== 'boolean' || typeof cluster.hasSwarm !== 'boolean') return invalid()
    if (!['tags', 'sparkline24h', 'cnStances', 'enStances', 'sources'].every((key) => Array.isArray(cluster[key]))) return invalid()
    if (!(cluster.sources as unknown[]).every((source) => Boolean(sanitizeSource(source)))) return invalid()
    if (!(cluster.tags as unknown[]).every((tag) => typeof tag === 'string')) return invalid()
    if (!(cluster.sparkline24h as unknown[]).every((value) => typeof value === 'number' && Number.isFinite(value))) return invalid()
    for (const stance of [...cluster.cnStances as unknown[], ...cluster.enStances as unknown[]]) {
      if (!isRecord(stance) || typeof stance.stanceSummary !== 'string' || typeof stance.platform !== 'string' || !Number.isFinite(stance.heatShare) || !Number.isFinite(stance.sentimentScore) || !Array.isArray(stance.representativeQuotes)) return invalid()
      if (!stance.representativeQuotes.every((quote) => isRecord(quote) && ['text', 'sourceId', 'url'].every((key) => typeof quote[key] === 'string'))) return invalid()
    }
  }
  for (const snapshot of raw.snapshots as unknown[]) {
    if (!isRecord(snapshot) || snapshot.version !== 1 || !['id', 'topicId', 'createdAt', 'dominantNarrative'].every((key) => typeof snapshot[key] === 'string') || !Array.isArray(snapshot.sourceIds) || !snapshot.sourceIds.every((id) => typeof id === 'string')) return invalid()
    if (!['heatIndex', 'temperatureGapScore', 'cnSentimentAvg', 'enSentimentAvg'].every((key) => Number.isFinite(snapshot[key]))) return invalid()
  }
  for (const change of raw.changes as unknown[]) {
    if (!isRecord(change) || !['id', 'topicId', 'kind', 'summary', 'createdAt'].every((key) => typeof change[key] === 'string') || !Array.isArray(change.sourceIds) || !change.sourceIds.every((id) => typeof id === 'string')) return invalid()
  }
  if (raw.appendedSourcesByCluster !== undefined) {
    if (!isRecord(raw.appendedSourcesByCluster) || !Object.values(raw.appendedSourcesByCluster).every((items) => Array.isArray(items) && items.every((source) => Boolean(sanitizeSource(source))))) return invalid()
  }
  if (raw.clusterOverrides !== undefined) {
    if (!isRecord(raw.clusterOverrides)) return invalid()
    for (const override of Object.values(raw.clusterOverrides)) {
      if (!isRecord(override)) return invalid()
      if (['heatIndex', 'temperatureGapScore'].some((key) => override[key] !== undefined && !Number.isFinite(override[key]))) return invalid()
      if (['updatedAt', 'temperatureGapLabel'].some((key) => override[key] !== undefined && typeof override[key] !== 'string')) return invalid()
      if (override.sparkline24h !== undefined && (!Array.isArray(override.sparkline24h) || !override.sparkline24h.every((value) => typeof value === 'number' && Number.isFinite(value)))) return invalid()
      if (Object.keys(override).some((key) => !['heatIndex', 'temperatureGapScore', 'temperatureGapLabel', 'sparkline24h', 'updatedAt'].includes(key))) return invalid()
    }
  }
  if (raw.savedArticles !== undefined) {
    if (!Array.isArray(raw.savedArticles) || !raw.savedArticles.every((item) => Boolean(sanitizeSavedArticle(item)))) {
      return invalid()
    }
  }
}

export function getEffectiveClusters(workspace: WorkspaceV1, baseClusters: TopicCluster[]): TopicCluster[] {
  const all = [...baseClusters, ...workspace.customClusters]
  return all.map((cluster) => {
    const appended = workspace.appendedSourcesByCluster[cluster.id] ?? []
    const override = workspace.clusterOverrides[cluster.id] ?? {}
    return { ...cluster, ...override, sources: [...cluster.sources, ...appended] }
  })
}

export function getEffectiveTracking(
  workspace: WorkspaceV1,
  topicId: string,
  now = new Date(),
): TopicTracking {
  const existing = workspace.trackings[topicId]
  if (!existing) {
    return {
      topicId,
      status: 'untracked',
      pinned: false,
      createdAt: now.toISOString(),
    }
  }
  if (
    existing.status === 'paused' &&
    existing.mutedUntil &&
    Date.parse(existing.mutedUntil) <= now.getTime()
  ) {
    const { mutedUntil: _expired, ...rest } = existing
    return { ...rest, status: 'watching' }
  }
  return existing
}

export function getUnreadChangeCountForTopic(
  workspace: WorkspaceV1,
  topicId: string,
  now = new Date(),
): number {
  const tracking = getEffectiveTracking(workspace, topicId, now)
  if (tracking.status !== 'watching') return 0
  return workspace.changes.filter((change) => change.topicId === topicId && !change.readAt).length
}

export function getTotalUnreadWatchingChanges(workspace: WorkspaceV1, now = new Date()): number {
  return Object.keys(workspace.trackings).reduce(
    (sum, topicId) => sum + getUnreadChangeCountForTopic(workspace, topicId, now),
    0,
  )
}

/** Consume the same reconciled timeline the UI renders, including SQLite-only transitions. */
export function getWatchingTimelineUnreadCounts(workspace: WorkspaceV1, changes: WorkspaceV1['changes'], now = new Date()) {
  const byTopic: Record<string, number> = Object.create(null)
  const watching = new Set(Object.keys(workspace.trackings).filter(id => getEffectiveTracking(workspace, id, now).status === 'watching'))
  let total = 0
  for (const change of changes) {
    if (change.readAt || !watching.has(change.topicId)) continue
    byTopic[change.topicId] = (byTopic[change.topicId] ?? 0) + 1
    total++
  }
  return { byTopic, total }
}

export function getDueReviewCapsules(workspace: WorkspaceV1, settings?: Pick<SettingsV1, 'reminders'>, now = new Date()): PredictionCapsule[] {
  const onlyPinned = settings?.reminders.onlyPinnedTopics ?? false
  const filtered = workspace.capsules.filter((capsule) => {
    if (resolveReviewBucket(capsule, now) !== 'overdue' && resolveReviewBucket(capsule, now) !== 'due_today') return false
    return !onlyPinned || workspace.trackings[capsule.clusterId]?.pinned === true
  })
  return sortCapsulesByUrgency(filtered, now)
}

type WorkspaceListener = () => void
let workspaceState: WorkspaceV1 = emptyWorkspace(new Date())
let workspaceHydrated = false
let workspaceRevision = 0
let hydrationPromise: Promise<void> | undefined
let persistence: { status: SaveStatus; error?: string; recovery?: string } = { status: 'idle' }
const listeners = new Set<WorkspaceListener>()
let snapshot = { workspace: workspaceState, hydrated: workspaceHydrated, revision: workspaceRevision, persistence }

function emit(): void {
  workspaceRevision += 1
  snapshot = { workspace: workspaceState, hydrated: workspaceHydrated, revision: workspaceRevision, persistence }
  listeners.forEach((listener) => listener())
}

function repositoryForRuntime(): WorkspaceRepository {
  return getPlatformAdapter().workspace
}

const saver = createSerializedSave<WorkspaceV1>((value) => repositoryForRuntime().save(value), (status, error) => {
  persistence = { ...persistence, status, error }
  emit()
})

export const flushWorkspace = () => saver.flush()
function scheduleSave(): void { saver.schedule(workspaceState) }
export function retryWorkspaceSave(): void { if (!persistence.recovery) saver.retry() }

export async function hydrateWorkspaceStore(seedClusters = defaultClusters, seedCapsules = defaultCapsules): Promise<void> {
  if (workspaceHydrated) return
  if (hydrationPromise) return hydrationPromise
  hydrationPromise = (async () => {
    try {
      const raw = await repositoryForRuntime().load()
      workspaceState = sanitizeWorkspace(raw, seedClusters, seedCapsules)
      workspaceHydrated = true
      emit()
      if (raw == null || (raw.labelVersion ?? 0) < MODEL_LABEL_VERSION) scheduleSave()
    } catch (error) {
      workspaceState = createWorkspaceFromSeeds([], [])
      persistence = { status: 'error', recovery: error instanceof Error ? error.message : tr('common.failedToReadWorkbenchOriginal') }
      workspaceHydrated = true
      emit()
    } finally {
      hydrationPromise = undefined
    }
  })()
  return hydrationPromise
}

export function getWorkspaceSnapshot(): WorkspaceV1 { return workspaceState }
export function isWorkspaceHydrated(): boolean { return workspaceHydrated }
export function updateWorkspace(updater: (current: WorkspaceV1) => WorkspaceV1): void {
  if (!workspaceHydrated || persistence.recovery) return
  workspaceState = { ...updater(workspaceState), updatedAt: new Date().toISOString() }
  emit()
  scheduleSave()
}
export async function resetWorkspaceStore(seedClusters = defaultClusters, seedCapsules = defaultCapsules): Promise<void> {
  workspaceHydrated = false
  await saver.discardPending()
  try {
    await repositoryForRuntime().reset()
  } catch (error) {
    workspaceHydrated = true
    emit()
    throw error
  }
  workspaceState = createWorkspaceFromSeeds(seedClusters, seedCapsules)
  workspaceHydrated = true
  persistence = { status: 'idle' }
  emit()
  scheduleSave()
}

export function subscribeWorkspace(listener: WorkspaceListener): () => void { listeners.add(listener); return () => listeners.delete(listener) }
export function useWorkspace() {
  return useSyncExternalStore(subscribeWorkspace, () => snapshot, () => snapshot)
}
