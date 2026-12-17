import type { PaperThemeId } from '@/styles/palette'
import type { UiLocale } from '@/i18n'

export const MOBILE_SCHEMA_VERSION = 1

export type MobileTimeBasis = 'published' | 'source_updated' | 'unknown'
export type MobileNetworkTier = 'cn-direct' | 'global'
export type MobileTrackingStatus = 'tracking' | 'archived'
export type MobileTombstoneKind = 'bookmark' | 'tracking' | 'read_item' | 'feed'
export type MobileArticleStatus = 'ready' | 'login_wall' | 'error' | 'offline_missing'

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
