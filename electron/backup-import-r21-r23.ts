import type { DatabaseSync } from 'node:sqlite'
import type {
  BackupAudioPlaybackStateRow,
  BackupFeedGroupMemberRow,
  BackupFeedGroupRow,
  BackupFeedSyncAccountRow,
  BackupLocalImportedDocRow,
  BackupLocalSyncRunRow,
  BackupLocalSyncTombstoneRow,
  BackupR21Block,
  BackupR23Block,
  BackupSavedSearchRow,
  BackupTopicCurationOverrideRow,
  BackupWeeklyReviewRow,
  GlassNewsBackupV4,
} from './backup-types'
import {
  isPlainObject,
  redactNullableSecretText,
  sanitizeBackupUrl,
} from './backup-sanitize'
import { parseDocCoverage, selectBackupDocs } from './backup-docs'
import { parseCurationPayload, type CurationPayload } from './backend/topic-curation-payload'
import type { ParseResult } from './backup-import-r16-r20'

/**
 * 备份 v4 校验与恢复（R21 生态/同步/播客/周报 与 R23 已保存搜索/人工纠偏/本地文档）。
 * 绝不接受 `reading_history` 块（导出端亦绝不写入）。
 */

export function parseR21Block(raw: unknown): ParseResult<BackupR21Block | undefined> {
  if (raw === undefined) return { ok: true, value: undefined }
  if (!isPlainObject(raw)) return { ok: false, error: '备份中的 r21 字段格式无效' }
  if (
    !Array.isArray(raw.feedGroups) ||
    !Array.isArray(raw.feedGroupMembers) ||
    !Array.isArray(raw.feedSyncAccounts) ||
    !Array.isArray(raw.audioPlaybackState) ||
    !Array.isArray(raw.weeklyReviews) ||
    !Array.isArray(raw.localSyncTombstones)
  ) {
    return { ok: false, error: '备份中的 r21 缺少必要数组字段' }
  }
  const feedGroups: BackupFeedGroupRow[] = []
  for (const row of raw.feedGroups as unknown[]) {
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
  for (const row of raw.feedGroupMembers as unknown[]) {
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
  for (const row of raw.feedSyncAccounts as unknown[]) {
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
  for (const row of raw.audioPlaybackState as unknown[]) {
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
  for (const row of raw.weeklyReviews as unknown[]) {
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
  for (const row of raw.localSyncTombstones as unknown[]) {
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
  if (Array.isArray(raw.localSyncRuns)) {
    for (const row of raw.localSyncRuns as unknown[]) {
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
  return {
    ok: true,
    value: {
      feedGroups,
      feedGroupMembers,
      feedSyncAccounts,
      audioPlaybackState,
      weeklyReviews,
      localSyncTombstones,
      localSyncRuns,
    },
  }
}

/** The undo record as it may travel in a backup. The topic summary is article-like text, so it stays behind. */
export function portableUndo(raw: unknown): { undo?: CurationPayload } {
  const payload = parseCurationPayload(raw)
  if (!payload || Object.keys(payload).length === 0) return {}
  const { topic, ...ids } = payload
  if (!topic) return { undo: ids }
  const labels = { ...topic, headline: redactNullableSecretText(topic.headline) ?? '' }
  delete labels.neutralSummary
  return { undo: { ...ids, topic: labels } }
}

export function parseR23Block(raw: unknown): ParseResult<BackupR23Block | undefined> {
  if (raw === undefined) return { ok: true, value: undefined }
  if (!isPlainObject(raw)) return { ok: false, error: '备份中的 r23 字段格式无效' }
  if (!Array.isArray(raw.savedSearches) || !Array.isArray(raw.topicCurationOverrides)) {
    return { ok: false, error: '备份中的 r23 缺少必要数组字段' }
  }
  if (raw.localImportedDocs !== undefined && !Array.isArray(raw.localImportedDocs)) {
    return { ok: false, error: '备份中的 localImportedDocs 字段必须为数组' }
  }
  const savedSearches: BackupSavedSearchRow[] = []
  for (const row of raw.savedSearches as unknown[]) {
    if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.name !== 'string' || typeof row.query !== 'string') {
      return { ok: false, error: '备份中的 savedSearches 记录字段不完整' }
    }
    savedSearches.push({
      id: row.id,
      name: redactNullableSecretText(row.name) ?? '',
      query: redactNullableSecretText(row.query) ?? '',
      scope: typeof row.scope === 'string' ? row.scope : 'all',
      filters_json: typeof row.filters_json === 'string' ? (redactNullableSecretText(row.filters_json) ?? '{}') : '{}',
      pinned: row.pinned === 1 || row.pinned === true ? 1 : 0,
      created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
      updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
    })
  }
  const topicCurationOverrides: BackupTopicCurationOverrideRow[] = []
  for (const row of raw.topicCurationOverrides as unknown[]) {
    if (
      !isPlainObject(row) ||
      typeof row.id !== 'string' ||
      (row.kind !== 'merge' && row.kind !== 'split') ||
      typeof row.from_topic_id !== 'string' ||
      typeof row.to_topic_id !== 'string'
    ) {
      return { ok: false, error: '备份中的 topicCurationOverrides 记录字段不完整' }
    }
    topicCurationOverrides.push({
      id: row.id,
      kind: row.kind,
      source_id: typeof row.source_id === 'string' ? row.source_id : null,
      from_topic_id: row.from_topic_id,
      to_topic_id: row.to_topic_id,
      reason: typeof row.reason === 'string' ? (redactNullableSecretText(row.reason) ?? '') : '',
      active: row.active === 0 || row.active === false ? 0 : 1,
      created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
      reverted_at: typeof row.reverted_at === 'string' ? row.reverted_at : null,
      ...portableUndo(row.undo),
    })
  }
  const localImportedDocs: BackupLocalImportedDocRow[] = []
  if (Array.isArray(raw.localImportedDocs)) {
    for (const row of raw.localImportedDocs as unknown[]) {
      if (
        !isPlainObject(row) ||
        typeof row.id !== 'string' ||
        typeof row.doc_url !== 'string' ||
        typeof row.blocks_json !== 'string' ||
        typeof row.title !== 'string'
      ) {
        return { ok: false, error: '备份中的 localImportedDocs 记录字段不完整' }
      }
      if (!row.id.trim() || !row.doc_url.trim()) continue
      const docUrl = row.doc_url
      localImportedDocs.push({
        id: row.id,
        doc_url: /^local-doc:\/\/[a-zA-Z0-9-]+$/.test(docUrl) ? docUrl : sanitizeBackupUrl(docUrl),
        file_name: typeof row.file_name === 'string' ? (redactNullableSecretText(row.file_name) ?? '') : '',
        format:
          row.format === 'html' || row.format === 'txt' || row.format === 'md' || row.format === 'pdf' || row.format === 'eml'
            ? row.format
            : 'md',
        title: redactNullableSecretText(row.title) ?? '',
        blocks_json: redactNullableSecretText(row.blocks_json) ?? '[]',
        plain_text: typeof row.plain_text === 'string' ? (redactNullableSecretText(row.plain_text) ?? '') : '',
        byte_size: Number(row.byte_size ?? 0) || 0,
        author: typeof row.author === 'string' ? redactNullableSecretText(row.author) : null,
        published_at: typeof row.published_at === 'string' ? row.published_at : null,
        page_count: typeof row.page_count === 'number' && Number.isFinite(row.page_count) ? Math.max(0, Math.floor(row.page_count)) : null,
        source_meta_json: typeof row.source_meta_json === 'string' ? (redactNullableSecretText(row.source_meta_json) ?? '{}') : '{}',
        created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
      })
    }
  }
  const coverage = parseDocCoverage(raw.localImportedDocsCoverage, localImportedDocs.length)
  return {
    ok: true,
    value: {
      savedSearches, topicCurationOverrides, localImportedDocs,
      ...(coverage ? { localImportedDocsCoverage: coverage } : {}),
      ...(raw.localImportedDocs === undefined ? { localImportedDocsMissing: true as const } : {}),
    },
  }
}

export function restoreR21Block(db: DatabaseSync, backup: GlassNewsBackupV4): void {
  if (
    !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'feed_groups'").get() ||
    !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'weekly_reviews'").get()
  ) {
    return
  }
  db.exec(
    'DELETE FROM local_sync_runs; DELETE FROM local_sync_tombstones; DELETE FROM weekly_reviews; DELETE FROM audio_playback_state; DELETE FROM feed_group_members; DELETE FROM feed_groups; DELETE FROM feed_sync_accounts;',
  )
  if (!backup.data.r21) return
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

/** A backup without this block says nothing about these tables, so the library keeps its own rows. */
export function restoreR23Block(db: DatabaseSync, backup: GlassNewsBackupV4): void {
  const block = backup.data.r23
  if (!block) return
  const hasTable = (name: string) =>
    Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))
  if (hasTable('saved_searches')) {
    db.exec('DELETE FROM saved_searches')
    const insertSearch = db.prepare(
      `INSERT OR REPLACE INTO saved_searches (id, name, query, scope, filters_json, pinned, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    for (const s of block.savedSearches) {
      if (!s.id.trim() || !s.name.trim()) continue
      insertSearch.run(s.id, s.name, s.query, s.scope, s.filters_json, s.pinned, s.created_at, s.updated_at)
    }
  }
  if (hasTable('topic_curation_overrides')) {
    db.exec('DELETE FROM topic_curation_overrides')
    const insertOverride = db.prepare(
      `INSERT OR REPLACE INTO topic_curation_overrides
         (id, kind, source_id, from_topic_id, to_topic_id, reason, active, created_at, reverted_at, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    // Exported newest first. Written back oldest first, because equal timestamps replay in row order.
    for (const o of [...block.topicCurationOverrides].reverse()) {
      if (!o.id.trim() || !o.from_topic_id.trim() || !o.to_topic_id.trim()) continue
      insertOverride.run(
        o.id, o.kind, o.source_id, o.from_topic_id, o.to_topic_id, o.reason, o.active, o.created_at, o.reverted_at,
        o.undo ? JSON.stringify(o.undo) : null,
      )
    }
  }
  if (hasTable('local_imported_docs') && !block.localImportedDocsMissing) {
    db.exec('DELETE FROM local_imported_docs')
    const hasMetaCols = db.prepare('PRAGMA table_info(local_imported_docs)').all().some((column) => column.name === 'source_meta_json')
    const insertDoc = db.prepare(
      hasMetaCols
        ? `INSERT OR REPLACE INTO local_imported_docs
             (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, created_at, updated_at, author, published_at, page_count, source_meta_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        : `INSERT OR REPLACE INTO local_imported_docs
             (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    for (const d of selectBackupDocs(block.localImportedDocs).docs) {
      const format = hasMetaCols || d.format === 'html' || d.format === 'txt' ? d.format : 'md'
      insertDoc.run(
        d.id, d.doc_url, d.file_name, format, d.title, d.blocks_json, d.plain_text, d.byte_size, d.created_at, d.updated_at,
        ...(hasMetaCols ? [d.author ?? null, d.published_at ?? null, d.page_count ?? null, d.source_meta_json ?? '{}'] : []),
      )
    }
  }
}
