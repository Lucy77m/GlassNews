import { app } from 'electron'
import type { DatabaseSync } from 'node:sqlite'
import { getDatabase, type DbRow } from './backend/database'
import { exportEvidence, manifest as inventory, type Evidence } from './backend/backup-evidence'
import { readStoredSettings } from './settings-service'
import { readStoredWorkspace } from './workspace-service'
import type {
  BackupAudioPlaybackStateRow,
  BackupCounts,
  BackupDossierDraftRow,
  BackupDossierItemRow,
  BackupCopilotMessageRow,
  BackupCopilotSessionRow,
  BackupDossiersBlock,
  BackupFeedGroupMemberRow,
  BackupFeedGroupRow,
  BackupFeedSyncAccountRow,
  BackupLocalSyncRunRow,
  BackupLocalSyncTombstoneRow,
  BackupR20Block,
  BackupR21Block,
  BackupR23Block,
  BackupLocalImportedDocRow,
  BackupSavedSearchRow,
  BackupTopicCurationOverrideRow,
  BackupSearchWatchFeedRow,
  BackupTopicDossierRow,
  BackupWebWatchSourceRow,
  BackupWeeklyReviewRow,
  GlassNewsBackupV4,
} from './backup-types'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  isPlainObject,
  redactNullableSecretText,
  sanitizeBackupUrl,
  sanitizeBriefingPayloadJson,
  sanitizeSettingsForBackup,
  sanitizeSwarmPayloadJson,
  stripSecretsDeep,
} from './backup-sanitize'
import { MAX_BACKUP_DOCS, selectBackupDocs } from './backup-docs'
import { validateBackupPayload } from './backup-import'
import { portableUndo } from './backup-import-r21-r23'
import { redactSecretText, redactSecretTokens } from './secret-text'

/**
 * 工作台全量备份导出（v4）：聚合 SQLite 业务表、设置与工作区，剥离全部密钥并自检。
 */

function safeQueryAll<T extends DbRow>(db: DatabaseSync, sql: string): T[] {
  return db.prepare(sql).all() as T[]
}

/** Evidence is news text, so only values shaped like a credential are touched. */
function redactEvidence(evidence: Evidence): Evidence {
  const clean = (row: Evidence['topics'][number]) => Object.fromEntries(Object.entries(row).map(([key, value]) =>
    [key, typeof value === 'string' ? redactSecretTokens(value) : value]))
  return Object.fromEntries(Object.entries(evidence).map(([table, rows]) => [table, rows.map(clean)])) as Evidence
}

function readWorkspaceForBackup(db: DatabaseSync): Record<string, unknown> | null {
  const row=db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()
  const payload:unknown=row ? JSON.parse(String(row.payload)) : readStoredWorkspace()
  if(payload==null) return null
  if(!isPlainObject(payload)) throw Error('工作台内容损坏，已停止导出')
  return payload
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

function exportR23Block(db: DatabaseSync): BackupR23Block | undefined {
  const hasTable = (name: string) =>
    Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))
  if (!hasTable('saved_searches') && !hasTable('topic_curation_overrides')) return undefined
  const savedSearches = hasTable('saved_searches')
    ? safeQueryAll(
        db,
        'SELECT id, name, query, scope, filters_json, pinned, created_at, updated_at FROM saved_searches ORDER BY pinned DESC, updated_at DESC',
      ).map((row): BackupSavedSearchRow => ({
        id: String(row.id ?? ''),
        name: redactNullableSecretText(String(row.name ?? '')) ?? '',
        query: redactNullableSecretText(String(row.query ?? '')) ?? '',
        scope: String(row.scope ?? 'all'),
        filters_json: redactNullableSecretText(String(row.filters_json ?? '{}')) ?? '{}',
        pinned: Number(row.pinned ?? 0) ? 1 : 0,
        created_at: String(row.created_at ?? ''),
        updated_at: String(row.updated_at ?? ''),
      }))
    : []
  const topicCurationOverrides = hasTable('topic_curation_overrides')
    ? safeQueryAll(
        db,
        'SELECT id, kind, source_id, from_topic_id, to_topic_id, reason, active, created_at, reverted_at, payload_json FROM topic_curation_overrides ORDER BY created_at DESC, rowid DESC',
      ).map((row): BackupTopicCurationOverrideRow => ({
        id: String(row.id ?? ''),
        kind: String(row.kind ?? 'merge'),
        source_id: row.source_id == null ? null : String(row.source_id),
        from_topic_id: String(row.from_topic_id ?? ''),
        to_topic_id: String(row.to_topic_id ?? ''),
        reason: redactNullableSecretText(String(row.reason ?? '')) ?? '',
        active: Number(row.active ?? 1) ? 1 : 0,
        created_at: String(row.created_at ?? ''),
        reverted_at: row.reverted_at == null ? null : String(row.reverted_at),
        ...portableUndo(row.payload_json),
      }))
    : []
  // 本地导入文档受限导出（≤ 50 篇、合计 ≤ 10 MiB），跳过的篇数写进备份；reading_history 绝不进入备份。
  let documents = selectBackupDocs<BackupLocalImportedDocRow>([])
  if (hasTable('local_imported_docs')) {
    const docCols = new Set(
      (db.prepare('PRAGMA table_info(local_imported_docs)').all() as Array<{ name?: unknown }>).map((c) => String(c.name ?? '')),
    )
    const extraSelect = docCols.has('source_meta_json')
      ? ', author, published_at, page_count, source_meta_json'
      : ''
    const rows = safeQueryAll(
      db,
      `SELECT id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size${extraSelect}, created_at, updated_at
       FROM local_imported_docs WHERE TRIM(id) <> '' AND TRIM(doc_url) <> '' ORDER BY updated_at DESC, id LIMIT ${MAX_BACKUP_DOCS}`,
    )
    const total = Number(db.prepare("SELECT COUNT(*) AS n FROM local_imported_docs WHERE TRIM(id) <> '' AND TRIM(doc_url) <> ''").get()?.n)
    documents = selectBackupDocs(rows.map((row): BackupLocalImportedDocRow => {
      const id = String(row.id)
      const docUrl = String(row.doc_url)
      const blocksJson = redactNullableSecretText(String(row.blocks_json ?? '[]')) ?? '[]'
      const plainText = redactNullableSecretText(String(row.plain_text ?? '')) ?? ''
      const author = row.author == null ? null : redactNullableSecretText(String(row.author))
      const publishedAt = row.published_at == null ? null : String(row.published_at)
      const pageCount = row.page_count == null ? null : Number(row.page_count)
      const sourceMetaJson =
        docCols.has('source_meta_json')
          ? (redactNullableSecretText(String(row.source_meta_json ?? '{}')) ?? '{}')
          : '{}'
      return {
        id,
        doc_url: /^local-doc:\/\/[a-zA-Z0-9-]+$/.test(docUrl) ? docUrl : sanitizeBackupUrl(docUrl),
        file_name: redactNullableSecretText(String(row.file_name ?? '')) ?? '',
        format: String(row.format ?? 'md'),
        title: redactNullableSecretText(String(row.title ?? '')) ?? '',
        blocks_json: blocksJson,
        plain_text: plainText,
        byte_size: Number(row.byte_size ?? 0),
        author,
        published_at: publishedAt,
        page_count: pageCount != null && Number.isFinite(pageCount) ? pageCount : null,
        source_meta_json: sourceMetaJson,
        created_at: String(row.created_at ?? ''),
        updated_at: String(row.updated_at ?? ''),
      }
    }), total)
  }
  const { docs: localImportedDocs, ...localImportedDocsCoverage } = documents
  return { savedSearches, topicCurationOverrides, localImportedDocs, localImportedDocsCoverage }
}

export function buildFullWorkspaceBackup(dbInstance?: DatabaseSync): GlassNewsBackupV4 {
  const db = dbInstance ?? getDatabase()
  const rawSettings = readStoredSettings()
  const cleanSettings = isPlainObject(rawSettings) ? sanitizeSettingsForBackup(rawSettings) : null
  const rawWorkspace = readWorkspaceForBackup(db)
  // Local acknowledgements are reading activity, not portable transition data.
  if (rawWorkspace) delete rawWorkspace.backendChangeReadAt
  const cleanWorkspace = rawWorkspace ? stripSecretsDeep(rawWorkspace) : null

  const feeds = safeQueryAll(
    db,
    'SELECT id, url, title, enabled, last_synced_at, last_error FROM feeds ORDER BY id ASC',
  ).map((row) => ({
    id: String(row.id ?? ''),
    url: sanitizeBackupUrl(String(row.url ?? '')),
    title: row.title == null ? null : redactSecretTokens(String(row.title)),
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
    output_json: row.output_json == null ? null : redactSecretTokens(String(row.output_json)),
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
    repo_json: redactSecretTokens(String(row.repo_json)),
    tags_json: redactSecretText(String(row.tags_json)),
    note: redactSecretText(String(row.note ?? '')),
    release_ids_json: row.release_ids_json == null ? null : String(row.release_ids_json),
    unread_json: redactSecretTokens(String(row.unread_json)),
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

  const hlCols = new Set(
    (db.prepare('PRAGMA table_info(article_highlights)').all() as Array<{ name?: unknown }>).map((c) => String(c.name ?? '')),
  )
  const hlReviewSelect = hlCols.has('review_count')
    ? ', review_count, last_reviewed_at, next_review_at, review_muted'
    : ''
  const articleHighlights = safeQueryAll(
    db,
    `SELECT id, article_url, normalized_url, article_title, platform, source_label,
            block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
            color, note, category${hlReviewSelect}, created_at, updated_at
     FROM article_highlights ORDER BY created_at DESC`,
  ).map((row) => ({
    id: String(row.id ?? ''),
    article_url: sanitizeBackupUrl(String(row.article_url ?? '')),
    normalized_url: sanitizeBackupUrl(String(row.normalized_url ?? '')),
    article_title: redactSecretTokens(String(row.article_title ?? '')),
    platform: String(row.platform ?? ''),
    source_label: row.source_label == null ? null : String(row.source_label),
    block_index: Number(row.block_index ?? 0),
    start_offset: Number(row.start_offset ?? 0),
    end_offset: Number(row.end_offset ?? 0),
    quote_text: redactSecretTokens(String(row.quote_text ?? '')),
    prefix_text: redactSecretTokens(String(row.prefix_text ?? '')),
    suffix_text: redactSecretTokens(String(row.suffix_text ?? '')),
    color: String(row.color ?? 'amber'),
    note: redactNullableSecretText(String(row.note ?? '')) ?? '',
    category: String(row.category ?? 'quote'),
    review_count: Math.max(0, Number(row.review_count ?? 0) || 0),
    last_reviewed_at: row.last_reviewed_at == null ? null : String(row.last_reviewed_at),
    next_review_at: row.next_review_at == null ? null : String(row.next_review_at),
    review_muted: Number(row.review_muted ?? 0) ? 1 : 0,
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
      title: redactSecretText(String(row.title ?? '')),
      angle_note: redactNullableSecretText(String(row.angle_note ?? '')) ?? '',
      target_platform: String(row.target_platform ?? 'wechat'),
      status: String(row.status ?? 'inbox'),
      tags_json: redactSecretText(String(row.tags_json ?? '[]')),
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
      title: redactSecretText(String(row.title ?? '')),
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
  const r23 = exportR23Block(db)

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
      evidence: redactEvidence(exportEvidence(db,sanitizeBackupUrl)),
      ...(dossiers ? { dossiers } : {}),
      ...(r20 ? { r20 } : {}),
      ...(r21 ? { r21 } : {}),
      ...(r23 ? { r23 } : {}),
    },
  }
  output.manifest = inventory(output.data)
  const verified=validateBackupPayload(output)
  if(!verified.ok) throw Error('备份自检失败 '+verified.error)
  return output
}

