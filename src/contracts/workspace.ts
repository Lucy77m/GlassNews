import type { PredictionCapsule, SourceItem, TopicCluster } from './glassnews'
import type { OfflineSnapshotStatus } from './r8'

export type TopicTrackingStatus = 'untracked' | 'watching' | 'paused' | 'resolved' | 'closed'

export interface TopicTracking {
  topicId: string
  status: TopicTrackingStatus
  pinned: boolean
  createdAt: string
  lastSeenAt?: string
  lastChangedAt?: string
  mutedUntil?: string
  resolvedAt?: string
}

export type TopicSnapshotTrigger =
  | 'seed'
  | 'manual_save'
  | 'source_captured'
  | 'feed_sync'
  | 'demo_refresh'
  | 'debate_checkpoint'
  | 'swarm_checkpoint'

export interface TopicSnapshot {
  id: string
  topicId: string
  version: 1
  trigger: TopicSnapshotTrigger
  createdAt: string
  heatIndex: number
  temperatureGapScore: number
  cnSentimentAvg: number
  enSentimentAvg: number
  sourceIds: string[]
  dominantNarrative: string
  debateVerdictHash?: string
}

export type TopicChangeKind =
  | 'new_sources'
  | 'source_removed'
  | 'temperature_shift'
  | 'volume_shift'
  | 'sentiment_shift'
  | 'narrative_shift'
  | 'debate_changed'
  | 'prediction_affected'

export interface TopicChange {
  id: string
  topicId: string
  fromSnapshotId: string
  toSnapshotId: string
  kind: TopicChangeKind
  summary: string
  beforeValue?: string
  afterValue?: string
  magnitude?: number
  direction?: 'up' | 'down' | 'stable' | 'reversed'
  sourceIds: string[]
  evidenceQuality: 'anchored' | 'insufficient'
  createdAt: string
  readAt?: string
}

export type ReviewQueueBucket = 'overdue' | 'due_today' | 'upcoming' | 'snoozed' | 'verified' | 'unclear' | 'invalid_date'

export type TopicClusterRuntimeOverride = Partial<
  Pick<TopicCluster, 'headline' | 'domainTheme' | 'heatIndex' | 'temperatureGapScore' | 'temperatureGapLabel' | 'sparkline24h' | 'updatedAt'>
>

export interface SavedArticleItem {
  sourceLabel?: string
  id: string
  url: string
  title: string
  excerpt: string
  platform: SourceItem['platform']
  publishedAt: string
  savedAt: string
  clusterId?: string
  readAt?: string
  tags?: string[]
  note?: string
  offlineStatus?: OfflineSnapshotStatus
  offlineSavedAt?: string
}

export interface WorkspaceV1 {
  version: 1
  updatedAt: string
  trackings: Record<string, TopicTracking>
  snapshots: TopicSnapshot[]
  changes: TopicChange[]
  /** Local read receipts for native timeline rows. No second copy of the transition. */
  backendChangeReadAt?: Record<string, string>
  capsules: PredictionCapsule[]
  customClusters: TopicCluster[]
  appendedSourcesByCluster: Record<string, SourceItem[]>
  clusterOverrides: Record<string, TopicClusterRuntimeOverride>
  demoRefreshStepByCluster: Record<string, number>
  savedArticles?: SavedArticleItem[]
  reminderLastNotifiedDate?: string
  /** 模型展示名归一版本；缺失或 <2 时水合会一次性归一并回写。 */
  labelVersion?: number
}
