import type { PaperThemeId } from '@/styles/palette'
import type { UiLocale } from '@/i18n'
import type { LocalSyncEntityKind } from '@/contracts/r21'

export const MOBILE_SCHEMA_VERSION = 4

export type MobileTimeBasis = 'published' | 'source_updated' | 'unknown'
export type MobileNetworkTier = 'cn-direct' | 'global'
export type MobileTrackingStatus = 'tracking' | 'archived'
export type MobileTombstoneKind =
  | 'bookmark'
  | 'tracking'
  | 'read_item'
  | 'read_state'
  | 'feed'
  | 'highlight'
  | 'audio_state'
  | 'feed_group'
  | 'feed_group_member'
  | 'settings_subset'
  | 'dossier'
  | 'dossier_item'
  | 'dossier_draft'
  | 'web_watch'
  | 'search_watch'
  | 'smart_channel'
  | 'automation_rule'

export type MobileArticleStatus = 'ready' | 'login_wall' | 'error' | 'offline_missing'
export type MobileHighlightColor = 'amber' | 'sage' | 'rose'
export type MobileAudioKind = 'article' | 'podcast'
export type MobileCommentScopeKind = 'article' | 'topic'
export type MobileLocalSyncRunStatus = 'running' | 'completed' | 'failed' | 'aborted'

/**
 * Normalize legacy A1 `'read_item'` tombstone kind to R21 canonical `'read_state'`.
 */
export function normalizeMobileTombstoneKind(kind: MobileTombstoneKind | string): MobileTombstoneKind {
  if (kind === 'read_item') return 'read_state'
  return kind as MobileTombstoneKind
}

export interface MobileSettings {
  networkMode: MobileNetworkTier
  paperTheme: PaperThemeId
  locale: UiLocale
  fontScale: number
  retentionDays: 7 | 14 | 30
  enabledSourcePacks: string[]
  disabledAdapters: string[]
  defaultTranslationTarget: 'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ko'
  dismissedGlobalHint: boolean
  followSystemDark: boolean
  // Stage A2 additions (non-secret preferences only)
  mutedKeywords: string[]
  spotlightKeywords: string[]
  wifiOnlyImages: boolean
  wifiAutoRefreshOnLaunch: boolean
  hapticsEnabled: boolean
  ttsRate: number
  podcastRate: number
  webdavEnabled: boolean
  webdavUrl: string
  webdavUsername: string
  webdavRemotePath: string
  webdavAllowLanSelfHosted: boolean
  webdavPassphraseProtected: boolean
  // Stage A3 additions (non-secret preferences only; all optional with defaults)
  byokEnabled: boolean
  byokProviders: MobileByokProviderConfig[]
  byokActiveProviderId: string
  byokCopilotTokenBudget: number
  byokCommentTokenBudget: number
  hideUnverifiedRumorsInFeed: boolean
  readerFontFamily: 'serif' | 'sans'
  readerLineHeight: number
  webdavAutoSync: boolean
  webdavAutoSyncWifiOnly: boolean
  searchHistory: string[]
  // Stage A4 additions (non-secret preferences only; all optional with defaults)
  onboardingCompleted: boolean
  backgroundSyncEnabled: boolean
  backgroundSyncIntervalMinutes: number
  backgroundSyncWifiOnly: boolean
  notificationsEnabled: boolean
  quietHoursStart: string
  quietHoursEnd: string
  dailyNotificationCap: number
  sleepTimerMinutes: number
  swipeGesturesEnabled: boolean
  offlineImageCacheMaxMb: number
}

/** Non-secret BYOK provider metadata. API keys live only in Android Keystore (`byok-api-key:<id>`). */
export interface MobileByokProviderConfig {
  id: string
  kind: 'openai-compatible' | 'anthropic' | 'ollama'
  label: string
  baseUrl: string
  model: string
  allowLanSelfHosted?: boolean
}

export const DEFAULT_MOBILE_SETTINGS: MobileSettings = {
  networkMode: 'cn-direct',
  paperTheme: 'studio-white',
  locale: 'zh-CN',
  fontScale: 1,
  retentionDays: 14,
  enabledSourcePacks: [],
  disabledAdapters: [],
  defaultTranslationTarget: 'zh-CN',
  dismissedGlobalHint: false,
  followSystemDark: false,
  mutedKeywords: [],
  spotlightKeywords: [],
  wifiOnlyImages: false,
  wifiAutoRefreshOnLaunch: true,
  hapticsEnabled: true,
  ttsRate: 1.0,
  podcastRate: 1.0,
  webdavEnabled: false,
  webdavUrl: '',
  webdavUsername: '',
  webdavRemotePath: '/glassnews-sync',
  webdavAllowLanSelfHosted: false,
  webdavPassphraseProtected: false,
  byokEnabled: false,
  byokProviders: [],
  byokActiveProviderId: '',
  byokCopilotTokenBudget: 6000,
  byokCommentTokenBudget: 4000,
  hideUnverifiedRumorsInFeed: false,
  readerFontFamily: 'serif',
  readerLineHeight: 1.7,
  webdavAutoSync: false,
  webdavAutoSyncWifiOnly: true,
  searchHistory: [],
  onboardingCompleted: false,
  backgroundSyncEnabled: false,
  backgroundSyncIntervalMinutes: 60,
  backgroundSyncWifiOnly: true,
  notificationsEnabled: false,
  quietHoursStart: '23:00',
  quietHoursEnd: '07:00',
  dailyNotificationCap: 3,
  sleepTimerMinutes: 0,
  swipeGesturesEnabled: true,
  offlineImageCacheMaxMb: 80,
}

export interface MobileSourceRow {
  id: string
  url: string
  normalized_url: string
  platform: string
  region: string
  detected_lang: string
  title: string
  excerpt: string
  author_handle: string
  published_at: string | null
  source_updated_at: string | null
  captured_at: string
  time_basis: MobileTimeBasis
  category: string
  source_rank: number | null
  heat_raw: string
  network_tier: MobileNetworkTier
  engagement_score: number
  is_ai_related: number
  ai_tags_json: string
  culture_tags_json: string
  source_label: string
  content_hash: string
  raw_payload: string
  // Stage A2 schema v2 incremental columns (optional for backward compatibility)
  external_item_id?: string | null
  comment_rss_url?: string | null
  audio_url?: string | null
  audio_mime?: string | null
  audio_duration_sec?: number | null
}

export interface MobileTopicRow {
  id: string
  headline: string
  neutral_summary: string
  category: string
  tags_json: string
  heat_index: number
  temperature_gap_score: number
  temperature_gap_label: string
  is_ai_related: number
  ai_tags_json: string
  culture_tags_json: string
  updated_at: string
}

export interface MobileTopicSourceRow {
  topic_id: string
  source_id: string
}

export interface MobileAdapterStateRow {
  adapter_id: string
  enabled: number
  network_tier: MobileNetworkTier
  last_synced_at: string | null
  last_success_at: string | null
  last_error: string | null
  consecutive_failures: number
  item_count: number
  error_kind: string | null
}

export interface MobileFeedRow {
  id: string
  url: string
  title: string
  category: string
  enabled: number
  last_synced_at: string | null
  last_error: string | null
  created_at: string
}

export interface MobileArticleCacheRow {
  url_hash: string
  url: string
  normalized_url: string
  title: string
  byline: string
  site_name: string
  published_at: string | null
  blocks_json: string
  plain_text: string
  excerpt: string
  content_source: string
  status: MobileArticleStatus
  error_message: string | null
  fetched_at: string
  pinned_offline: number
}

export interface MobileReadItemRow {
  item_key: string
  read_at: string
}

export interface MobileBookmarkRow {
  item_key: string
  url: string
  normalized_url: string
  title: string
  platform: string
  topic_id: string | null
  excerpt: string
  created_at: string
  updated_at: string
}

export interface MobileTopicTrackingRow {
  topic_id: string
  headline: string
  status: MobileTrackingStatus
  pinned: number
  updated_at: string
}

export interface MobileTombstoneRow {
  entity_kind: MobileTombstoneKind
  entity_id: string
  deleted_at: string
  device_id: string
}

export interface MobileTranslationCacheRow {
  cache_key: string
  target_lang: string
  engine: string
  translated_text: string
  updated_at: string
}

export interface MobileKvRow {
  key: string
  value: string
  updated_at: string
}

/* ------------------------------------------------------------------ */
/* Stage A2 Schema v2 Tables                                           */
/* ------------------------------------------------------------------ */

export interface MobileHighlightRow {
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
  color: MobileHighlightColor
  note: string
  created_at: string
  updated_at: string
}

export interface MobileReadingProgressRow {
  url_hash: string
  normalized_url: string
  scroll_ratio: number
  block_index: number
  updated_at: string
}

export interface MobileAudioStateRow {
  audio_url: string
  kind: MobileAudioKind
  title: string
  position_sec: number
  duration_sec: number
  rate: number
  updated_at: string
}

export interface MobileFeedGroupRow {
  id: string
  name: string
  parent_id: string | null
  sort_order: number
  source: 'opml' | 'sync' | 'manual'
  created_at: string
  updated_at: string
}

export interface MobileFeedGroupMemberRow {
  group_id: string
  feed_url: string
  feed_title: string
  created_at: string
}

export interface MobileCommentCacheRow {
  cache_key: string
  scope_kind: MobileCommentScopeKind
  target_id: string
  payload_json: string
  comment_count: number
  fetched_at: string
  expires_at: string
}

export interface MobileSyncPassthroughRow {
  entity_kind: LocalSyncEntityKind
  entity_id: string
  updated_at: string
  device_id: string
  payload_json: string
}

export interface MobileLocalSyncRunRow {
  id: string
  mode: 'webdav'
  status: MobileLocalSyncRunStatus
  started_at: string
  completed_at: string | null
  stats_json: string
  error_message: string | null
}

/** Schema v1 core tables (13 tables, preserved for A1 gate compatibility). */
export const MOBILE_SCHEMA_TABLES = [
  'mobile_schema_meta',
  'sources',
  'topics',
  'topic_sources',
  'source_adapters_state',
  'feeds',
  'article_cache',
  'read_items',
  'bookmarks',
  'topic_trackings',
  'mobile_sync_tombstones',
  'translation_cache',
  'mobile_kv',
] as const

/** Schema v2 incremental tables (8 tables). */
export const MOBILE_SCHEMA_V2_TABLES = [
  'article_highlights',
  'reading_progress',
  'audio_playback_state',
  'feed_groups',
  'feed_group_members',
  'external_comment_cache',
  'sync_passthrough_entities',
  'local_sync_runs',
] as const

/** Schema v3 incremental tables (13 physical tables across 12 feature areas). */
export const MOBILE_SCHEMA_V3_TABLES = [
  'report_revisions',
  'source_rank_history',
  'topic_rumor_state',
  'topic_dossiers',
  'dossier_items',
  'feed_sync_accounts',
  'feed_sync_item_map',
  'feed_sync_outbox',
  'web_watch_sources',
  'search_watch_feeds',
  'copilot_sessions',
  'copilot_messages',
  'weekly_reviews',
] as const

/** Schema v4 incremental tables (6 tables). */
export const MOBILE_SCHEMA_V4_TABLES = [
  'smart_channels',
  'local_automation_rules',
  'rule_match_logs',
  'audio_play_queue',
  'offline_image_cache',
  'lan_transfer_runs',
] as const

export const MOBILE_SCHEMA_ALL_TABLES = [
  ...MOBILE_SCHEMA_TABLES,
  ...MOBILE_SCHEMA_V2_TABLES,
  ...MOBILE_SCHEMA_V3_TABLES,
  ...MOBILE_SCHEMA_V4_TABLES,
] as const

export const MOBILE_SOURCE_V2_COLUMNS: ReadonlyArray<{ name: string; ddl: string }> = [
  { name: 'external_item_id', ddl: 'ALTER TABLE sources ADD COLUMN external_item_id TEXT' },
  { name: 'comment_rss_url', ddl: 'ALTER TABLE sources ADD COLUMN comment_rss_url TEXT' },
  { name: 'audio_url', ddl: 'ALTER TABLE sources ADD COLUMN audio_url TEXT' },
  { name: 'audio_mime', ddl: 'ALTER TABLE sources ADD COLUMN audio_mime TEXT' },
  { name: 'audio_duration_sec', ddl: 'ALTER TABLE sources ADD COLUMN audio_duration_sec INTEGER' },
]

export const MOBILE_SCHEMA_V1_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS mobile_schema_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sources (
    id TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    normalized_url TEXT NOT NULL,
    platform TEXT NOT NULL,
    region TEXT NOT NULL,
    detected_lang TEXT NOT NULL,
    title TEXT NOT NULL,
    excerpt TEXT NOT NULL DEFAULT '',
    author_handle TEXT NOT NULL DEFAULT '',
    published_at TEXT,
    source_updated_at TEXT,
    captured_at TEXT NOT NULL,
    time_basis TEXT NOT NULL DEFAULT 'unknown',
    category TEXT NOT NULL DEFAULT 'general',
    source_rank INTEGER,
    heat_raw TEXT NOT NULL DEFAULT '',
    network_tier TEXT NOT NULL DEFAULT 'cn-direct',
    engagement_score REAL NOT NULL DEFAULT 0,
    is_ai_related INTEGER NOT NULL DEFAULT 0,
    ai_tags_json TEXT NOT NULL DEFAULT '[]',
    culture_tags_json TEXT NOT NULL DEFAULT '[]',
    source_label TEXT NOT NULL DEFAULT '',
    content_hash TEXT NOT NULL DEFAULT '',
    raw_payload TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_sources_platform ON sources(platform)`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_sources_captured_at ON sources(captured_at)`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_sources_normalized_url ON sources(normalized_url)`,
  `CREATE TABLE IF NOT EXISTS topics (
    id TEXT PRIMARY KEY,
    headline TEXT NOT NULL,
    neutral_summary TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'general',
    tags_json TEXT NOT NULL DEFAULT '[]',
    heat_index REAL NOT NULL DEFAULT 0,
    temperature_gap_score REAL NOT NULL DEFAULT 0,
    temperature_gap_label TEXT NOT NULL DEFAULT '',
    is_ai_related INTEGER NOT NULL DEFAULT 0,
    ai_tags_json TEXT NOT NULL DEFAULT '[]',
    culture_tags_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_topics_updated_at ON topics(updated_at)`,
  `CREATE TABLE IF NOT EXISTS topic_sources (
    topic_id TEXT NOT NULL,
    source_id TEXT NOT NULL,
    PRIMARY KEY(topic_id, source_id),
    FOREIGN KEY(topic_id) REFERENCES topics(id) ON DELETE CASCADE,
    FOREIGN KEY(source_id) REFERENCES sources(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS source_adapters_state (
    adapter_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    network_tier TEXT NOT NULL DEFAULT 'cn-direct',
    last_synced_at TEXT,
    last_success_at TEXT,
    last_error TEXT,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    item_count INTEGER NOT NULL DEFAULT 0,
    error_kind TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS feeds (
    id TEXT PRIMARY KEY,
    url TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    enabled INTEGER NOT NULL DEFAULT 1,
    last_synced_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS article_cache (
    url_hash TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    normalized_url TEXT NOT NULL,
    title TEXT NOT NULL,
    byline TEXT NOT NULL DEFAULT '',
    site_name TEXT NOT NULL DEFAULT '',
    published_at TEXT,
    blocks_json TEXT NOT NULL DEFAULT '[]',
    plain_text TEXT NOT NULL DEFAULT '',
    excerpt TEXT NOT NULL DEFAULT '',
    content_source TEXT NOT NULL DEFAULT 'readability',
    status TEXT NOT NULL DEFAULT 'ready',
    error_message TEXT,
    fetched_at TEXT NOT NULL,
    pinned_offline INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_article_cache_fetched_at ON article_cache(fetched_at)`,
  `CREATE TABLE IF NOT EXISTS read_items (
    item_key TEXT PRIMARY KEY,
    read_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS bookmarks (
    item_key TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    normalized_url TEXT NOT NULL,
    title TEXT NOT NULL,
    platform TEXT NOT NULL,
    topic_id TEXT,
    excerpt TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS topic_trackings (
    topic_id TEXT PRIMARY KEY,
    headline TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'tracking',
    pinned INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS mobile_sync_tombstones (
    entity_kind TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    deleted_at TEXT NOT NULL,
    device_id TEXT NOT NULL,
    PRIMARY KEY(entity_kind, entity_id)
  )`,
  `CREATE TABLE IF NOT EXISTS translation_cache (
    cache_key TEXT PRIMARY KEY,
    target_lang TEXT NOT NULL,
    engine TEXT NOT NULL,
    translated_text TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_translation_cache_updated_at ON translation_cache(updated_at)`,
  `CREATE TABLE IF NOT EXISTS mobile_kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
]

export const MOBILE_SCHEMA_V2_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS article_highlights (
    id TEXT PRIMARY KEY,
    article_url TEXT NOT NULL,
    normalized_url TEXT NOT NULL,
    article_title TEXT NOT NULL DEFAULT '',
    platform TEXT NOT NULL DEFAULT '',
    source_label TEXT,
    block_index INTEGER NOT NULL DEFAULT 0,
    start_offset INTEGER NOT NULL DEFAULT 0,
    end_offset INTEGER NOT NULL DEFAULT 0,
    quote_text TEXT NOT NULL,
    prefix_text TEXT NOT NULL DEFAULT '',
    suffix_text TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT 'amber',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_highlights_normalized_url ON article_highlights(normalized_url)`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_highlights_updated_at ON article_highlights(updated_at)`,
  `CREATE TABLE IF NOT EXISTS reading_progress (
    url_hash TEXT PRIMARY KEY,
    normalized_url TEXT NOT NULL,
    scroll_ratio REAL NOT NULL DEFAULT 0,
    block_index INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS audio_playback_state (
    audio_url TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'article',
    title TEXT NOT NULL DEFAULT '',
    position_sec REAL NOT NULL DEFAULT 0,
    duration_sec REAL NOT NULL DEFAULT 0,
    rate REAL NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS feed_groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    parent_id TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'manual',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS feed_group_members (
    group_id TEXT NOT NULL,
    feed_url TEXT NOT NULL,
    feed_title TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    PRIMARY KEY(group_id, feed_url)
  )`,
  `CREATE TABLE IF NOT EXISTS external_comment_cache (
    cache_key TEXT PRIMARY KEY,
    scope_kind TEXT NOT NULL,
    target_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    comment_count INTEGER NOT NULL DEFAULT 0,
    fetched_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_comment_cache_expires_at ON external_comment_cache(expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_comment_cache_fetched_at ON external_comment_cache(fetched_at)`,
  `CREATE TABLE IF NOT EXISTS sync_passthrough_entities (
    entity_kind TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    device_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    PRIMARY KEY(entity_kind, entity_id)
  )`,
  `CREATE TABLE IF NOT EXISTS local_sync_runs (
    id TEXT PRIMARY KEY,
    mode TEXT NOT NULL DEFAULT 'webdav',
    status TEXT NOT NULL DEFAULT 'running',
    started_at TEXT NOT NULL,
    completed_at TEXT,
    stats_json TEXT NOT NULL DEFAULT '{}',
    error_message TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_local_sync_runs_started_at ON local_sync_runs(started_at)`,
]

/* ------------------------------------------------------------------ */
/* Stage A3 Schema v3 Tables (12 feature areas / 13 tables)            */
/* ------------------------------------------------------------------ */

export type MobileRumorStateValue = 'none' | 'unverified' | 'confirmed' | 'debunked' | 'disputed' | 'market_signal'
export type MobileDossierStatus = 'inbox' | 'researching' | 'drafting' | 'published'
export type MobileDossierPlatform = 'wechat' | 'bilibili' | 'xiaohongshu' | 'research'
export type MobileDossierItemKind = 'topic' | 'saved' | 'highlight' | 'note'
export type MobileFeedSyncProvider = 'freshrss' | 'miniflux'
export type MobileFeedSyncOutboxAction = 'read' | 'star'
export type MobileCopilotRole = 'user' | 'assistant' | 'system'
export type MobileCopilotMode = 'local_evidence' | 'byok_grounded'
export type MobileCopilotMessageStatus = 'running' | 'completed' | 'failed' | 'aborted'

export interface MobileReportRevisionRow {
  id: number
  topic_id: string
  source_id: string
  label: string
  url: string
  title: string
  excerpt: string
  observed_at: string
  published_at: string | null
  time_basis: MobileTimeBasis
  content_hash: string
  created_at: string
}

export interface MobileSourceRankHistoryRow {
  id: number
  topic_id: string
  source_id: string
  platform: string
  rank: number | null
  rank_delta: number
  captured_at: string
}

export interface MobileTopicRumorStateRow {
  topic_id: string
  auto_state: MobileRumorStateValue
  effective_state: MobileRumorStateValue
  user_override_state: MobileRumorStateValue | null
  user_override_note: string
  user_override_at: string | null
  rumor_domain: string
  before_source_id: string | null
  before_snippet: string | null
  after_source_id: string | null
  after_snippet: string | null
  transitioned_at: string | null
  updated_at: string
}

export interface MobileDossierRow {
  id: string
  title: string
  angle: string
  status: MobileDossierStatus
  target_platform: MobileDossierPlatform
  created_at: string
  updated_at: string
}

export interface MobileDossierItemRow {
  id: string
  dossier_id: string
  item_kind: MobileDossierItemKind
  entity_id: string
  url: string | null
  title: string
  excerpt: string
  user_note: string
  sort_order: number
  added_at: string
}

export interface MobileFeedSyncAccountRow {
  id: string
  provider: MobileFeedSyncProvider
  name: string
  base_url: string
  username: string
  enabled: number
  allow_lan_self_hosted: number
  has_secret_configured: number
  last_synced_at: string | null
  last_success_at: string | null
  last_error: string | null
  consecutive_failures: number
  item_count: number
  created_at: string
  updated_at: string
}

export interface MobileFeedSyncItemMapRow {
  account_id: string
  remote_item_id: string
  local_normalized_url: string
  title: string
  published_at: string | null
  mapped_at: string
}

export interface MobileFeedSyncOutboxRow {
  id: string
  account_id: string
  remote_item_id: string
  action: MobileFeedSyncOutboxAction
  value: number
  attempts: number
  created_at: string
}

export interface MobileWebWatchSourceRow {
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
  item_count: number
  created_at: string
  updated_at: string
}

export interface MobileSearchWatchFeedRow {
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
  item_count: number
  created_at: string
  updated_at: string
}

export interface MobileCopilotSessionRow {
  id: string
  title: string
  scope_kind: string
  scope_entity_id: string | null
  scope_url: string | null
  created_at: string
  updated_at: string
}

export interface MobileCopilotMessageRow {
  id: string
  session_id: string
  role: MobileCopilotRole
  mode: MobileCopilotMode
  content: string
  citations_json: string
  provider_id: string | null
  model: string | null
  status: MobileCopilotMessageStatus
  token_budget: number
  tokens_used: number
  usage_estimated: number
  error_code: string | null
  error_message: string | null
  created_at: string
}

export interface MobileWeeklyReviewRow {
  id: string
  week_key: string
  range_start: string
  range_end: string
  generated_at: string
  topic_ids_json: string
  payload_json: string
}

/* ------------------------------------------------------------------ */
/* Stage A4 Schema v4 Tables (6 new tables)                            */
/* ------------------------------------------------------------------ */

export type MobileSmartChannelRumorFilter = 'any' | 'exclude_unverified' | 'only_unverified'

export interface MobileSmartChannelRow {
  id: string
  name: string
  include_keywords_json: string
  exclude_keywords_json: string
  categories_json: string
  platforms_json: string
  min_heat_index: number
  rumor_filter: MobileSmartChannelRumorFilter
  sort_order: number
  enabled: number
  created_at: string
  updated_at: string
}

export interface MobileLocalAutomationRuleRow {
  id: string
  name: string
  enabled: number
  template_id: string | null
  conditions_json: string
  actions_json: string
  quiet_hours_start: string
  quiet_hours_end: string
  cooldown_minutes: number
  daily_limit: number
  created_at: string
  updated_at: string
}

export interface MobileRuleMatchLogRow {
  id: number
  rule_id: string
  entity_key: string
  entity_id: string
  matched_at: string
  actions_json: string
}

export interface MobileAudioQueueRow {
  id: string
  audio_url: string
  kind: MobileAudioKind
  title: string
  source_url: string
  duration_sec: number
  position_sec: number
  sort_order: number
  is_current: number
  updated_at: string
}

export interface MobileOfflineImageCacheRow {
  cache_key: string
  article_url: string
  image_url: string
  local_path: string
  byte_size: number
  mime: string
  pinned: number
  last_accessed_at: string
  cached_at: string
}

export type MobileLanTransferDirection = 'export' | 'import' | 'sync_push' | 'sync_pull'
export type MobileLanTransferMode = 'lan' | 'gnxfer'
export type MobileLanTransferRunStatus = 'running' | 'completed' | 'failed' | 'aborted'

/** Audit row for LAN / `.gnxfer` transfer. Never stores pairing codes, fingerprints or secrets. */
export interface MobileLanTransferRunRow {
  id: string
  direction: MobileLanTransferDirection
  mode: MobileLanTransferMode
  status: MobileLanTransferRunStatus
  peer_label: string
  item_count: number
  byte_size: number
  duration_ms: number
  error_code: string | null
  started_at: string
  completed_at: string | null
}

export interface MobileStorageTableStat {
  name: string
  rows: number
}

export interface MobileStorageStats {
  driver: 'capacitor-sqlite' | 'indexeddb' | 'memory'
  generatedAt: string
  tables: MobileStorageTableStat[]
  totalRows: number
}

export type MobileStorageCleanupCategory =
  | 'offline-articles'
  | 'comment-cache'
  | 'translation-cache'
  | 'sync-runs'
  | 'copilot-messages'
  | 'offline-images'
  | 'rule-logs'

export interface MobileStorageCleanupReport {
  category: MobileStorageCleanupCategory
  deleted: number
}

export interface MobileIntegrityReport {
  ok: boolean
  driver: 'capacitor-sqlite' | 'indexeddb' | 'memory'
  honestStatus: 'checked' | 'unsupported'
  integrity: string
  generatedAt: string
  vacuumed: boolean
}

export const MOBILE_SCHEMA_V3_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS report_revisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_id TEXT NOT NULL,
    source_id TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    excerpt TEXT NOT NULL DEFAULT '',
    observed_at TEXT NOT NULL,
    published_at TEXT,
    time_basis TEXT NOT NULL DEFAULT 'unknown',
    content_hash TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_report_revisions_topic ON report_revisions(topic_id)`,
  `CREATE TABLE IF NOT EXISTS source_rank_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_id TEXT NOT NULL,
    source_id TEXT NOT NULL,
    platform TEXT NOT NULL DEFAULT '',
    rank INTEGER,
    rank_delta INTEGER NOT NULL DEFAULT 0,
    captured_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_source_rank_history_topic ON source_rank_history(topic_id)`,
  `CREATE TABLE IF NOT EXISTS topic_rumor_state (
    topic_id TEXT PRIMARY KEY,
    auto_state TEXT NOT NULL DEFAULT 'none',
    effective_state TEXT NOT NULL DEFAULT 'none',
    user_override_state TEXT,
    user_override_note TEXT NOT NULL DEFAULT '',
    user_override_at TEXT,
    rumor_domain TEXT NOT NULL DEFAULT 'general',
    before_source_id TEXT,
    before_snippet TEXT,
    after_source_id TEXT,
    after_snippet TEXT,
    transitioned_at TEXT,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS topic_dossiers (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    angle TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'inbox',
    target_platform TEXT NOT NULL DEFAULT 'wechat',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS dossier_items (
    id TEXT PRIMARY KEY,
    dossier_id TEXT NOT NULL,
    item_kind TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    url TEXT,
    title TEXT NOT NULL DEFAULT '',
    excerpt TEXT NOT NULL DEFAULT '',
    user_note TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    added_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_dossier_items_dossier ON dossier_items(dossier_id)`,
  `CREATE TABLE IF NOT EXISTS feed_sync_accounts (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL DEFAULT 'freshrss',
    name TEXT NOT NULL DEFAULT '',
    base_url TEXT NOT NULL DEFAULT '',
    username TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    allow_lan_self_hosted INTEGER NOT NULL DEFAULT 0,
    has_secret_configured INTEGER NOT NULL DEFAULT 0,
    last_synced_at TEXT,
    last_success_at TEXT,
    last_error TEXT,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    item_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS feed_sync_item_map (
    account_id TEXT NOT NULL,
    remote_item_id TEXT NOT NULL,
    local_normalized_url TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    published_at TEXT,
    mapped_at TEXT NOT NULL,
    PRIMARY KEY(account_id, remote_item_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_feed_sync_item_map_url ON feed_sync_item_map(local_normalized_url)`,
  `CREATE TABLE IF NOT EXISTS feed_sync_outbox (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    remote_item_id TEXT NOT NULL,
    action TEXT NOT NULL DEFAULT 'read',
    value INTEGER NOT NULL DEFAULT 1,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_feed_sync_outbox_account ON feed_sync_outbox(account_id)`,
  `CREATE TABLE IF NOT EXISTS web_watch_sources (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    page_url TEXT NOT NULL,
    item_selector TEXT NOT NULL DEFAULT '',
    title_selector TEXT NOT NULL DEFAULT '',
    link_selector TEXT NOT NULL DEFAULT '',
    summary_selector TEXT NOT NULL DEFAULT '',
    date_selector TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'hot',
    region TEXT NOT NULL DEFAULT 'cn',
    enabled INTEGER NOT NULL DEFAULT 1,
    last_synced_at TEXT,
    last_success_at TEXT,
    last_error TEXT,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    item_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS search_watch_feeds (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    query TEXT NOT NULL,
    exclude_terms_json TEXT NOT NULL DEFAULT '[]',
    provider TEXT NOT NULL DEFAULT 'bing-news-rss',
    custom_template_url TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'zh-CN',
    freshness_days INTEGER NOT NULL DEFAULT 7,
    category TEXT NOT NULL DEFAULT 'hot',
    region TEXT NOT NULL DEFAULT 'cn',
    enabled INTEGER NOT NULL DEFAULT 1,
    daily_quota_limit INTEGER NOT NULL DEFAULT 20,
    daily_requests_used INTEGER NOT NULL DEFAULT 0,
    quota_date TEXT NOT NULL DEFAULT '',
    last_synced_at TEXT,
    last_success_at TEXT,
    last_error TEXT,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    item_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS copilot_sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    scope_kind TEXT NOT NULL DEFAULT 'query',
    scope_entity_id TEXT,
    scope_url TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS copilot_messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'assistant',
    mode TEXT NOT NULL DEFAULT 'local_evidence',
    content TEXT NOT NULL DEFAULT '',
    citations_json TEXT NOT NULL DEFAULT '[]',
    provider_id TEXT,
    model TEXT,
    status TEXT NOT NULL DEFAULT 'completed',
    token_budget INTEGER NOT NULL DEFAULT 0,
    tokens_used INTEGER NOT NULL DEFAULT 0,
    usage_estimated INTEGER NOT NULL DEFAULT 0,
    error_code TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_copilot_messages_session ON copilot_messages(session_id)`,
  `CREATE TABLE IF NOT EXISTS weekly_reviews (
    id TEXT PRIMARY KEY,
    week_key TEXT NOT NULL,
    range_start TEXT NOT NULL,
    range_end TEXT NOT NULL,
    generated_at TEXT NOT NULL,
    topic_ids_json TEXT NOT NULL DEFAULT '[]',
    payload_json TEXT NOT NULL DEFAULT '{}'
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_weekly_reviews_week ON weekly_reviews(week_key)`,
]

/* ------------------------------------------------------------------ */
/* Stage A4 Schema v4 Tables (6 new tables)                            */
/* ------------------------------------------------------------------ */

export const MOBILE_SCHEMA_V4_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS smart_channels (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    include_keywords_json TEXT NOT NULL DEFAULT '[]',
    exclude_keywords_json TEXT NOT NULL DEFAULT '[]',
    categories_json TEXT NOT NULL DEFAULT '[]',
    platforms_json TEXT NOT NULL DEFAULT '[]',
    min_heat_index REAL NOT NULL DEFAULT 0,
    rumor_filter TEXT NOT NULL DEFAULT 'any',
    sort_order INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_smart_channels_order ON smart_channels(sort_order, name)`,
  `CREATE TABLE IF NOT EXISTS local_automation_rules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    template_id TEXT,
    conditions_json TEXT NOT NULL DEFAULT '{}',
    actions_json TEXT NOT NULL DEFAULT '{}',
    quiet_hours_start TEXT NOT NULL DEFAULT '',
    quiet_hours_end TEXT NOT NULL DEFAULT '',
    cooldown_minutes INTEGER NOT NULL DEFAULT 0,
    daily_limit INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_local_automation_rules_created ON local_automation_rules(created_at)`,
  `CREATE TABLE IF NOT EXISTS rule_match_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_id TEXT NOT NULL,
    entity_key TEXT NOT NULL,
    entity_id TEXT NOT NULL DEFAULT '',
    matched_at TEXT NOT NULL,
    actions_json TEXT NOT NULL DEFAULT '[]'
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_mobile_rule_match_logs_dedupe ON rule_match_logs(rule_id, entity_key)`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_rule_match_logs_matched_at ON rule_match_logs(matched_at)`,
  `CREATE TABLE IF NOT EXISTS audio_play_queue (
    id TEXT PRIMARY KEY,
    audio_url TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'article',
    title TEXT NOT NULL DEFAULT '',
    source_url TEXT NOT NULL DEFAULT '',
    duration_sec REAL NOT NULL DEFAULT 0,
    position_sec REAL NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_current INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_audio_play_queue_order ON audio_play_queue(sort_order, is_current)`,
  `CREATE TABLE IF NOT EXISTS offline_image_cache (
    cache_key TEXT PRIMARY KEY,
    article_url TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL,
    local_path TEXT NOT NULL,
    byte_size INTEGER NOT NULL DEFAULT 0,
    mime TEXT NOT NULL DEFAULT 'image/jpeg',
    pinned INTEGER NOT NULL DEFAULT 0,
    last_accessed_at TEXT NOT NULL,
    cached_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_offline_image_cache_lru ON offline_image_cache(pinned, last_accessed_at)`,
  `CREATE TABLE IF NOT EXISTS lan_transfer_runs (
    id TEXT PRIMARY KEY,
    direction TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'lan',
    status TEXT NOT NULL DEFAULT 'completed',
    peer_label TEXT NOT NULL DEFAULT '',
    item_count INTEGER NOT NULL DEFAULT 0,
    byte_size INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    error_code TEXT,
    started_at TEXT NOT NULL,
    completed_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mobile_lan_transfer_runs_started ON lan_transfer_runs(started_at)`,
]
