import type { DatabaseSync } from 'node:sqlite'
import { manifest as inventory, type Evidence } from './backend/backup-evidence'
import type { CurationPayload } from './backend/topic-curation-payload'
import type { BackupDocCoverage, DocRestorePlan } from './backup-docs'
import { BACKUP_FORMAT } from './backup-sanitize'

/**
 * GlassNews 工作台备份 v1–v4 类型契约（由 backup-service 门面统一再导出）。
 */

export interface BackupFeedRow {
  id: string
  url: string
  title: string | null
  enabled: number
  last_synced_at: string | null
  last_error: string | null
}

export interface BackupDebateRunRow {
  id: string
  topic_id: string
  provider_id: string
  provider_kind: string
  model: string
  status: string
  started_at: string
  completed_at: string | null
  duration_ms: number | null
  output_json: string | null
  error_code: string | null
  error_message: string | null
}

export interface BackupGitHubTrackedRepoRow {
  key: string
  repo_json: string
  tags_json: string
  note: string
  release_ids_json: string | null
  unread_json: string
}

export interface BackupGitHubRepoSnapshotRow {
  id: number
  repo_key: string
  captured_at: string
  stars: number
}

export interface BackupReadItemRow {
  item_key: string
  kind: string
  read_at: string
}

export interface BackupArticleHighlightRow {
  id: string
  article_url: string
  normalized_url: string
  article_title: string
  platform: string
  source_label: string | null
  block_index: number
  start_offset: number
  end_offset: number
  quote_text: string
  prefix_text: string
  suffix_text: string
  color: string
  note: string
  /** R23：批注语义分类（旧备份缺省按 quote 处理）。 */
  category?: string
  /** R34：间隔回顾计数与调度字段（旧备份缺省按未复习处理）。 */
  review_count?: number
  last_reviewed_at?: string | null
  next_review_at?: string | null
  review_muted?: number
  created_at: string
  updated_at: string
}

export interface BackupReadingProgressRow {
  normalized_url: string
  article_url: string
  scroll_ratio: number
  block_index: number
  scroll_top: number
  updated_at: string
}

export interface BackupDailyBriefingRow {
  id: string
  date_key: string
  generated_at: string
  since_at: string | null
  payload_json: string
  ai_lead: string | null
}

export interface BackupSwarmRunRow {
  id: string
  topic_id: string
  provider_id: string
  provider_kind: string
  model: string
  status: string
  depth: string
  parent_run_id: string | null
  shock_hour: number
  token_budget: number
  tokens_used: number
  usage_estimated: number
  started_at: string
  completed_at: string | null
  duration_ms: number | null
  payload_json: string | null
  error_code: string | null
  error_message: string | null
}

export interface BackupSwarmInterviewRow {
  id: string
  run_id: string
  cohort_id: string
  cluster_id: string
  question: string
  answer: string
  cited_source_ids_json: string
  tokens_used?:number
  usage_estimated?:number
  token_budget?:number
  step_hour: number
  model: string
  created_at: string
}

export interface GlassNewsBackupV1 {
  format: typeof BACKUP_FORMAT
  schemaVersion: 1
  exportedAt: string
  appVersion: string
  secretFree: true
  data: {
    settings: Record<string, unknown> | null
    workspace: Record<string, unknown> | null
    feeds: BackupFeedRow[]
    debateRuns: BackupDebateRunRow[]
    githubTrackedRepos: BackupGitHubTrackedRepoRow[]
    githubRepoSnapshots: BackupGitHubRepoSnapshotRow[]
    readItems: BackupReadItemRow[]
  }
}

export interface GlassNewsBackupV2 {
  format: typeof BACKUP_FORMAT
  schemaVersion: 2
  exportedAt: string
  appVersion: string
  secretFree: true
  data: {
    settings: Record<string, unknown> | null
    workspace: Record<string, unknown> | null
    feeds: BackupFeedRow[]
    debateRuns: BackupDebateRunRow[]
    githubTrackedRepos: BackupGitHubTrackedRepoRow[]
    githubRepoSnapshots: BackupGitHubRepoSnapshotRow[]
    readItems: BackupReadItemRow[]
    articleHighlights: BackupArticleHighlightRow[]
    readingProgress: BackupReadingProgressRow[]
    dailyBriefings: BackupDailyBriefingRow[]
  }
}

export interface GlassNewsBackupV3 {
  format: typeof BACKUP_FORMAT
  schemaVersion: 3
  exportedAt: string
  appVersion: string
  secretFree: true
  data: {
    settings: Record<string, unknown> | null
    workspace: Record<string, unknown> | null
    feeds: BackupFeedRow[]
    debateRuns: BackupDebateRunRow[]
    githubTrackedRepos: BackupGitHubTrackedRepoRow[]
    githubRepoSnapshots: BackupGitHubRepoSnapshotRow[]
    readItems: BackupReadItemRow[]
    articleHighlights: BackupArticleHighlightRow[]
    readingProgress: BackupReadingProgressRow[]
    dailyBriefings: BackupDailyBriefingRow[]
    swarmRuns: BackupSwarmRunRow[]
    swarmInterviews: BackupSwarmInterviewRow[]
  }
}

export interface BackupTopicDossierRow {
  id: string
  title: string
  angle_note: string
  target_platform: string
  status: string
  tags_json: string
  draft_markdown: string
  created_at: string
  updated_at: string
}

export interface BackupDossierItemRow {
  id: string
  dossier_id: string
  item_kind: string
  entity_id: string
  title: string
  url: string | null
  excerpt: string
  user_note: string
  sort_order: number
  added_at: string
}

export interface BackupDossierDraftRow {
  id: string
  dossier_id: string
  mode: string
  target_platform: string
  provider_id: string
  provider_kind: string
  model: string
  status: string
  token_budget: number
  tokens_used: number
  usage_estimated: number
  payload_json: string | null
  error_code: string | null
  error_message: string | null
  started_at: string
  completed_at: string | null
  duration_ms: number | null
}

export interface BackupDossiersBlock {
  topicDossiers: BackupTopicDossierRow[]
  dossierItems: BackupDossierItemRow[]
  dossierDrafts: BackupDossierDraftRow[]
}

export interface BackupWebWatchSourceRow {
  id: string
  name: string
  page_url: string
  item_selector: string
  title_selector: string
  link_selector: string
  summary_selector: string
  date_selector: string
  category: string
  region: string
  enabled: number
  last_synced_at: string | null
  last_success_at: string | null
  last_error: string | null
  consecutive_failures: number
  cooldown_until: string | null
  item_count: number
  created_at: string
  updated_at: string
}

export interface BackupSearchWatchFeedRow {
  id: string
  name: string
  query: string
  exclude_terms_json: string
  provider: string
  custom_template_url: string
  language: string
  freshness_days: number
  category: string
  region: string
  enabled: number
  daily_quota_limit: number
  daily_requests_used: number
  quota_date: string
  last_synced_at: string | null
  last_success_at: string | null
  last_error: string | null
  consecutive_failures: number
  cooldown_until: string | null
  item_count: number
  created_at: string
  updated_at: string
}

export interface BackupCopilotSessionRow {
  id: string
  title: string
  scope_kind: string
  scope_entity_id: string | null
  scope_url: string | null
  created_at: string
  updated_at: string
}

export interface BackupCopilotMessageRow {
  id: string
  session_id: string
  role: string
  mode: string
  content: string
  citations_json: string
  provider_id: string
  model: string
  status: string
  token_budget: number
  tokens_used: number
  usage_estimated: number
  error_code: string | null
  error_message: string | null
  created_at: string
}

export interface BackupR20Block {
  webWatchSources: BackupWebWatchSourceRow[]
  searchWatchFeeds: BackupSearchWatchFeedRow[]
  copilotSessions: BackupCopilotSessionRow[]
  copilotMessages: BackupCopilotMessageRow[]
}

export interface BackupFeedGroupRow {
  id: string
  name: string
  parent_id: string | null
  sort_order: number
  source: string
  created_at: string
  updated_at: string
}

export interface BackupFeedGroupMemberRow {
  group_id: string
  feed_url: string
  feed_title: string
  created_at: string
}

export interface BackupFeedSyncAccountRow {
  id: string
  provider: string
  name: string
  base_url: string
  username: string
  enabled: number
  allow_lan_self_hosted: number
  last_synced_at: string | null
  last_success_at: string | null
  last_error: string | null
  consecutive_failures: number
  cooldown_until: string | null
  item_count: number
  created_at: string
  updated_at: string
}

export interface BackupAudioPlaybackStateRow {
  audio_url: string
  kind: string
  position_sec: number
  duration_sec: number
  rate: number
  updated_at: string
}

export interface BackupWeeklyReviewRow {
  id: string
  week_key: string
  range_start: string
  range_end: string
  generated_at: string
  payload_json: string
  topic_ids_json: string
}

export interface BackupLocalSyncTombstoneRow {
  entity_kind: string
  entity_id: string
  deleted_at: string
  device_id: string
}

export interface BackupLocalSyncRunRow {
  id: string
  mode: string
  status: string
  started_at: string
  completed_at: string | null
  stats_json: string
  error_message: string | null
}

export interface BackupR21Block {
  feedGroups: BackupFeedGroupRow[]
  feedGroupMembers: BackupFeedGroupMemberRow[]
  feedSyncAccounts: BackupFeedSyncAccountRow[]
  audioPlaybackState: BackupAudioPlaybackStateRow[]
  weeklyReviews: BackupWeeklyReviewRow[]
  localSyncTombstones: BackupLocalSyncTombstoneRow[]
  localSyncRuns: BackupLocalSyncRunRow[]
}

export interface BackupSavedSearchRow {
  id: string
  name: string
  query: string
  scope: string
  filters_json: string
  pinned: number
  created_at: string
  updated_at: string
}

export interface BackupTopicCurationOverrideRow {
  id: string
  kind: string
  source_id: string | null
  from_topic_id: string
  to_topic_id: string
  reason: string
  active: number
  created_at: string
  reverted_at: string | null
  /** R43: what an undo needs. Ids and the topic's public labels only. Missing in older backups. */
  undo?: CurationPayload
}

export interface BackupLocalImportedDocRow {
  id: string
  doc_url: string
  file_name: string
  format: string
  title: string
  blocks_json: string
  plain_text: string
  byte_size: number
  /** R34：PDF / .eml 扩展元信息（旧备份缺省）。 */
  author?: string | null
  published_at?: string | null
  page_count?: number | null
  source_meta_json?: string
  created_at: string
  updated_at: string
}

export interface BackupR23Block {
  savedSearches: BackupSavedSearchRow[]
  topicCurationOverrides: BackupTopicCurationOverrideRow[]
  localImportedDocs: BackupLocalImportedDocRow[]
  /** R43: how many documents existed and why some were left out. Missing in older backups. */
  localImportedDocsCoverage?: BackupDocCoverage
  /** Set while reading a backup that has no document list at all. Never written to a file. */
  localImportedDocsMissing?: true
}

export interface GlassNewsBackupV4 extends Omit<GlassNewsBackupV3,'schemaVersion'|'data'> {
  schemaVersion: 4
  manifest: ReturnType<typeof inventory>
  data: GlassNewsBackupV3['data'] & {
    evidence?: Evidence
    dossiers?: BackupDossiersBlock
    r20?: BackupR20Block
    r21?: BackupR21Block
    r23?: BackupR23Block
  }
}

export interface BackupCounts {
  feeds: number
  debateRuns: number
  githubTrackedRepos: number
  githubRepoSnapshots: number
  readItems: number
  articleHighlights: number
  readingProgress: number
  dailyBriefings: number
  swarmRuns: number
  swarmInterviews: number
  hasSettings: boolean
  hasWorkspace: boolean
}

export interface BackupExportResult {
  ok: boolean
  canceled?: boolean
  filePath?: string
  bytes?: number
  counts?: BackupCounts
  /** Documents left out by the caps, so the caller can say so. */
  skippedDocs?: number
  error?: string
}

export interface BackupImportResult {
  ok: boolean
  canceled?: boolean
  filePath?: string
  backupDir?: string
  restoredAt?: string
  counts?: BackupCounts
  /** What happened to local documents. The preview shows the same plan. */
  documents?: DocRestorePlan
  rolledBack?: boolean
  /** Present only on the additive mobile v4 import path. */
  mobileSubsetRecords?: number
  error?: string
}

export interface RestoreOptions {
  /** Internal test hook to simulate a mid-restore failure and verify .bak rollback */
  failBeforeFileWrite?: boolean
  /** Optional override for database instance (used in unit tests) */
  dbInstance?: DatabaseSync
}

export function summarizeBackupCounts(backup: GlassNewsBackupV4): BackupCounts {
  return {
    feeds: backup.data.feeds.length,
    debateRuns: backup.data.debateRuns.length,
    githubTrackedRepos: backup.data.githubTrackedRepos.length,
    githubRepoSnapshots: backup.data.githubRepoSnapshots.length,
    readItems: backup.data.readItems.length,
    articleHighlights: backup.data.articleHighlights.length,
    readingProgress: backup.data.readingProgress.length,
    dailyBriefings: backup.data.dailyBriefings.length,
    swarmRuns: backup.data.swarmRuns.length,
    swarmInterviews: backup.data.swarmInterviews.length,
    hasSettings: backup.data.settings !== null,
    hasWorkspace: backup.data.workspace !== null,
  }
}
