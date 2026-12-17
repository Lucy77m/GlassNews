import { app, dialog, type BrowserWindow } from 'electron'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { closeDatabase, getDatabase, getDatabasePath, invalidateDatabaseRevision, type DbRow } from './backend/database'
import { rebuildSearchIndex } from './backend/search-index'
import { getSettingsPath, readStoredSettings } from './settings-service'
import { getWorkspacePath, readStoredWorkspace } from './workspace-service'

import { conflicts, exportEvidence, insertEvidence, manifest as inventory, orderRuns, remap, validateEvidence, type Evidence } from './backend/backup-evidence'

export const BACKUP_FORMAT = 'glassnews-backup' as const
export const BACKUP_SCHEMA_VERSION = 4 as const
export const SUPPORTED_BACKUP_SCHEMA_VERSIONS = [1, 2, 3, 4] as const
export const MAX_BACKUP_FILE_BYTES = 50 * 1024 * 1024 // 50 MiB

const SECRET_KEY_PATTERN =
  /api[_-]?key|secret|token|password|passwd|credential|authorization|cookie|private[_-]?key|access[_-]?key|github[_-]?pat/i

const SECRET_VALUE_PATTERN =
  /(?:^|[\s=:"'?&])(?:Bearer\s+[A-Za-z0-9._\-+/=]{8,}|sk-[A-Za-z0-9_\-]{12,}|ghp_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_\-]{12,}|AIza[0-9A-Za-z\-_]{20,})/

const SENSITIVE_QUERY_PARAM_PATTERN =
  /^(?:api[_-]?key|apikey|token|access[_-]?token|private[_-]?token|secret|password|passwd|auth|key)$/i

export function sanitizeBackupUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.username || parsed.password) {
      parsed.username = ''
      parsed.password = ''
    }
    const keysToDelete: string[] = []
    parsed.searchParams.forEach((value, key) => {
      if (SENSITIVE_QUERY_PARAM_PATTERN.test(key) || SECRET_VALUE_PATTERN.test(value)) {
        keysToDelete.push(key)
      }
    })
    for (const key of keysToDelete) {
      parsed.searchParams.delete(key)
    }
    return parsed.toString()
  } catch {
    return SECRET_VALUE_PATTERN.test(trimmed) ? '' : trimmed
  }
}

const WEBHOOK_URL_REDACTION_PATTERNS: RegExp[] = [
  /https?:\/\/open\.(?:feishu|larksuite)\.(?:cn|com)\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9-]+/gi,
  /https?:\/\/oapi\.dingtalk\.com\/robot\/send\?[^\s"'<>]+/gi,
  /https?:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?[^\s"'<>]+/gi,
  /https?:\/\/api\.telegram\.org\/bot\d+:[A-Za-z0-9_-]+[^\s"'<>]*/gi,
  /https?:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/gi,
  /https?:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]+/gi,
  /https?:\/\/api\.day\.app\/[A-Za-z0-9_-]+/gi,
  /https?:\/\/ntfy\.sh\/[A-Za-z0-9_/-]+/gi,
]

export function redactWebhookUrls(input: string): string {
  let out = input
  for (const pattern of WEBHOOK_URL_REDACTION_PATTERNS) {
    out = out.replace(pattern, '[REDACTED_WEBHOOK_URL]')
  }
  return out
}

function redactNullableSecretText(value: string | null): string | null {
  if (value == null) return null
  return redactWebhookUrls(value)
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}\b/gi, '$1[REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_-]{8,})\b/g, 'sk-[REDACTED]')
    .replace(/\b(ghp_[A-Za-z0-9]{8,})\b/g, 'ghp_[REDACTED]')
    .replace(/\b(github_pat_[A-Za-z0-9_]{8,})\b/g, 'github_pat_[REDACTED]')
    .replace(/\b(glpat-[A-Za-z0-9_-]{8,})\b/g, 'glpat-[REDACTED]')
    .replace(/\b(AIza[0-9A-Za-z\-_]{20,})\b/g, 'AIza[REDACTED]')
    .replace(
      /(["']?(?:api[_-]?key|authorization|x-api-key|secret|token|password)["']?\s*[:=]\s*["']?)([^\s"',}\]]{6,})/gi,
      '$1[REDACTED]',
    )
}

function sanitizeSwarmPayloadJson(raw: string | null): string | null {
  if (raw == null) return null
  // 推演文档是 JSON 文本：做密钥样式文本脱敏，保持 JSON 结构仍可解析。
  return redactNullableSecretText(raw)
}

function sanitizeBriefingPayloadJson(rawJson: string): string {
  try {
    const parsed = JSON.parse(rawJson) as unknown
    if (!isPlainObject(parsed)) return '{}'
    const cleaned = stripSecretsDeep(parsed) as Record<string, unknown>
    if (typeof cleaned.aiPolishedLead === 'string') {
      cleaned.aiPolishedLead = redactNullableSecretText(cleaned.aiPolishedLead) ?? ''
    }
    if (typeof cleaned.leadSummary === 'string') {
      cleaned.leadSummary = redactNullableSecretText(cleaned.leadSummary) ?? ''
    }
    if (Array.isArray(cleaned.topTopics)) {
      cleaned.topTopics = cleaned.topTopics.map((entry) => {
        if (!isPlainObject(entry)) return entry
        return {
          ...entry,
          ...(typeof entry.leadUrl === 'string' ? { leadUrl: sanitizeBackupUrl(entry.leadUrl) } : {}),
        }
      })
    }
    if (Array.isArray(cleaned.keywordHits)) {
      cleaned.keywordHits = cleaned.keywordHits.map((entry) => {
        if (!isPlainObject(entry)) return entry
        return {
          ...entry,
          ...(typeof entry.url === 'string' ? { url: sanitizeBackupUrl(entry.url) } : {}),
        }
      })
    }
    if (Array.isArray(cleaned.githubReleases)) {
      cleaned.githubReleases = cleaned.githubReleases.map((entry) => {
        if (!isPlainObject(entry)) return entry
        return {
          ...entry,
          ...(typeof entry.url === 'string' ? { url: sanitizeBackupUrl(entry.url) } : {}),
        }
      })
    }
    return JSON.stringify(cleaned)
  } catch {
    return '{}'
  }
}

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

export interface GlassNewsBackupV4 extends Omit<GlassNewsBackupV3,'schemaVersion'|'data'> {
  schemaVersion: 4
  manifest: ReturnType<typeof inventory>
  data: GlassNewsBackupV3['data'] & {
    evidence?: Evidence
    dossiers?: BackupDossiersBlock
    r20?: BackupR20Block
    r21?: BackupR21Block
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
  error?: string
}

export interface BackupImportResult {
  ok: boolean
  canceled?: boolean
  filePath?: string
  backupDir?: string
  restoredAt?: string
  counts?: BackupCounts
  rolledBack?: boolean
  error?: string
}

export interface RestoreOptions {
  /** Internal test hook to simulate a mid-restore failure and verify .bak rollback */
  failBeforeFileWrite?: boolean
  /** Optional override for database instance (used in unit tests) */
  dbInstance?: DatabaseSync
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function atomicWriteUtf8(filePath: string, content: string): void {
  const dir = dirname(filePath)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const tempPath = `${filePath}.tmp.${process.pid}.${Date.now()}`
  try {
    writeFileSync(tempPath, content, 'utf8')
    renameSync(tempPath, filePath)
  } catch (error) {
    try {
      rmSync(tempPath, { force: true })
    } catch {
      // Ignore temp cleanup failure
    }
    throw error
  }
}

export function stripSecretsDeep<T>(value: T): T {
  if (typeof value === 'string') {
    const redacted = redactWebhookUrls(value)
    if (redacted !== value) return redacted as unknown as T
    if (SECRET_VALUE_PATTERN.test(value)) {
      return '' as unknown as T
    }
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripSecretsDeep(item)) as unknown as T
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(value)) {
      if (SECRET_KEY_PATTERN.test(key)) {
        continue
      }
      if (key === 'automation') {
        out[key] = sanitizeAutomationForBackup(val)
        continue
      }
      if (key === 'vault') {
        out[key] = sanitizeVaultForBackup(val)
        continue
      }
      if (key === 'tts' && isPlainObject(val)) {
        const cleanTts = stripSecretsDeep(val) as Record<string, unknown>
        delete cleanTts.apiKey
        cleanTts.hasLocalKeyConfigured = false
        cleanTts.hasCloudKeyConfigured = false
        out[key] = cleanTts
        continue
      }
      if (key === 'searchProviders' && isPlainObject(val)) {
        const cleanProviders = stripSecretsDeep(val) as Record<string, unknown>
        delete cleanProviders.apiKey
        out[key] = cleanProviders
        continue
      }
      if (key === 'smtp' && isPlainObject(val)) {
        const cleanSmtp = stripSecretsDeep(val) as Record<string, unknown>
        delete cleanSmtp.password
        delete cleanSmtp.pass
        cleanSmtp.hasPasswordConfigured = false
        out[key] = cleanSmtp
        continue
      }
      if (key === 'sync' && isPlainObject(val)) {
        const cleanSync = stripSecretsDeep(val) as Record<string, unknown>
        cleanSync.hasPassphraseConfigured = false
        if (isPlainObject(cleanSync.webdav)) {
          const webdav = { ...cleanSync.webdav }
          delete webdav.password
          delete webdav.secret
          webdav.hasSecretConfigured = false
          cleanSync.webdav = webdav
        }
        out[key] = cleanSync
        continue
      }
      out[key] = stripSecretsDeep(val)
    }
    return out as T
  }
  return value
}

function sanitizeVaultForBackup(value: unknown): unknown {
  if (!isPlainObject(value)) return stripSecretsDeep(value)
  const cleaned = stripSecretsDeep(value) as Record<string, unknown>
  if (isPlainObject(cleaned.siyuan)) {
    const siyuan = { ...cleaned.siyuan }
    delete siyuan.token
    delete siyuan.apiToken
    siyuan.hasTokenConfigured = false
    cleaned.siyuan = siyuan
  }
  return cleaned
}

function sanitizeAutomationForBackup(value: unknown): unknown {
  if (!isPlainObject(value)) return stripSecretsDeep(value)
  const cleaned = stripSecretsDeep(value) as Record<string, unknown>
  if (Array.isArray(cleaned.webhooks)) {
    cleaned.webhooks = cleaned.webhooks.map((item) =>
      isPlainObject(item) ? { ...item, hasSecretConfigured: false } : item,
    )
  }
  return cleaned
}

function safeQueryAll<T extends DbRow>(db: DatabaseSync, sql: string): T[] {
  return db.prepare(sql).all() as T[]
}

function readWorkspaceForBackup(db: DatabaseSync): Record<string, unknown> | null {
  const row=db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()
  const payload:unknown=row ? JSON.parse(String(row.payload)) : readStoredWorkspace()
  if(payload==null) return null
  if(!isPlainObject(payload)) throw Error('工作台内容损坏，已停止导出')
  return payload
}

function summarizeBackupCounts(backup: GlassNewsBackupV4): BackupCounts {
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

function exportR20Block(db: DatabaseSync): BackupR20Block | undefined {
  const hasTable = (name: string) =>
    Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))
  if (!hasTable('web_watch_sources') || !hasTable('search_watch_feeds')) return undefined
  const webWatchSources = safeQueryAll(
    db,
    `SELECT id, name, page_url, item_selector, title_selector, link_selector, summary_selector,
            date_selector, category, region, enabled, last_synced_at, last_success_at, last_error,
            consecutive_failures, cooldown_until, item_count, created_at, updated_at
     FROM web_watch_sources ORDER BY updated_at DESC`,
  ).map((row): BackupWebWatchSourceRow => ({
    id: String(row.id ?? ''),
    name: redactNullableSecretText(String(row.name ?? '')) ?? '',
    page_url: sanitizeBackupUrl(String(row.page_url ?? '')),
    item_selector: String(row.item_selector ?? ''),
    title_selector: String(row.title_selector ?? ''),
    link_selector: String(row.link_selector ?? ''),
    summary_selector: String(row.summary_selector ?? ''),
    date_selector: String(row.date_selector ?? ''),
    category: String(row.category ?? 'hot'),
    region: String(row.region ?? 'cn'),
    enabled: Number(row.enabled ?? 1) ? 1 : 0,
    last_synced_at: row.last_synced_at == null ? null : String(row.last_synced_at),
    last_success_at: row.last_success_at == null ? null : String(row.last_success_at),
    last_error: row.last_error == null ? null : redactNullableSecretText(String(row.last_error)),
    consecutive_failures: Number(row.consecutive_failures ?? 0),
    cooldown_until: row.cooldown_until == null ? null : String(row.cooldown_until),
    item_count: Number(row.item_count ?? 0),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  }))
  const searchWatchFeeds = safeQueryAll(
    db,
    `SELECT id, name, query, exclude_terms_json, provider, custom_template_url, language,
            freshness_days, category, region, enabled, daily_quota_limit, daily_requests_used,
            quota_date, last_synced_at, last_success_at, last_error, consecutive_failures,
            cooldown_until, item_count, created_at, updated_at
     FROM search_watch_feeds ORDER BY updated_at DESC`,
  ).map((row): BackupSearchWatchFeedRow => ({
    id: String(row.id ?? ''),
    name: redactNullableSecretText(String(row.name ?? '')) ?? '',
    query: redactNullableSecretText(String(row.query ?? '')) ?? '',
    exclude_terms_json: String(row.exclude_terms_json ?? '[]'),
    provider: String(row.provider ?? 'bing-news-rss'),
    custom_template_url: sanitizeBackupUrl(String(row.custom_template_url ?? '')),
    language: String(row.language ?? 'zh-CN'),
    freshness_days: Number(row.freshness_days ?? 7),
    category: String(row.category ?? 'hot'),
    region: String(row.region ?? 'cn'),
    enabled: Number(row.enabled ?? 1) ? 1 : 0,
    daily_quota_limit: Number(row.daily_quota_limit ?? 20),
    daily_requests_used: Number(row.daily_requests_used ?? 0),
    quota_date: String(row.quota_date ?? ''),
    last_synced_at: row.last_synced_at == null ? null : String(row.last_synced_at),
    last_success_at: row.last_success_at == null ? null : String(row.last_success_at),
    last_error: row.last_error == null ? null : redactNullableSecretText(String(row.last_error)),
    consecutive_failures: Number(row.consecutive_failures ?? 0),
    cooldown_until: row.cooldown_until == null ? null : String(row.cooldown_until),
    item_count: Number(row.item_count ?? 0),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  }))
  const copilotSessions = hasTable('copilot_sessions')
    ? safeQueryAll(
        db,
        'SELECT id, title, scope_kind, scope_entity_id, scope_url, created_at, updated_at FROM copilot_sessions ORDER BY updated_at DESC',
      ).map((row): BackupCopilotSessionRow => ({
        id: String(row.id ?? ''),
        title: redactNullableSecretText(String(row.title ?? '')) ?? '',
        scope_kind: String(row.scope_kind ?? 'query'),
        scope_entity_id: row.scope_entity_id == null ? null : String(row.scope_entity_id),
        scope_url: row.scope_url == null ? null : sanitizeBackupUrl(String(row.scope_url)),
        created_at: String(row.created_at ?? ''),
        updated_at: String(row.updated_at ?? ''),
      }))
    : []
  const copilotMessages = hasTable('copilot_messages')
    ? safeQueryAll(
        db,
        `SELECT id, session_id, role, mode, content, citations_json, provider_id, model, status,
                token_budget, tokens_used, usage_estimated, error_code, error_message, created_at
         FROM copilot_messages ORDER BY created_at ASC`,
      ).map((row): BackupCopilotMessageRow => ({
        id: String(row.id ?? ''),
        session_id: String(row.session_id ?? ''),
        role: String(row.role ?? 'assistant'),
        mode: String(row.mode ?? 'local_evidence'),
        content: redactNullableSecretText(String(row.content ?? '')) ?? '',
        citations_json: redactNullableSecretText(String(row.citations_json ?? '[]')) ?? '[]',
        provider_id: String(row.provider_id ?? ''),
        model: String(row.model ?? ''),
        status: String(row.status ?? 'completed'),
        token_budget: Number(row.token_budget ?? 0),
        tokens_used: Number(row.tokens_used ?? 0),
        usage_estimated: Number(row.usage_estimated ?? 0) ? 1 : 0,
        error_code: row.error_code == null ? null : String(row.error_code),
        error_message: row.error_message == null ? null : redactNullableSecretText(String(row.error_message)),
        created_at: String(row.created_at ?? ''),
      }))
    : []
  return { webWatchSources, searchWatchFeeds, copilotSessions, copilotMessages }
}

function exportR21Block(db: DatabaseSync): BackupR21Block | undefined {
  const hasTable = (name: string) =>
    Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))
  if (!hasTable('feed_groups') || !hasTable('weekly_reviews')) return undefined
  const feedGroups = safeQueryAll(
    db,
    'SELECT id, name, parent_id, sort_order, source, created_at, updated_at FROM feed_groups ORDER BY sort_order ASC, id ASC',
  ).map((row): BackupFeedGroupRow => ({
    id: String(row.id ?? ''),
    name: redactNullableSecretText(String(row.name ?? '')) ?? '',
    parent_id: row.parent_id == null ? null : String(row.parent_id),
    sort_order: Number(row.sort_order ?? 0),
    source: String(row.source ?? 'manual'),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  }))
  const feedGroupMembers = hasTable('feed_group_members')
    ? safeQueryAll(
        db,
        'SELECT group_id, feed_url, feed_title, created_at FROM feed_group_members ORDER BY created_at ASC',
      ).map((row): BackupFeedGroupMemberRow => ({
        group_id: String(row.group_id ?? ''),
        feed_url: sanitizeBackupUrl(String(row.feed_url ?? '')),
        feed_title: redactNullableSecretText(String(row.feed_title ?? '')) ?? '',
        created_at: String(row.created_at ?? ''),
      }))
    : []
  const feedSyncAccounts = hasTable('feed_sync_accounts')
    ? safeQueryAll(
        db,
        `SELECT id, provider, name, base_url, username, enabled, allow_lan_self_hosted, last_synced_at,
                last_success_at, last_error, consecutive_failures, cooldown_until, item_count, created_at, updated_at
         FROM feed_sync_accounts ORDER BY updated_at DESC`,
      ).map((row): BackupFeedSyncAccountRow => ({
        id: String(row.id ?? ''),
        provider: String(row.provider ?? 'freshrss'),
        name: redactNullableSecretText(String(row.name ?? '')) ?? '',
        base_url: sanitizeBackupUrl(String(row.base_url ?? '')),
        username: String(row.username ?? ''),
        enabled: Number(row.enabled ?? 1) ? 1 : 0,
        allow_lan_self_hosted: Number(row.allow_lan_self_hosted ?? 0) ? 1 : 0,
        last_synced_at: row.last_synced_at == null ? null : String(row.last_synced_at),
        last_success_at: row.last_success_at == null ? null : String(row.last_success_at),
        last_error: row.last_error == null ? null : redactNullableSecretText(String(row.last_error)),
        consecutive_failures: Number(row.consecutive_failures ?? 0),
        cooldown_until: row.cooldown_until == null ? null : String(row.cooldown_until),
        item_count: Number(row.item_count ?? 0),
        created_at: String(row.created_at ?? ''),
        updated_at: String(row.updated_at ?? ''),
      }))
    : []
  const audioPlaybackState = hasTable('audio_playback_state')
    ? safeQueryAll(
        db,
        'SELECT audio_url, kind, position_sec, duration_sec, rate, updated_at FROM audio_playback_state ORDER BY updated_at DESC',
      ).map((row): BackupAudioPlaybackStateRow => ({
        audio_url: sanitizeBackupUrl(String(row.audio_url ?? '')),
        kind: String(row.kind ?? 'article'),
        position_sec: Number(row.position_sec ?? 0),
        duration_sec: Number(row.duration_sec ?? 0),
        rate: Number(row.rate ?? 1),
        updated_at: String(row.updated_at ?? ''),
      }))
    : []
  const weeklyReviews = safeQueryAll(
    db,
    'SELECT id, week_key, range_start, range_end, generated_at, payload_json, topic_ids_json FROM weekly_reviews ORDER BY generated_at DESC',
  ).map((row): BackupWeeklyReviewRow => ({
    id: String(row.id ?? ''),
    week_key: String(row.week_key ?? ''),
    range_start: String(row.range_start ?? ''),
    range_end: String(row.range_end ?? ''),
    generated_at: String(row.generated_at ?? ''),
    payload_json: redactNullableSecretText(String(row.payload_json ?? '{}')) ?? '{}',
    topic_ids_json: String(row.topic_ids_json ?? '[]'),
  }))
  const localSyncTombstones = hasTable('local_sync_tombstones')
    ? safeQueryAll(
        db,
        'SELECT entity_kind, entity_id, deleted_at, device_id FROM local_sync_tombstones ORDER BY deleted_at DESC',
      ).map((row): BackupLocalSyncTombstoneRow => ({
        entity_kind: String(row.entity_kind ?? ''),
        entity_id: String(row.entity_id ?? ''),
        deleted_at: String(row.deleted_at ?? ''),
        device_id: String(row.device_id ?? ''),
      }))
    : []
  const localSyncRuns = hasTable('local_sync_runs')
    ? safeQueryAll(
        db,
        'SELECT id, mode, status, started_at, completed_at, stats_json, error_message FROM local_sync_runs ORDER BY started_at DESC LIMIT 100',
      ).map((row): BackupLocalSyncRunRow => ({
        id: String(row.id ?? ''),
        mode: String(row.mode ?? 'folder'),
        status: String(row.status ?? 'completed'),
        started_at: String(row.started_at ?? ''),
        completed_at: row.completed_at == null ? null : String(row.completed_at),
        stats_json: String(row.stats_json ?? '{}'),
        error_message: row.error_message == null ? null : redactNullableSecretText(String(row.error_message)),
      }))
    : []
  return {
    feedGroups,
    feedGroupMembers,
    feedSyncAccounts,
    audioPlaybackState,
    weeklyReviews,
    localSyncTombstones,
    localSyncRuns,
  }
}

export function buildFullWorkspaceBackup(dbInstance?: DatabaseSync): GlassNewsBackupV4 {
  const db = dbInstance ?? getDatabase()
  const rawSettings = readStoredSettings()
  const cleanSettings = isPlainObject(rawSettings) ? stripSecretsDeep(rawSettings) : null
  const rawWorkspace = readWorkspaceForBackup(db)
  const cleanWorkspace = rawWorkspace ? stripSecretsDeep(rawWorkspace) : null

  const feeds = safeQueryAll(
    db,
    'SELECT id, url, title, enabled, last_synced_at, last_error FROM feeds ORDER BY id ASC',
  ).map((row) => ({
    id: String(row.id ?? ''),
    url: sanitizeBackupUrl(String(row.url ?? '')),
    title: row.title == null ? null : String(row.title),
    enabled: Number(row.enabled ?? 1) ? 1 : 0,
    last_synced_at: row.last_synced_at == null ? null : String(row.last_synced_at),
    last_error: row.last_error == null ? null : redactNullableSecretText(String(row.last_error)),
  }))

  const debateRuns = safeQueryAll(
    db,
    `SELECT id, topic_id, provider_id, provider_kind, model, status, started_at,
            completed_at, duration_ms, output_json, error_code, error_message
     FROM debate_runs ORDER BY started_at DESC`,
  ).map((row) => ({
    id: String(row.id ?? ''),
    topic_id: String(row.topic_id ?? ''),
    provider_id: String(row.provider_id ?? ''),
    provider_kind: String(row.provider_kind ?? ''),
    model: String(row.model ?? ''),
    status: String(row.status ?? ''),
    started_at: String(row.started_at ?? ''),
    completed_at: row.completed_at == null ? null : String(row.completed_at),
    duration_ms: row.duration_ms == null ? null : Number(row.duration_ms),
    output_json: row.output_json == null ? null : String(row.output_json),
    error_code: row.error_code == null ? null : String(row.error_code),
    error_message:
      row.error_message == null ? null : redactNullableSecretText(String(row.error_message)),
  }))

  const githubTrackedRepos = safeQueryAll(
    db,
    `SELECT key, repo_json, tags_json, note, release_ids_json, unread_json
     FROM github_tracked_repos ORDER BY key ASC`,
  ).map((row) => ({
    key: String(row.key ?? ''),
    repo_json: String(row.repo_json ?? '{}'),
    tags_json: String(row.tags_json ?? '[]'),
    note: String(row.note ?? ''),
    release_ids_json: row.release_ids_json == null ? null : String(row.release_ids_json),
    unread_json: String(row.unread_json ?? '[]'),
  }))

  const githubRepoSnapshots = safeQueryAll(
    db,
    `SELECT id, repo_key, captured_at, stars
     FROM github_repo_snapshots ORDER BY id ASC`,
  ).map((row) => ({
    id: Number(row.id ?? 0),
    repo_key: String(row.repo_key ?? ''),
    captured_at: String(row.captured_at ?? ''),
    stars: Number(row.stars ?? 0),
  }))

  const readItems = safeQueryAll(
    db,
    'SELECT item_key, kind, read_at FROM read_items ORDER BY read_at DESC',
  ).map((row) => ({
    item_key: String(row.item_key ?? ''),
    kind: String(row.kind ?? 'url'),
    read_at: String(row.read_at ?? ''),
  }))

  const articleHighlights = safeQueryAll(
    db,
    `SELECT id, article_url, normalized_url, article_title, platform, source_label,
            block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
            color, note, created_at, updated_at
     FROM article_highlights ORDER BY created_at DESC`,
  ).map((row) => ({
    id: String(row.id ?? ''),
    article_url: sanitizeBackupUrl(String(row.article_url ?? '')),
    normalized_url: sanitizeBackupUrl(String(row.normalized_url ?? '')),
    article_title: String(row.article_title ?? ''),
    platform: String(row.platform ?? ''),
    source_label: row.source_label == null ? null : String(row.source_label),
    block_index: Number(row.block_index ?? 0),
    start_offset: Number(row.start_offset ?? 0),
    end_offset: Number(row.end_offset ?? 0),
    quote_text: String(row.quote_text ?? ''),
    prefix_text: String(row.prefix_text ?? ''),
    suffix_text: String(row.suffix_text ?? ''),
    color: String(row.color ?? 'amber'),
    note: redactNullableSecretText(String(row.note ?? '')) ?? '',
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  }))

  const readingProgress = safeQueryAll(
    db,
    `SELECT normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at
     FROM reading_progress ORDER BY updated_at DESC`,
  ).map((row) => ({
    normalized_url: sanitizeBackupUrl(String(row.normalized_url ?? '')),
    article_url: sanitizeBackupUrl(String(row.article_url ?? '')),
    scroll_ratio: Number(row.scroll_ratio ?? 0),
    block_index: Number(row.block_index ?? 0),
    scroll_top: Number(row.scroll_top ?? 0),
    updated_at: String(row.updated_at ?? ''),
  }))

  const dailyBriefings = safeQueryAll(
    db,
    `SELECT id, date_key, generated_at, since_at, payload_json, ai_lead
     FROM daily_briefings ORDER BY date_key DESC`,
  ).map((row) => ({
    id: String(row.id ?? ''),
    date_key: String(row.date_key ?? ''),
    generated_at: String(row.generated_at ?? ''),
    since_at: row.since_at == null ? null : String(row.since_at),
    payload_json: sanitizeBriefingPayloadJson(String(row.payload_json ?? '{}')),
    ai_lead: row.ai_lead == null ? null : redactNullableSecretText(String(row.ai_lead)),
  }))

  let appVersion = '0.1.0'
  try {
    appVersion = app.getVersion() || '0.1.0'
  } catch {
    // Fallback in non-Electron test environments
  }

  const swarmRuns = safeQueryAll(
    db,
    `SELECT id, topic_id, provider_id, provider_kind, model, status, depth, parent_run_id,
            shock_hour, token_budget, tokens_used, usage_estimated, started_at, completed_at,
            duration_ms, payload_json, error_code, error_message
     FROM swarm_runs ORDER BY started_at DESC`,
  ).map((row) => ({
    id: String(row.id ?? ''),
    topic_id: String(row.topic_id ?? ''),
    provider_id: String(row.provider_id ?? ''),
    provider_kind: String(row.provider_kind ?? ''),
    model: String(row.model ?? ''),
    status: String(row.status ?? ''),
    depth: String(row.depth ?? 'standard'),
    parent_run_id: row.parent_run_id == null ? null : String(row.parent_run_id),
    shock_hour: Number(row.shock_hour ?? 0),
    token_budget: Number(row.token_budget ?? 0),
    tokens_used: Number(row.tokens_used ?? 0),
    usage_estimated: Number(row.usage_estimated ?? 0) ? 1 : 0,
    started_at: String(row.started_at ?? ''),
    completed_at: row.completed_at == null ? null : String(row.completed_at),
    duration_ms: row.duration_ms == null ? null : Number(row.duration_ms),
    payload_json:
      row.payload_json == null ? null : sanitizeSwarmPayloadJson(String(row.payload_json)),
    error_code: row.error_code == null ? null : String(row.error_code),
    error_message:
      row.error_message == null ? null : redactNullableSecretText(String(row.error_message)),
  }))

  const swarmInterviews = safeQueryAll(
    db,
    `SELECT id, run_id, cohort_id, cluster_id, question, answer, cited_source_ids_json,
            step_hour, model, created_at, tokens_used, usage_estimated, token_budget
     FROM swarm_interviews ORDER BY created_at DESC`,
  ).map((row) => ({
    id: String(row.id ?? ''),
    run_id: String(row.run_id ?? ''),
    cohort_id: String(row.cohort_id ?? ''),
    cluster_id: String(row.cluster_id ?? ''),
    question: redactNullableSecretText(String(row.question ?? '')) ?? '',
    answer: redactNullableSecretText(String(row.answer ?? '')) ?? '',
    cited_source_ids_json: redactNullableSecretText(String(row.cited_source_ids_json ?? '[]')) ?? '[]',
    tokens_used:typeof row.tokens_used==='number'?row.tokens_used:undefined,
    token_budget:typeof row.token_budget==='number'?row.token_budget:undefined,
    usage_estimated:row.usage_estimated===1?1:0,
    step_hour: Number(row.step_hour ?? 0),
    model: String(row.model ?? ''),
    created_at: String(row.created_at ?? ''),
  }))

  let dossiers: BackupDossiersBlock | undefined
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'topic_dossiers'").get()) {
    const topicDossiers = safeQueryAll(
      db,
      `SELECT id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at, updated_at
       FROM topic_dossiers ORDER BY updated_at DESC`,
    ).map((row) => ({
      id: String(row.id ?? ''),
      title: String(row.title ?? ''),
      angle_note: redactNullableSecretText(String(row.angle_note ?? '')) ?? '',
      target_platform: String(row.target_platform ?? 'wechat'),
      status: String(row.status ?? 'inbox'),
      tags_json: String(row.tags_json ?? '[]'),
      draft_markdown: redactNullableSecretText(String(row.draft_markdown ?? '')) ?? '',
      created_at: String(row.created_at ?? ''),
      updated_at: String(row.updated_at ?? ''),
    }))
    const dossierItems = safeQueryAll(
      db,
      `SELECT id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at
       FROM dossier_items ORDER BY dossier_id ASC, sort_order ASC`,
    ).map((row) => ({
      id: String(row.id ?? ''),
      dossier_id: String(row.dossier_id ?? ''),
      item_kind: String(row.item_kind ?? 'note'),
      entity_id: String(row.entity_id ?? ''),
      title: String(row.title ?? ''),
      url: row.url == null ? null : sanitizeBackupUrl(String(row.url)),
      excerpt: redactNullableSecretText(String(row.excerpt ?? '')) ?? '',
      user_note: redactNullableSecretText(String(row.user_note ?? '')) ?? '',
      sort_order: Number(row.sort_order ?? 0),
      added_at: String(row.added_at ?? ''),
    }))
    const dossierDrafts = safeQueryAll(
      db,
      `SELECT id, dossier_id, mode, target_platform, provider_id, provider_kind, model, status,
              token_budget, tokens_used, usage_estimated, payload_json, error_code, error_message,
              started_at, completed_at, duration_ms
       FROM dossier_drafts ORDER BY started_at DESC`,
    ).map((row) => ({
      id: String(row.id ?? ''),
      dossier_id: String(row.dossier_id ?? ''),
      mode: String(row.mode ?? 'ai_outline'),
      target_platform: String(row.target_platform ?? 'wechat'),
      provider_id: String(row.provider_id ?? ''),
      provider_kind: String(row.provider_kind ?? ''),
      model: String(row.model ?? ''),
      status: String(row.status ?? 'completed'),
      token_budget: Number(row.token_budget ?? 0),
      tokens_used: Number(row.tokens_used ?? 0),
      usage_estimated: Number(row.usage_estimated ?? 0) ? 1 : 0,
      payload_json: row.payload_json == null ? null : redactNullableSecretText(String(row.payload_json)),
      error_code: row.error_code == null ? null : String(row.error_code),
      error_message: row.error_message == null ? null : redactNullableSecretText(String(row.error_message)),
      started_at: String(row.started_at ?? ''),
      completed_at: row.completed_at == null ? null : String(row.completed_at),
      duration_ms: row.duration_ms == null ? null : Number(row.duration_ms),
    }))
    dossiers = { topicDossiers, dossierItems, dossierDrafts }
  }

  const r20 = exportR20Block(db)
  const r21 = exportR21Block(db)

  const output: GlassNewsBackupV4 = {
    manifest: {},
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion,
    secretFree: true,
    data: {
      settings: cleanSettings,
      workspace: cleanWorkspace,
      feeds,
      debateRuns,
      githubTrackedRepos,
      githubRepoSnapshots,
      readItems,
      articleHighlights,
      readingProgress,
      dailyBriefings,
      swarmRuns,
      swarmInterviews,
      evidence: stripSecretsDeep(exportEvidence(db,sanitizeBackupUrl)),
      ...(dossiers ? { dossiers } : {}),
      ...(r20 ? { r20 } : {}),
      ...(r21 ? { r21 } : {}),
    },
  }
  output.manifest = inventory(output.data)
  const verified=validateBackupPayload(output)
  if(!verified.ok) throw Error('备份自检失败 '+verified.error)
  return output
}

export function validateBackupPayload(
  raw: unknown,
): { ok: true; backup: GlassNewsBackupV4; sourceSchemaVersion: 1 | 2 | 3 | 4 } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: '备份文件不是有效的 JSON 对象' }
  }
  if (raw.format !== BACKUP_FORMAT) {
    return { ok: false, error: '备份文件格式不匹配，仅支持 GlassNews 全量备份文件' }
  }
  if (
    raw.schemaVersion !== 1 &&
    raw.schemaVersion !== 2 &&
    raw.schemaVersion !== 3 && raw.schemaVersion !== BACKUP_SCHEMA_VERSION
  ) {
    return { ok: false, error: `不支持的备份架构版本：${String(raw.schemaVersion)}` }
  }
  const sourceSchemaVersion: 1 | 2 | 3 | 4 =
    raw.schemaVersion
  if (!isPlainObject(raw.data)) {
    return { ok: false, error: '备份文件缺少有效的数据区（data）' }
  }

  const data = raw.data
  if (sourceSchemaVersion >= 2 && ![data.articleHighlights,data.readingProgress,data.dailyBriefings].every(Array.isArray))
    return { ok:false,error:'缺少阅读或晨报数据区' }
  if (sourceSchemaVersion >= 3 && ![data.swarmRuns,data.swarmInterviews].every(Array.isArray))
    return { ok:false,error:'缺少推演数据区' }
  if (sourceSchemaVersion === 4) {
    try {
      const evidence=data.evidence as Evidence
      validateEvidence(evidence)
      const topics=new Set(evidence.topics.map(t=>t.id))
      for(const key of ['debateRuns','swarmRuns','swarmInterviews','feeds','articleHighlights']){
        const ids=new Set<string>()
        const rows=data[key]
        if(!Array.isArray(rows)) throw Error('缺少数据区 '+key)
        for(const row of rows){
          if(!row || typeof row.id!=='string' || !row.id.trim() || ids.has(row.id)) throw Error('重复或缺失 ID '+key)
          ids.add(row.id)
          if((key==='debateRuns'||key==='swarmRuns') && !topics.has(row.topic_id)) throw Error('缺少所属专题 '+key)
        }
      }
      const feedIds=new Set((data.feeds as BackupFeedRow[]).map(f=>f.id))
      if(evidence.feed_sources.some(link=>!feedIds.has(String(link.feed_id)))) throw Error('缺少关联订阅')
      if (JSON.stringify(inventory(data)) !== JSON.stringify(raw.manifest)) throw Error('备份完整性校验失败')
    } catch (error) { return {ok:false,error:String(error)} }
  }
  if (data.settings !== null && !isPlainObject(data.settings)) {
    return { ok: false, error: '备份中的 settings 字段格式无效' }
  }
  if (data.workspace !== null && !isPlainObject(data.workspace)) {
    return { ok: false, error: '备份中的 workspace 字段格式无效' }
  }

  const arrayFields = [
    'feeds',
    'debateRuns',
    'githubTrackedRepos',
    'githubRepoSnapshots',
    'readItems',
  ] as const
  for (const field of arrayFields) {
    if (!Array.isArray(data[field])) {
      return { ok: false, error: `备份中的 ${field} 字段必须为数组` }
    }
  }

  const feeds: BackupFeedRow[] = []
  for (const row of data.feeds as unknown[]) {
    if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.url !== 'string') {
      return { ok: false, error: '备份中的 feeds 记录缺少 id 或 url' }
    }
    feeds.push({
      id: row.id,
      url: sanitizeBackupUrl(row.url),
      title: typeof row.title === 'string' ? row.title : null,
      enabled: Number(row.enabled ?? 1) ? 1 : 0,
      last_synced_at: typeof row.last_synced_at === 'string' ? row.last_synced_at : null,
      last_error: typeof row.last_error === 'string' ? redactNullableSecretText(row.last_error) : null,
    })
  }

  const debateRuns: BackupDebateRunRow[] = []
  for (const row of data.debateRuns as unknown[]) {
    if (
      !isPlainObject(row) ||
      typeof row.id !== 'string' ||
      typeof row.topic_id !== 'string' ||
      typeof row.provider_id !== 'string' ||
      typeof row.provider_kind !== 'string' ||
      typeof row.model !== 'string' ||
      typeof row.status !== 'string' ||
      typeof row.started_at !== 'string'
    ) {
      return { ok: false, error: '备份中的 debateRuns 记录字段不完整' }
    }
    debateRuns.push({
      id: row.id,
      topic_id: row.topic_id,
      provider_id: row.provider_id,
      provider_kind: row.provider_kind,
      model: row.model,
      status: row.status,
      started_at: row.started_at,
      completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
      duration_ms: typeof row.duration_ms === 'number' ? row.duration_ms : null,
      output_json: typeof row.output_json === 'string' ? row.output_json : null,
      error_code: typeof row.error_code === 'string' ? row.error_code : null,
      error_message:
        typeof row.error_message === 'string' ? redactNullableSecretText(row.error_message) : null,
    })
  }

  const githubTrackedRepos: BackupGitHubTrackedRepoRow[] = []
  for (const row of data.githubTrackedRepos as unknown[]) {
    if (
      !isPlainObject(row) ||
      typeof row.key !== 'string' ||
      typeof row.repo_json !== 'string' ||
      typeof row.tags_json !== 'string' ||
      typeof row.note !== 'string' ||
      typeof row.unread_json !== 'string'
    ) {
      return { ok: false, error: '备份中的 githubTrackedRepos 记录字段不完整' }
    }
    githubTrackedRepos.push({
      key: row.key,
      repo_json: row.repo_json,
      tags_json: row.tags_json,
      note: row.note,
      release_ids_json: typeof row.release_ids_json === 'string' ? row.release_ids_json : null,
      unread_json: row.unread_json,
    })
  }

  const githubRepoSnapshots: BackupGitHubRepoSnapshotRow[] = []
  for (const row of data.githubRepoSnapshots as unknown[]) {
    if (
      !isPlainObject(row) ||
      typeof row.repo_key !== 'string' ||
      typeof row.captured_at !== 'string' ||
      typeof row.stars !== 'number'
    ) {
      return { ok: false, error: '备份中的 githubRepoSnapshots 记录字段不完整' }
    }
    githubRepoSnapshots.push({
      id: typeof row.id === 'number' ? row.id : 0,
      repo_key: row.repo_key,
      captured_at: row.captured_at,
      stars: row.stars,
    })
  }

  const readItems: BackupReadItemRow[] = []
  for (const row of data.readItems as unknown[]) {
    if (
      !isPlainObject(row) ||
      typeof row.item_key !== 'string' ||
      typeof row.kind !== 'string' ||
      typeof row.read_at !== 'string'
    ) {
      return { ok: false, error: '备份中的 readItems 记录字段不完整' }
    }
    readItems.push({
      item_key: row.item_key,
      kind: row.kind,
      read_at: row.read_at,
    })
  }

  const articleHighlights: BackupArticleHighlightRow[] = []
  if (data.articleHighlights !== undefined) {
    if (!Array.isArray(data.articleHighlights)) {
      return { ok: false, error: '备份中的 articleHighlights 字段必须为数组' }
    }
    for (const row of data.articleHighlights as unknown[]) {
      if (
        !isPlainObject(row) ||
        typeof row.id !== 'string' ||
        typeof row.article_url !== 'string' ||
        typeof row.quote_text !== 'string'
      ) {
        return { ok: false, error: '备份中的 articleHighlights 记录字段不完整' }
      }
      const cleanUrl = sanitizeBackupUrl(row.article_url)
      articleHighlights.push({
        id: row.id,
        article_url: cleanUrl,
        normalized_url:
          typeof row.normalized_url === 'string' && row.normalized_url.trim()
            ? sanitizeBackupUrl(row.normalized_url)
            : cleanUrl,
        article_title: typeof row.article_title === 'string' ? row.article_title : '',
        platform: typeof row.platform === 'string' ? row.platform : '',
        source_label: typeof row.source_label === 'string' ? row.source_label : null,
        block_index: typeof row.block_index === 'number' ? row.block_index : 0,
        start_offset: typeof row.start_offset === 'number' ? row.start_offset : 0,
        end_offset: typeof row.end_offset === 'number' ? row.end_offset : 0,
        quote_text: row.quote_text,
        prefix_text: typeof row.prefix_text === 'string' ? row.prefix_text : '',
        suffix_text: typeof row.suffix_text === 'string' ? row.suffix_text : '',
        color: typeof row.color === 'string' ? row.color : 'amber',
        note: typeof row.note === 'string' ? (redactNullableSecretText(row.note) ?? '') : '',
        created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
      })
    }
  }

  const readingProgress: BackupReadingProgressRow[] = []
  if (data.readingProgress !== undefined) {
    if (!Array.isArray(data.readingProgress)) {
      return { ok: false, error: '备份中的 readingProgress 字段必须为数组' }
    }
    for (const row of data.readingProgress as unknown[]) {
      if (
        !isPlainObject(row) ||
        typeof row.normalized_url !== 'string' ||
        typeof row.article_url !== 'string'
      ) {
        return { ok: false, error: '备份中的 readingProgress 记录字段不完整' }
      }
      readingProgress.push({
        normalized_url: sanitizeBackupUrl(row.normalized_url),
        article_url: sanitizeBackupUrl(row.article_url),
        scroll_ratio: typeof row.scroll_ratio === 'number' ? row.scroll_ratio : 0,
        block_index: typeof row.block_index === 'number' ? row.block_index : 0,
        scroll_top: typeof row.scroll_top === 'number' ? row.scroll_top : 0,
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
      })
    }
  }

  const dailyBriefings: BackupDailyBriefingRow[] = []
  if (data.dailyBriefings !== undefined) {
    if (!Array.isArray(data.dailyBriefings)) {
      return { ok: false, error: '备份中的 dailyBriefings 字段必须为数组' }
    }
    for (const row of data.dailyBriefings as unknown[]) {
      if (
        !isPlainObject(row) ||
        typeof row.id !== 'string' ||
        typeof row.date_key !== 'string' ||
        typeof row.payload_json !== 'string'
      ) {
        return { ok: false, error: '备份中的 dailyBriefings 记录字段不完整' }
      }
      dailyBriefings.push({
        id: row.id,
        date_key: row.date_key,
        generated_at:
          typeof row.generated_at === 'string' ? row.generated_at : new Date().toISOString(),
        since_at: typeof row.since_at === 'string' ? row.since_at : null,
        payload_json: sanitizeBriefingPayloadJson(row.payload_json),
        ai_lead: typeof row.ai_lead === 'string' ? redactNullableSecretText(row.ai_lead) : null,
      })
    }
  }

  const swarmRuns: BackupSwarmRunRow[] = []
  if (data.swarmRuns !== undefined) {
    if (!Array.isArray(data.swarmRuns)) {
      return { ok: false, error: '备份中的 swarmRuns 字段必须为数组' }
    }
    for (const row of data.swarmRuns as unknown[]) {
      if (
        !isPlainObject(row) ||
        typeof row.id !== 'string' ||
        typeof row.topic_id !== 'string' ||
        typeof row.status !== 'string' ||
        typeof row.started_at !== 'string'
      ) {
        return { ok: false, error: '备份中的 swarmRuns 记录字段不完整' }
      }
      swarmRuns.push({
        id: row.id,
        topic_id: row.topic_id,
        provider_id: typeof row.provider_id === 'string' ? row.provider_id : '',
        provider_kind: typeof row.provider_kind === 'string' ? row.provider_kind : 'openai-compatible',
        model: typeof row.model === 'string' ? row.model : '',
        status: row.status,
        depth: typeof row.depth === 'string' ? row.depth : 'standard',
        parent_run_id: typeof row.parent_run_id === 'string' ? row.parent_run_id : null,
        shock_hour: typeof row.shock_hour === 'number' ? row.shock_hour : 0,
        token_budget: typeof row.token_budget === 'number' ? row.token_budget : 0,
        tokens_used: typeof row.tokens_used === 'number' ? row.tokens_used : 0,
        usage_estimated: row.usage_estimated ? 1 : 0,
        started_at: row.started_at,
        completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
        duration_ms: typeof row.duration_ms === 'number' ? row.duration_ms : null,
        payload_json:
          typeof row.payload_json === 'string'
            ? sanitizeSwarmPayloadJson(row.payload_json)
            : null,
        error_code: typeof row.error_code === 'string' ? row.error_code : null,
        error_message:
          typeof row.error_message === 'string'
            ? redactNullableSecretText(row.error_message)
            : null,
      })
    }
  }

  const swarmInterviews: BackupSwarmInterviewRow[] = []
  if (data.swarmInterviews !== undefined) {
    if (!Array.isArray(data.swarmInterviews)) {
      return { ok: false, error: '备份中的 swarmInterviews 字段必须为数组' }
    }
    for (const row of data.swarmInterviews as unknown[]) {
      if (
        !isPlainObject(row) ||
        typeof row.id !== 'string' ||
        typeof row.run_id !== 'string' ||
        typeof row.cohort_id !== 'string' ||
        typeof row.question !== 'string' ||
        typeof row.answer !== 'string'
      ) {
        return { ok: false, error: '备份中的 swarmInterviews 记录字段不完整' }
      }
      swarmInterviews.push({
        id: row.id,
        run_id: row.run_id,
        cohort_id: row.cohort_id,
        cluster_id: typeof row.cluster_id === 'string' ? row.cluster_id : '',
        question: redactNullableSecretText(row.question) ?? '',
        answer: redactNullableSecretText(row.answer) ?? '',
        cited_source_ids_json:
          typeof row.cited_source_ids_json === 'string'
            ? (redactNullableSecretText(row.cited_source_ids_json) ?? '[]')
            : '[]',
        tokens_used:typeof row.tokens_used==='number'?row.tokens_used:undefined,
        token_budget:typeof row.token_budget==='number'?row.token_budget:undefined,
        usage_estimated:row.usage_estimated===1?1:0,
        step_hour: typeof row.step_hour === 'number' ? row.step_hour : 0,
        model: typeof row.model === 'string' ? row.model : '',
        created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
      })
    }
  }

  let dossiers: BackupDossiersBlock | undefined
  if (data.dossiers !== undefined) {
    if (!isPlainObject(data.dossiers)) {
      return { ok: false, error: '备份中的 dossiers 字段格式无效' }
    }
    const rawD = data.dossiers
    if (
      !Array.isArray(rawD.topicDossiers) ||
      !Array.isArray(rawD.dossierItems) ||
      !Array.isArray(rawD.dossierDrafts)
    ) {
      return { ok: false, error: '备份中的 dossiers 缺少必要数组字段' }
    }
    const topicDossiers: BackupTopicDossierRow[] = []
    for (const row of rawD.topicDossiers as unknown[]) {
      if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.title !== 'string') {
        return { ok: false, error: '备份中的 topicDossiers 记录字段不完整' }
      }
      topicDossiers.push({
        id: row.id,
        title: row.title,
        angle_note: typeof row.angle_note === 'string' ? (redactNullableSecretText(row.angle_note) ?? '') : '',
        target_platform: typeof row.target_platform === 'string' ? row.target_platform : 'wechat',
        status: typeof row.status === 'string' ? row.status : 'inbox',
        tags_json: typeof row.tags_json === 'string' ? row.tags_json : '[]',
        draft_markdown: typeof row.draft_markdown === 'string' ? (redactNullableSecretText(row.draft_markdown) ?? '') : '',
        created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
      })
    }
    const dossierItems: BackupDossierItemRow[] = []
    for (const row of rawD.dossierItems as unknown[]) {
      if (
        !isPlainObject(row) ||
        typeof row.id !== 'string' ||
        typeof row.dossier_id !== 'string' ||
        typeof row.item_kind !== 'string' ||
        typeof row.entity_id !== 'string'
      ) {
        return { ok: false, error: '备份中的 dossierItems 记录字段不完整' }
      }
      dossierItems.push({
        id: row.id,
        dossier_id: row.dossier_id,
        item_kind: row.item_kind,
        entity_id: row.entity_id,
        title: typeof row.title === 'string' ? row.title : '',
        url: typeof row.url === 'string' ? sanitizeBackupUrl(row.url) : null,
        excerpt: typeof row.excerpt === 'string' ? (redactNullableSecretText(row.excerpt) ?? '') : '',
        user_note: typeof row.user_note === 'string' ? (redactNullableSecretText(row.user_note) ?? '') : '',
        sort_order: typeof row.sort_order === 'number' ? row.sort_order : 0,
        added_at: typeof row.added_at === 'string' ? row.added_at : new Date().toISOString(),
      })
    }
    const dossierDrafts: BackupDossierDraftRow[] = []
    for (const row of rawD.dossierDrafts as unknown[]) {
      if (
        !isPlainObject(row) ||
        typeof row.id !== 'string' ||
        typeof row.dossier_id !== 'string' ||
        typeof row.mode !== 'string'
      ) {
        return { ok: false, error: '备份中的 dossierDrafts 记录字段不完整' }
      }
      dossierDrafts.push({
        id: row.id,
        dossier_id: row.dossier_id,
        mode: row.mode,
        target_platform: typeof row.target_platform === 'string' ? row.target_platform : 'wechat',
        provider_id: typeof row.provider_id === 'string' ? row.provider_id : '',
        provider_kind: typeof row.provider_kind === 'string' ? row.provider_kind : '',
        model: typeof row.model === 'string' ? row.model : '',
        status: typeof row.status === 'string' ? row.status : 'completed',
        token_budget: typeof row.token_budget === 'number' ? row.token_budget : 0,
        tokens_used: typeof row.tokens_used === 'number' ? row.tokens_used : 0,
        usage_estimated: Number(row.usage_estimated ?? 0) ? 1 : 0,
        payload_json: typeof row.payload_json === 'string' ? redactNullableSecretText(row.payload_json) : null,
        error_code: typeof row.error_code === 'string' ? row.error_code : null,
        error_message: typeof row.error_message === 'string' ? redactNullableSecretText(row.error_message) : null,
        started_at: typeof row.started_at === 'string' ? row.started_at : new Date().toISOString(),
        completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
        duration_ms: typeof row.duration_ms === 'number' ? row.duration_ms : null,
      })
    }
    dossiers = { topicDossiers, dossierItems, dossierDrafts }
  }

  let r20: BackupR20Block | undefined
  if (data.r20 !== undefined) {
    if (!isPlainObject(data.r20)) {
      return { ok: false, error: '备份中的 r20 字段格式无效' }
    }
    const rawR20 = data.r20
    if (
      !Array.isArray(rawR20.webWatchSources) ||
      !Array.isArray(rawR20.searchWatchFeeds) ||
      !Array.isArray(rawR20.copilotSessions) ||
      !Array.isArray(rawR20.copilotMessages)
    ) {
      return { ok: false, error: '备份中的 r20 缺少必要数组字段' }
    }
    const webWatchSources: BackupWebWatchSourceRow[] = []
    for (const row of rawR20.webWatchSources as unknown[]) {
      if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.name !== 'string' || typeof row.page_url !== 'string') {
        return { ok: false, error: '备份中的 webWatchSources 记录字段不完整' }
      }
      webWatchSources.push({
        id: row.id,
        name: redactNullableSecretText(row.name) ?? '',
        page_url: sanitizeBackupUrl(row.page_url),
        item_selector: typeof row.item_selector === 'string' ? row.item_selector : '',
        title_selector: typeof row.title_selector === 'string' ? row.title_selector : '',
        link_selector: typeof row.link_selector === 'string' ? row.link_selector : '',
        summary_selector: typeof row.summary_selector === 'string' ? row.summary_selector : '',
        date_selector: typeof row.date_selector === 'string' ? row.date_selector : '',
        category: typeof row.category === 'string' ? row.category : 'hot',
        region: typeof row.region === 'string' ? row.region : 'cn',
        enabled: row.enabled === 0 || row.enabled === false ? 0 : 1,
        last_synced_at: typeof row.last_synced_at === 'string' ? row.last_synced_at : null,
        last_success_at: typeof row.last_success_at === 'string' ? row.last_success_at : null,
        last_error: typeof row.last_error === 'string' ? redactNullableSecretText(row.last_error) : null,
        consecutive_failures: Number(row.consecutive_failures ?? 0) || 0,
        cooldown_until: typeof row.cooldown_until === 'string' ? row.cooldown_until : null,
        item_count: Number(row.item_count ?? 0) || 0,
        created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
      })
    }
    const searchWatchFeeds: BackupSearchWatchFeedRow[] = []
    for (const row of rawR20.searchWatchFeeds as unknown[]) {
      if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.name !== 'string' || typeof row.query !== 'string') {
        return { ok: false, error: '备份中的 searchWatchFeeds 记录字段不完整' }
      }
      searchWatchFeeds.push({
        id: row.id,
        name: redactNullableSecretText(row.name) ?? '',
        query: redactNullableSecretText(row.query) ?? '',
        exclude_terms_json: typeof row.exclude_terms_json === 'string' ? row.exclude_terms_json : '[]',
        provider: typeof row.provider === 'string' ? row.provider : 'bing-news-rss',
        custom_template_url: typeof row.custom_template_url === 'string' ? sanitizeBackupUrl(row.custom_template_url) : '',
        language: typeof row.language === 'string' ? row.language : 'zh-CN',
        freshness_days: Number(row.freshness_days ?? 7) || 7,
        category: typeof row.category === 'string' ? row.category : 'hot',
        region: typeof row.region === 'string' ? row.region : 'cn',
        enabled: row.enabled === 0 || row.enabled === false ? 0 : 1,
        daily_quota_limit: Number(row.daily_quota_limit ?? 20) || 20,
        daily_requests_used: Number(row.daily_requests_used ?? 0) || 0,
        quota_date: typeof row.quota_date === 'string' ? row.quota_date : '',
        last_synced_at: typeof row.last_synced_at === 'string' ? row.last_synced_at : null,
        last_success_at: typeof row.last_success_at === 'string' ? row.last_success_at : null,
        last_error: typeof row.last_error === 'string' ? redactNullableSecretText(row.last_error) : null,
        consecutive_failures: Number(row.consecutive_failures ?? 0) || 0,
        cooldown_until: typeof row.cooldown_until === 'string' ? row.cooldown_until : null,
        item_count: Number(row.item_count ?? 0) || 0,
        created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
      })
    }
    const copilotSessions: BackupCopilotSessionRow[] = []
    for (const row of rawR20.copilotSessions as unknown[]) {
      if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.title !== 'string') {
        return { ok: false, error: '备份中的 copilotSessions 记录字段不完整' }
      }
      copilotSessions.push({
        id: row.id,
        title: redactNullableSecretText(row.title) ?? '',
        scope_kind: typeof row.scope_kind === 'string' ? row.scope_kind : 'query',
        scope_entity_id: typeof row.scope_entity_id === 'string' ? row.scope_entity_id : null,
        scope_url: typeof row.scope_url === 'string' ? sanitizeBackupUrl(row.scope_url) : null,
        created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
      })
    }
    const copilotMessages: BackupCopilotMessageRow[] = []
    for (const row of rawR20.copilotMessages as unknown[]) {
      if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.session_id !== 'string') {
        return { ok: false, error: '备份中的 copilotMessages 记录字段不完整' }
      }
      const rawStatus = typeof row.status === 'string' ? row.status : 'completed'
      // 导入时残留 running 一律归一化为 aborted，避免导入后永远显示“生成中”。
      const safeStatus = rawStatus === 'running' ? 'aborted' : rawStatus
      copilotMessages.push({
        id: row.id,
        session_id: row.session_id,
        role: typeof row.role === 'string' ? row.role : 'assistant',
        mode: typeof row.mode === 'string' ? row.mode : 'local_evidence',
        content: typeof row.content === 'string' ? (redactNullableSecretText(row.content) ?? '') : '',
        citations_json: typeof row.citations_json === 'string' ? (redactNullableSecretText(row.citations_json) ?? '[]') : '[]',
        provider_id: typeof row.provider_id === 'string' ? row.provider_id : '',
        model: typeof row.model === 'string' ? row.model : '',
        status: safeStatus,
        token_budget: Number(row.token_budget ?? 0) || 0,
        tokens_used: Number(row.tokens_used ?? 0) || 0,
        usage_estimated: Number(row.usage_estimated ?? 0) ? 1 : 0,
        error_code: typeof row.error_code === 'string' ? row.error_code : (safeStatus === 'aborted' && rawStatus === 'running' ? 'aborted' : null),
        error_message: typeof row.error_message === 'string' ? redactNullableSecretText(row.error_message) : null,
        created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
      })
    }
    r20 = { webWatchSources, searchWatchFeeds, copilotSessions, copilotMessages }
  }

  let r21: BackupR21Block | undefined
  if (data.r21 !== undefined) {
    if (!isPlainObject(data.r21)) {
      return { ok: false, error: '备份中的 r21 字段格式无效' }
    }
    const rawR21 = data.r21
    if (
      !Array.isArray(rawR21.feedGroups) ||
      !Array.isArray(rawR21.feedGroupMembers) ||
      !Array.isArray(rawR21.feedSyncAccounts) ||
      !Array.isArray(rawR21.audioPlaybackState) ||
      !Array.isArray(rawR21.weeklyReviews) ||
      !Array.isArray(rawR21.localSyncTombstones)
    ) {
      return { ok: false, error: '备份中的 r21 缺少必要数组字段' }
    }
    const feedGroups: BackupFeedGroupRow[] = []
    for (const row of rawR21.feedGroups as unknown[]) {
      if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.name !== 'string') {
        return { ok: false, error: '备份中的 feedGroups 记录字段不完整' }
      }
      feedGroups.push({
        id: row.id,
        name: redactNullableSecretText(row.name) ?? '',
        parent_id: typeof row.parent_id === 'string' ? row.parent_id : null,
        sort_order: Number(row.sort_order ?? 0) || 0,
        source: typeof row.source === 'string' ? row.source : 'manual',
        created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
      })
    }
    const feedGroupMembers: BackupFeedGroupMemberRow[] = []
    for (const row of rawR21.feedGroupMembers as unknown[]) {
      if (!isPlainObject(row) || typeof row.group_id !== 'string' || typeof row.feed_url !== 'string') {
        return { ok: false, error: '备份中的 feedGroupMembers 记录字段不完整' }
      }
      feedGroupMembers.push({
        group_id: row.group_id,
        feed_url: sanitizeBackupUrl(row.feed_url),
        feed_title: typeof row.feed_title === 'string' ? (redactNullableSecretText(row.feed_title) ?? '') : '',
        created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
      })
    }
    const feedSyncAccounts: BackupFeedSyncAccountRow[] = []
    for (const row of rawR21.feedSyncAccounts as unknown[]) {
      if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.base_url !== 'string') {
        return { ok: false, error: '备份中的 feedSyncAccounts 记录字段不完整' }
      }
      feedSyncAccounts.push({
        id: row.id,
        provider: typeof row.provider === 'string' ? row.provider : 'freshrss',
        name: typeof row.name === 'string' ? (redactNullableSecretText(row.name) ?? '') : '',
        base_url: sanitizeBackupUrl(row.base_url),
        username: typeof row.username === 'string' ? row.username : '',
        enabled: row.enabled === 0 || row.enabled === false ? 0 : 1,
        allow_lan_self_hosted: row.allow_lan_self_hosted === 1 || row.allow_lan_self_hosted === true ? 1 : 0,
        last_synced_at: typeof row.last_synced_at === 'string' ? row.last_synced_at : null,
        last_success_at: typeof row.last_success_at === 'string' ? row.last_success_at : null,
        last_error: typeof row.last_error === 'string' ? redactNullableSecretText(row.last_error) : null,
        consecutive_failures: Number(row.consecutive_failures ?? 0) || 0,
        cooldown_until: typeof row.cooldown_until === 'string' ? row.cooldown_until : null,
        item_count: Number(row.item_count ?? 0) || 0,
        created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
      })
    }
    const audioPlaybackState: BackupAudioPlaybackStateRow[] = []
    for (const row of rawR21.audioPlaybackState as unknown[]) {
      if (!isPlainObject(row) || typeof row.audio_url !== 'string') {
        return { ok: false, error: '备份中的 audioPlaybackState 记录字段不完整' }
      }
      audioPlaybackState.push({
        audio_url: sanitizeBackupUrl(row.audio_url),
        kind: typeof row.kind === 'string' ? row.kind : 'article',
        position_sec: Number(row.position_sec ?? 0) || 0,
        duration_sec: Number(row.duration_sec ?? 0) || 0,
        rate: Number(row.rate ?? 1) || 1,
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
      })
    }
    const weeklyReviews: BackupWeeklyReviewRow[] = []
    for (const row of rawR21.weeklyReviews as unknown[]) {
      if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.week_key !== 'string') {
        return { ok: false, error: '备份中的 weeklyReviews 记录字段不完整' }
      }
      weeklyReviews.push({
        id: row.id,
        week_key: row.week_key,
        range_start: typeof row.range_start === 'string' ? row.range_start : '',
        range_end: typeof row.range_end === 'string' ? row.range_end : '',
        generated_at: typeof row.generated_at === 'string' ? row.generated_at : new Date().toISOString(),
        payload_json: typeof row.payload_json === 'string' ? (redactNullableSecretText(row.payload_json) ?? '{}') : '{}',
        topic_ids_json: typeof row.topic_ids_json === 'string' ? row.topic_ids_json : '[]',
      })
    }
    const localSyncTombstones: BackupLocalSyncTombstoneRow[] = []
    for (const row of rawR21.localSyncTombstones as unknown[]) {
      if (!isPlainObject(row) || typeof row.entity_kind !== 'string' || typeof row.entity_id !== 'string') {
        return { ok: false, error: '备份中的 localSyncTombstones 记录字段不完整' }
      }
      localSyncTombstones.push({
        entity_kind: row.entity_kind,
        entity_id: row.entity_id,
        deleted_at: typeof row.deleted_at === 'string' ? row.deleted_at : new Date().toISOString(),
        device_id: typeof row.device_id === 'string' ? row.device_id : 'unknown',
      })
    }
    const localSyncRuns: BackupLocalSyncRunRow[] = []
    if (Array.isArray(rawR21.localSyncRuns)) {
      for (const row of rawR21.localSyncRuns as unknown[]) {
        if (!isPlainObject(row) || typeof row.id !== 'string') continue
        const rawStatus = typeof row.status === 'string' ? row.status : 'completed'
        // 导入时残留 running 一律归一化为 aborted，避免永远停留在运行中。
        const safeStatus = rawStatus === 'running' ? 'aborted' : rawStatus
        localSyncRuns.push({
          id: row.id,
          mode: typeof row.mode === 'string' ? row.mode : 'folder',
          status: safeStatus,
          started_at: typeof row.started_at === 'string' ? row.started_at : new Date().toISOString(),
          completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
          stats_json: typeof row.stats_json === 'string' ? row.stats_json : '{}',
          error_message:
            typeof row.error_message === 'string'
              ? redactNullableSecretText(row.error_message)
              : safeStatus === 'aborted' && rawStatus === 'running'
                ? 'aborted'
                : null,
        })
      }
    }
    r21 = {
      feedGroups,
      feedGroupMembers,
      feedSyncAccounts,
      audioPlaybackState,
      weeklyReviews,
      localSyncTombstones,
      localSyncRuns,
    }
  }

  return {
    ok: true,
    sourceSchemaVersion,
    backup: {
      manifest: inventory(data),
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
      appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : '0.1.0',
      secretFree: true,
      data: {
        settings: data.settings ? stripSecretsDeep(data.settings) : null,
        workspace: data.workspace ? stripSecretsDeep(data.workspace) : null,
        feeds,
        debateRuns,
        githubTrackedRepos,
        githubRepoSnapshots,
        readItems,
        articleHighlights,
        readingProgress,
        dailyBriefings,
        swarmRuns,
        swarmInterviews,
        evidence: sourceSchemaVersion === 4 ? data.evidence as Evidence : undefined,
        ...(dossiers ? { dossiers } : {}),
        ...(r20 ? { r20 } : {}),
        ...(r21 ? { r21 } : {}),
      },
    },
  }
}

interface SnapshotManifest {
  backupDir: string
  hadSettings: boolean
  hadWorkspace: boolean
  hadDb: boolean
}

function createPreRestoreSnapshot(db: DatabaseSync): SnapshotManifest {
  const userDataDir = app.getPath('userData')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupDir = join(userDataDir, 'backups', `pre-restore-${stamp}`)
  mkdirSync(backupDir, { recursive: true })

  // Flush WAL into main db file before snapshotting glassnews.db
  if (Number(db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy)) throw Error('数据库忙，请稍后恢复')
  if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw Error('当前数据库未通过完整性检查')

  const settingsPath = getSettingsPath()
  const workspacePath = getWorkspacePath()
  const dbPath = getDatabasePath()

  const hadSettings = existsSync(settingsPath)
  const hadWorkspace = existsSync(workspacePath)
  const hadDb = existsSync(dbPath)

  if (hadSettings) copyFileSync(settingsPath, join(backupDir, 'settings.json.bak'))
  if (hadWorkspace) copyFileSync(workspacePath, join(backupDir, 'workspace.json.bak'))
  if (hadDb) {
    const copy=join(backupDir,'glassnews.db.bak')
    copyFileSync(dbPath,copy)
    const snapshot=new DatabaseSync(copy,{readOnly:true})
    try{
      if(snapshot.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok') throw Error('回滚副本校验失败')
    }finally{snapshot.close()}
  }

  return { backupDir, hadSettings, hadWorkspace, hadDb }
}

function rollbackFromSnapshot(manifest: SnapshotManifest, usesDefaultDb: boolean): boolean {
  const settingsPath = getSettingsPath()
  const workspacePath = getWorkspacePath()
  const dbPath = getDatabasePath()

  if (usesDefaultDb) {
    try {
      closeDatabase()
    } catch {
      // Ignore close error during rollback
    }
  }

  let allRestored = true

  try {
    if (manifest.hadSettings) {
      copyFileSync(join(manifest.backupDir, 'settings.json.bak'), settingsPath)
    } else if (existsSync(settingsPath)) {
      rmSync(settingsPath, { force: true })
    }
  } catch {
    allRestored = false
  }

  try {
    if (manifest.hadWorkspace) {
      copyFileSync(join(manifest.backupDir, 'workspace.json.bak'), workspacePath)
    } else if (existsSync(workspacePath)) {
      rmSync(workspacePath, { force: true })
    }
  } catch {
    allRestored = false
  }

  try {
    if (manifest.hadDb) {
      for (const suffix of ['-wal', '-shm']) {
        if (existsSync(`${dbPath}${suffix}`)) {
          rmSync(`${dbPath}${suffix}`, { force: true })
        }
      }
      copyFileSync(join(manifest.backupDir, 'glassnews.db.bak'), dbPath)
    }
  } catch {
    allRestored = false
  }

  return allRestored
}

const journalPath = () => join(app.getPath('userData'),'restore-pending.json')
export function recoverPendingRestore() {
  if (!existsSync(journalPath())) return
  const pending = JSON.parse(readFileSync(journalPath(),'utf8')) as SnapshotManifest
  if (dirname(pending.backupDir) !== join(app.getPath('userData'),'backups') || !rollbackFromSnapshot(pending,true))
    throw Error('上次恢复未完成，请保留回滚快照')
  rmSync(journalPath())
}

export function restoreFullWorkspaceBackupPayload(
  rawPayload: unknown,
  options: RestoreOptions = {},
): BackupImportResult {
  const validated = validateBackupPayload(rawPayload)
  if (!validated.ok) {
    return { ok: false, error: validated.error }
  }

  let backup = validated.backup
  const usesDefaultDb = !options.dbInstance
  const db = options.dbInstance ?? getDatabase()
  try {
    if (backup.data.evidence) backup = remap(backup, conflicts(db,backup.data.evidence))
    backup.data.swarmRuns = orderRuns(backup.data.swarmRuns)
    const runs = new Map(backup.data.swarmRuns.map(r=>[r.id,r.topic_id]))
    if (backup.data.swarmInterviews.some(iv=>runs.get(iv.run_id)!==iv.cluster_id)) throw Error('访谈缺少所属推演')
  } catch (error) { return {ok:false,error:String(error)} }
  let manifest:SnapshotManifest
  try {manifest=createPreRestoreSnapshot(db)}
  catch(error){return {ok:false,error:'创建回滚副本失败 '+String(error)}}
  const restoredAt = new Date().toISOString()

  let inTransaction = false
  try {
    if (usesDefaultDb) atomicWriteUtf8(journalPath(),JSON.stringify(manifest))
    db.exec('BEGIN')
    inTransaction = true
    db.exec('DELETE FROM progress_receipts; DELETE FROM evidence_exclusions; DELETE FROM topic_observations; DELETE FROM observation_runs; DELETE FROM trend_daily_cache')
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'report_revisions'").get()) {
      // R17：本机报道版本历史不随备份 v4 迁移，恢复时随本机观测一并清空。
      db.exec('DELETE FROM report_revisions; DELETE FROM report_revision_stats')
    }

    // 1. feeds
    db.exec('DELETE FROM feeds')
    const insertFeed = db.prepare(
      `INSERT INTO feeds (id, url, title, enabled, last_synced_at, last_error)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    for (const feed of backup.data.feeds) {
      insertFeed.run(
        feed.id,
        feed.url,
        feed.title,
        feed.enabled,
        feed.last_synced_at,
        feed.last_error,
      )
    }

    if (backup.data.evidence) insertEvidence(db,backup.data.evidence)
    const articles = backup.data.workspace?.savedArticles
    if (Array.isArray(articles)) for (const article of articles) {
      if (!db.prepare("SELECT 1 FROM article_cache WHERE url=? AND status='ok' AND offline_pinned=1").get(String(article.url))) {
        article.offlineStatus='none'
        delete article.offlineSavedAt
      }
    }
    // 2. debate_runs (ensure referenced topic exists to satisfy FK)
    db.exec('DELETE FROM debate_runs')
    const hasTopicStmt = db.prepare('SELECT 1 FROM topics WHERE id = ?')
    const insertStubTopic = db.prepare(
      `INSERT INTO topics (
        id, headline, neutral_summary, domain_theme, tags_json,
        heat_index, temperature_gap_score, temperature_gap_label, sparkline_json,
        has_debate, has_swarm, updated_at
      ) VALUES (?, ?, '', 'general', '[]', 0, 0, 'balanced', '[]', 1, 0, ?)`,
    )
    const insertDebateRun = db.prepare(
      `INSERT INTO debate_runs (
        id, topic_id, provider_id, provider_kind, model, status, started_at,
        completed_at, duration_ms, output_json, error_code, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    for (const run of backup.data.debateRuns) {
      const topicRow = hasTopicStmt.get(run.topic_id)
      if (!topicRow) {
        insertStubTopic.run(run.topic_id, `历史研判议题 ${run.topic_id}`, run.started_at)
      }
      insertDebateRun.run(
        run.id,
        run.topic_id,
        run.provider_id,
        run.provider_kind,
        run.model,
        run.status,
        run.started_at,
        run.completed_at,
        run.duration_ms,
        run.output_json,
        run.error_code,
        run.error_message,
      )
    }

    // 3. github_tracked_repos & github_repo_snapshots
    db.exec('DELETE FROM github_repo_snapshots')
    db.exec('DELETE FROM github_tracked_repos')
    const insertTracked = db.prepare(
      `INSERT INTO github_tracked_repos (key, repo_json, tags_json, note, release_ids_json, unread_json)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    const trackedKeys = new Set<string>()
    for (const repo of backup.data.githubTrackedRepos) {
      trackedKeys.add(repo.key)
      insertTracked.run(
        repo.key,
        repo.repo_json,
        repo.tags_json,
        repo.note,
        repo.release_ids_json,
        repo.unread_json,
      )
    }
    const insertSnapshot = db.prepare(
      `INSERT INTO github_repo_snapshots (repo_key, captured_at, stars)
       VALUES (?, ?, ?)`,
    )
    for (const snap of backup.data.githubRepoSnapshots) {
      if (!trackedKeys.has(snap.repo_key)) continue
      insertSnapshot.run(snap.repo_key, snap.captured_at, snap.stars)
    }

    // 4. read_items
    db.exec('DELETE FROM read_items')
    const insertRead = db.prepare(
      'INSERT INTO read_items (item_key, kind, read_at) VALUES (?, ?, ?)',
    )
    for (const item of backup.data.readItems) {
      insertRead.run(item.item_key, item.kind, item.read_at)
    }

    // 5. workspace_state
    db.exec("DELETE FROM workspace_state")
    if (backup.data.workspace !== null) {
      db.prepare(
        `INSERT INTO workspace_state (id, payload, updated_at)
         VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
      ).run(JSON.stringify(backup.data.workspace), restoredAt)
    }

    // 6. R8 v2 tables: article_highlights, reading_progress, daily_briefings
    db.exec('DELETE FROM article_highlights')
    const insertHighlight = db.prepare(
      `INSERT OR REPLACE INTO article_highlights (
        id, article_url, normalized_url, article_title, platform, source_label,
        block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
        color, note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    for (const hl of backup.data.articleHighlights) {
      if (!hl.id.trim()) continue
      insertHighlight.run(
        hl.id,
        hl.article_url,
        hl.normalized_url,
        hl.article_title,
        hl.platform,
        hl.source_label,
        hl.block_index,
        hl.start_offset,
        hl.end_offset,
        hl.quote_text,
        hl.prefix_text,
        hl.suffix_text,
        hl.color,
        hl.note,
        hl.created_at,
        hl.updated_at,
      )
    }

    db.exec('DELETE FROM reading_progress')
    const insertProgress = db.prepare(
      `INSERT OR REPLACE INTO reading_progress (
        normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    for (const prog of backup.data.readingProgress) {
      if (!prog.normalized_url.trim()) continue
      insertProgress.run(
        prog.normalized_url,
        prog.article_url,
        prog.scroll_ratio,
        prog.block_index,
        prog.scroll_top,
        prog.updated_at,
      )
    }

    db.exec('DELETE FROM daily_briefings')
    const insertBriefing = db.prepare(
      `INSERT OR REPLACE INTO daily_briefings (
        id, date_key, generated_at, since_at, payload_json, ai_lead
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    for (const briefing of backup.data.dailyBriefings) {
      if (!briefing.id.trim() || !briefing.date_key.trim()) continue
      insertBriefing.run(
        briefing.id,
        briefing.date_key,
        briefing.generated_at,
        briefing.since_at,
        briefing.payload_json,
        briefing.ai_lead,
      )
    }

    // 7. R10 v3 推演：基准 → 分叉 → 访谈（父运行先入库，保证 parent_run_id 可追溯）
    db.exec('DELETE FROM swarm_interviews')
    db.exec('DELETE FROM swarm_runs')
    const insertSwarmRun = db.prepare(
      `INSERT INTO swarm_runs (
        id, topic_id, provider_id, provider_kind, model, status, depth, parent_run_id,
        shock_hour, token_budget, tokens_used, usage_estimated, started_at, completed_at,
        duration_ms, payload_json, error_code, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const insertStubSwarmTopic = db.prepare(
      `INSERT INTO topics (
        id, headline, neutral_summary, domain_theme, tags_json,
        heat_index, temperature_gap_score, temperature_gap_label, sparkline_json,
        has_debate, has_swarm, updated_at
      ) VALUES (?, ?, '', 'general', '[]', 0, 0, 'balanced', '[]', 0, 1, ?)`,
    )
    const orderedSwarmRuns = backup.data.swarmRuns
    const restoredSwarmIds = new Set<string>()
    for (const run of orderedSwarmRuns) {
      if (!run.id.trim()) continue
      if (!hasTopicStmt.get(run.topic_id)) {
        insertStubSwarmTopic.run(run.topic_id, `历史推演议题 ${run.topic_id}`, run.started_at)
      }
      insertSwarmRun.run(
        run.id,
        run.topic_id,
        run.provider_id,
        run.provider_kind,
        run.model,
        run.status,
        run.depth,
        run.parent_run_id && restoredSwarmIds.has(run.parent_run_id) ? run.parent_run_id : null,
        run.shock_hour,
        run.token_budget,
        run.tokens_used,
        run.usage_estimated,
        run.started_at,
        run.completed_at,
        run.duration_ms,
        run.payload_json,
        run.error_code,
        run.error_message,
      )
      restoredSwarmIds.add(run.id)
    }
    const insertSwarmInterview = db.prepare(
      `INSERT OR REPLACE INTO swarm_interviews (
        id, run_id, cohort_id, cluster_id, question, answer, cited_source_ids_json,
        step_hour, model, created_at, tokens_used, usage_estimated, token_budget
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    for (const interview of backup.data.swarmInterviews) {
      if (!interview.id.trim() || !restoredSwarmIds.has(interview.run_id)) continue
      insertSwarmInterview.run(
        interview.id,
        interview.run_id,
        interview.cohort_id,
        interview.cluster_id,
        interview.question,
        interview.answer,
        interview.cited_source_ids_json,
        interview.step_hour,
        interview.model,
        interview.created_at,interview.tokens_used??null,interview.usage_estimated??null,interview.token_budget??null,
      )
    }

    // R11：恢复后统一按恢复出的 swarm_runs 重算 topics.has_swarm（含清掉旧标记）。
    db.exec(`
      UPDATE topics SET has_swarm = CASE
        WHEN EXISTS (
          SELECT 1 FROM swarm_runs run
          WHERE run.topic_id = topics.id
            AND (run.status IN ('completed', 'aborted')
                 OR (run.status = 'failed' AND run.payload_json IS NOT NULL AND run.payload_json <> ''))
        ) THEN 1 ELSE 0 END
    `)

    // R19：恢复选题单（可选块，兼容不含 dossiers 的旧版 v1-v4 备份）
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'topic_dossiers'").get()) {
      db.exec('DELETE FROM dossier_drafts; DELETE FROM dossier_items; DELETE FROM topic_dossiers')
      if (backup.data.dossiers) {
        const insertDossier = db.prepare(
          `INSERT INTO topic_dossiers (
            id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        const restoredDossierIds = new Set<string>()
        for (const d of backup.data.dossiers.topicDossiers) {
          if (!d.id.trim()) continue
          insertDossier.run(
            d.id,
            d.title,
            d.angle_note,
            d.target_platform,
            d.status,
            d.tags_json,
            d.draft_markdown,
            d.created_at,
            d.updated_at,
          )
          restoredDossierIds.add(d.id)
        }
        const insertDossierItem = db.prepare(
          `INSERT OR IGNORE INTO dossier_items (
            id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        for (const item of backup.data.dossiers.dossierItems) {
          if (!item.id.trim() || !restoredDossierIds.has(item.dossier_id)) continue
          insertDossierItem.run(
            item.id,
            item.dossier_id,
            item.item_kind,
            item.entity_id,
            item.title,
            item.url,
            item.excerpt,
            item.user_note,
            item.sort_order,
            item.added_at,
          )
        }
        const insertDossierDraft = db.prepare(
          `INSERT OR REPLACE INTO dossier_drafts (
            id, dossier_id, mode, target_platform, provider_id, provider_kind, model, status,
            token_budget, tokens_used, usage_estimated, payload_json, error_code, error_message,
            started_at, completed_at, duration_ms
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        for (const dr of backup.data.dossiers.dossierDrafts) {
          if (!dr.id.trim() || !restoredDossierIds.has(dr.dossier_id)) continue
          const safeStatus = dr.status === 'running' ? 'aborted' : dr.status
          insertDossierDraft.run(
            dr.id,
            dr.dossier_id,
            dr.mode,
            dr.target_platform,
            dr.provider_id,
            dr.provider_kind,
            dr.model,
            safeStatus,
            dr.token_budget,
            dr.tokens_used,
            dr.usage_estimated,
            dr.payload_json,
            dr.error_code,
            dr.error_message,
            dr.started_at,
            dr.completed_at,
            dr.duration_ms,
          )
        }
      }
    }

    // R20：恢复网页监测、搜索源与副驾驶会话/消息（可选块，兼容不含 r20 的旧版 v1-v4 备份）
    if (
      db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'web_watch_sources'").get() &&
      db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'search_watch_feeds'").get() &&
      db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'copilot_sessions'").get() &&
      db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'copilot_messages'").get()
    ) {
      db.exec('DELETE FROM copilot_messages; DELETE FROM copilot_sessions; DELETE FROM search_watch_feeds; DELETE FROM web_watch_sources')
      if (backup.data.r20) {
        const insertWebWatch = db.prepare(
          `INSERT OR IGNORE INTO web_watch_sources (
            id, name, page_url, item_selector, title_selector, link_selector, summary_selector, date_selector,
            category, region, enabled, last_synced_at, last_success_at, last_error, consecutive_failures,
            cooldown_until, item_count, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        for (const w of backup.data.r20.webWatchSources) {
          if (!w.id.trim() || !w.page_url.trim()) continue
          insertWebWatch.run(
            w.id, w.name, w.page_url, w.item_selector, w.title_selector, w.link_selector, w.summary_selector,
            w.date_selector, w.category, w.region, w.enabled, w.last_synced_at, w.last_success_at, w.last_error,
            w.consecutive_failures, w.cooldown_until, w.item_count, w.created_at, w.updated_at,
          )
        }
        const insertSearchWatch = db.prepare(
          `INSERT OR IGNORE INTO search_watch_feeds (
            id, name, query, exclude_terms_json, provider, custom_template_url, language, freshness_days,
            category, region, enabled, daily_quota_limit, daily_requests_used, quota_date, last_synced_at,
            last_success_at, last_error, consecutive_failures, cooldown_until, item_count, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        for (const s of backup.data.r20.searchWatchFeeds) {
          if (!s.id.trim()) continue
          insertSearchWatch.run(
            s.id, s.name, s.query, s.exclude_terms_json, s.provider, s.custom_template_url, s.language,
            s.freshness_days, s.category, s.region, s.enabled, s.daily_quota_limit, s.daily_requests_used,
            s.quota_date, s.last_synced_at, s.last_success_at, s.last_error, s.consecutive_failures,
            s.cooldown_until, s.item_count, s.created_at, s.updated_at,
          )
        }
        const restoredSessionIds = new Set<string>()
        const insertSession = db.prepare(
          `INSERT OR IGNORE INTO copilot_sessions (id, title, scope_kind, scope_entity_id, scope_url, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        for (const s of backup.data.r20.copilotSessions) {
          if (!s.id.trim()) continue
          insertSession.run(s.id, s.title, s.scope_kind, s.scope_entity_id, s.scope_url, s.created_at, s.updated_at)
          restoredSessionIds.add(s.id)
        }
        const insertMessage = db.prepare(
          `INSERT OR REPLACE INTO copilot_messages (
            id, session_id, role, mode, content, citations_json, provider_id, model, status,
            token_budget, tokens_used, usage_estimated, error_code, error_message, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        for (const m of backup.data.r20.copilotMessages) {
          if (!m.id.trim() || !restoredSessionIds.has(m.session_id)) continue
          insertMessage.run(
            m.id, m.session_id, m.role, m.mode, m.content, m.citations_json, m.provider_id, m.model,
            m.status === 'running' ? 'aborted' : m.status, m.token_budget, m.tokens_used, m.usage_estimated,
            m.error_code, m.error_message, m.created_at,
          )
        }
      }
    }

    // R21：恢复分组、自托管同步账号（不含密钥）、音频断点、本地周报、删除墓碑与同步运行记录
    if (
      db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'feed_groups'").get() &&
      db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'weekly_reviews'").get()
    ) {
      db.exec(
        'DELETE FROM local_sync_runs; DELETE FROM local_sync_tombstones; DELETE FROM weekly_reviews; DELETE FROM audio_playback_state; DELETE FROM feed_group_members; DELETE FROM feed_groups; DELETE FROM feed_sync_accounts;',
      )
      if (backup.data.r21) {
        const insertGroup = db.prepare(
          `INSERT OR IGNORE INTO feed_groups (id, name, parent_id, sort_order, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        for (const g of backup.data.r21.feedGroups) {
          if (!g.id.trim()) continue
          insertGroup.run(g.id, g.name, g.parent_id, g.sort_order, g.source, g.created_at, g.updated_at)
        }
        const insertMember = db.prepare(
          `INSERT OR IGNORE INTO feed_group_members (group_id, feed_url, feed_title, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        for (const m of backup.data.r21.feedGroupMembers) {
          if (!m.group_id.trim() || !m.feed_url.trim()) continue
          insertMember.run(m.group_id, m.feed_url, m.feed_title, m.created_at)
        }
        const insertAccount = db.prepare(
          `INSERT OR IGNORE INTO feed_sync_accounts (
             id, provider, name, base_url, username, enabled, allow_lan_self_hosted, last_synced_at,
             last_success_at, last_error, consecutive_failures, cooldown_until, item_count, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        for (const a of backup.data.r21.feedSyncAccounts) {
          if (!a.id.trim() || !a.base_url.trim()) continue
          insertAccount.run(
            a.id, a.provider, a.name, a.base_url, a.username, a.enabled, a.allow_lan_self_hosted,
            a.last_synced_at, a.last_success_at, a.last_error, a.consecutive_failures, a.cooldown_until,
            a.item_count, a.created_at, a.updated_at,
          )
        }
        const insertAudio = db.prepare(
          `INSERT OR REPLACE INTO audio_playback_state (audio_url, kind, position_sec, duration_sec, rate, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        for (const s of backup.data.r21.audioPlaybackState) {
          if (!s.audio_url.trim()) continue
          insertAudio.run(s.audio_url, s.kind, s.position_sec, s.duration_sec, s.rate, s.updated_at)
        }
        const insertReview = db.prepare(
          `INSERT OR IGNORE INTO weekly_reviews (id, week_key, range_start, range_end, generated_at, payload_json, topic_ids_json)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        for (const r of backup.data.r21.weeklyReviews) {
          if (!r.id.trim() || !r.week_key.trim()) continue
          insertReview.run(r.id, r.week_key, r.range_start, r.range_end, r.generated_at, r.payload_json, r.topic_ids_json)
        }
        const insertTombstone = db.prepare(
          `INSERT OR REPLACE INTO local_sync_tombstones (entity_kind, entity_id, deleted_at, device_id)
           VALUES (?, ?, ?, ?)`,
        )
        for (const t of backup.data.r21.localSyncTombstones) {
          if (!t.entity_kind.trim() || !t.entity_id.trim()) continue
          insertTombstone.run(t.entity_kind, t.entity_id, t.deleted_at, t.device_id)
        }
        const insertRun = db.prepare(
          `INSERT OR REPLACE INTO local_sync_runs (id, mode, status, started_at, completed_at, stats_json, error_message)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        for (const run of backup.data.r21.localSyncRuns) {
          if (!run.id.trim()) continue
          insertRun.run(
            run.id,
            run.mode,
            run.status === 'running' ? 'aborted' : run.status,
            run.started_at,
            run.completed_at,
            run.stats_json,
            run.error_message,
          )
        }
      }
    }

    db.exec("UPDATE topics SET has_debate=EXISTS(SELECT 1 FROM debate_runs WHERE topic_id=topics.id AND status='completed')")
    rebuildSearchIndex(db)
    if (db.prepare('PRAGMA foreign_key_check').get()) throw Error('恢复数据关联校验失败')
    db.exec('COMMIT')
    inTransaction = false

    if (options.failBeforeFileWrite) {
      throw new Error('Simulated file write failure for rollback verification')
    }

    if (backup.data.settings !== null) {
      atomicWriteUtf8(getSettingsPath(), JSON.stringify(backup.data.settings, null, 2))
    }
    if (backup.data.workspace !== null) {
      atomicWriteUtf8(getWorkspacePath(), JSON.stringify(backup.data.workspace, null, 2))
    } else atomicWriteUtf8(getWorkspacePath(), "null")


    if (usesDefaultDb) {
      rmSync(journalPath())
      invalidateDatabaseRevision()
    }
    return {
      ok: true,
      backupDir: manifest.backupDir,
      restoredAt,
      counts: summarizeBackupCounts(backup),
    }
  } catch (error) {
    if (inTransaction) {
      try {
        db.exec('ROLLBACK')
      } catch {
        // Ignore rollback failure
      }
    }
    if (!usesDefaultDb) {
      // Close custom test DB before overwriting file on disk
      try {
        db.close()
      } catch {
        // Ignore close failure
      }
    }
    const rolledBack = rollbackFromSnapshot(manifest, usesDefaultDb)
    if (rolledBack && usesDefaultDb) rmSync(journalPath(),{force:true})
    return {
      ok: false,
      backupDir: manifest.backupDir,
      rolledBack,
      error: error instanceof Error ? error.message : '恢复备份时发生未知错误，已自动回滚',
    }
  }
}

export function exportFullWorkspaceBackupToFile(
  filePath: string,
  dbInstance?: DatabaseSync,
): BackupExportResult {
  try {
    const backup = buildFullWorkspaceBackup(dbInstance)
    const serialized = JSON.stringify(backup, null, 2)
    atomicWriteUtf8(filePath, serialized)
    return {
      ok: true,
      filePath,
      bytes: Buffer.byteLength(serialized, 'utf8'),
      counts: summarizeBackupCounts(backup),
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : '导出全量工作台备份失败',
    }
  }
}

export function restoreFullWorkspaceBackupFromFile(
  filePath: string,
  options: RestoreOptions = {},
): BackupImportResult {
  if (!existsSync(filePath)) {
    return { ok: false, error: '所选备份文件不存在' }
  }
  const stat = statSync(filePath)
  if (stat.size > MAX_BACKUP_FILE_BYTES) {
    return { ok: false, error: '备份文件超过 50 MB 上限，已拒绝导入' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(filePath, 'utf8')) as unknown
  } catch {
    return { ok: false, error: '无法解析备份文件，请确认文件为合法 JSON' }
  }

  const result = restoreFullWorkspaceBackupPayload(parsed, options)
  return { ...result, filePath }
}

export async function exportBackupWithDialog(
  parentWindow?: BrowserWindow,
): Promise<BackupExportResult> {
  const dateTag = new Date().toISOString().slice(0, 10)
  const options: Electron.SaveDialogOptions = {
    title: '导出 GlassNews 全量工作台备份',
    defaultPath: `glassnews-backup-${dateTag}.json`,
    filters: [{ name: 'GlassNews 备份文件 (*.json)', extensions: ['json'] }],
  }
  const picked = parentWindow
    ? await dialog.showSaveDialog(parentWindow, options)
    : await dialog.showSaveDialog(options)
  if (picked.canceled || !picked.filePath) {
    return { ok: false, canceled: true }
  }
  return exportFullWorkspaceBackupToFile(picked.filePath)
}

export async function importBackupWithDialog(
  parentWindow?: BrowserWindow,
  beforeRestore?: () => Promise<void>,
): Promise<BackupImportResult> {
  const options: Electron.OpenDialogOptions = {
    title: '选择 GlassNews 全量工作台备份文件',
    properties: ['openFile'],
    filters: [{ name: 'GlassNews 备份文件 (*.json)', extensions: ['json'] }],
  }
  const picked = parentWindow
    ? await dialog.showOpenDialog(parentWindow, options)
    : await dialog.showOpenDialog(options)
  if (picked.canceled || !picked.filePaths?.[0]) {
    return { ok: false, canceled: true }
  }
  try {
    const payload = JSON.parse(readFileSync(picked.filePaths[0],'utf8'))
    const result = validateBackupPayload(payload)
    if (!result.ok) return result
    const db = getDatabase()
    const data = result.backup.data
    const e = data.evidence
    const preview = await dialog.showMessageBox({
      type:'warning', buttons:['取消','恢复工作台'], defaultId:0,cancelId:0,
      message:'替换当前工作台，保留本地新闻缓存？',
      detail: [
        '将先创建回滚快照。订阅 '+db.prepare('SELECT COUNT(*) n FROM feeds').get()?.n+' → '+data.feeds.length,
        '研判 '+data.debateRuns.length+' · 推演 '+data.swarmRuns.length+' · 访谈 '+data.swarmInterviews.length,
        e ? '关联专题 '+e.topics.length+' · 来源 '+e.sources.length+' · 冲突另存 '+conflicts(db,e).size : '旧版备份缺少关联新闻，部分历史可能无法回溯',
        '不包含离线正文和配图。'
      ].join('\n')
    })
    if (preview.response !== 1) return {ok:false,canceled:true}
    await beforeRestore?.()
    return restoreFullWorkspaceBackupPayload(payload)
  } catch (error) { return {ok:false,error:String(error)} }
}
