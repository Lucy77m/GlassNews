import type { DatabaseSync } from 'node:sqlite'
import type {
  LocalSyncEncryptedEnvelope,
  LocalSyncEntityKind,
  LocalSyncEntityRecord,
  LocalSyncEnvelope,
  LocalSyncMergeStats,
  LocalSyncTombstone,
} from '../../src/contracts/r21'
import type { SavedArticleItem, TopicTracking } from '../../src/contracts/workspace'
import {
  bookmarkToSyncEntity,
  mergeLocalSyncEnvelope,
  mergeManyLocalSyncEnvelopes,
  mergeWorkspaceFromSyncEnvelope,
  normalizeSyncEntity,
  normalizeSyncTombstone,
  sanitizeSyncPayload,
  SYNCABLE_ENTITY_KINDS,
  SYNCABLE_KIND_SET,
  trackingToSyncEntity,
  type SyncableWorkspaceSlice,
} from '../../src/core/local-sync-merge-pure'
import { decryptSyncPayload, isEncryptedSyncEnvelope } from './sync-crypto'

export {
  mergeLocalSyncEnvelope,
  mergeManyLocalSyncEnvelopes,
  SYNCABLE_ENTITY_KINDS,
  type SyncableWorkspaceSlice,
}

export function decodeRemoteSyncFile(
  raw: string,
  passphrase?: string | null,
): { ok: true; envelope: LocalSyncEnvelope } | { ok: false; error: string; needsPassphrase?: boolean } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, error: '同步文件不是有效的 JSON' }
  }
  if (isEncryptedSyncEnvelope(parsed)) {
    if (!passphrase) return { ok: false, error: '同步文件已加密，需要配置同步口令', needsPassphrase: true }
    try {
      return { ok: true, envelope: decryptSyncPayload(parsed as LocalSyncEncryptedEnvelope, passphrase) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '同步包解密失败' }
    }
  }
  const rec = parsed as Partial<LocalSyncEnvelope> | null
  if (!rec || rec.schema !== 1 || !Array.isArray(rec.entities) || !Array.isArray(rec.tombstones)) {
    return { ok: false, error: '同步文件结构无效' }
  }
  return { ok: true, envelope: rec as LocalSyncEnvelope }
}

/* ------------------------------------------------------------------ */
/* Local DB (+ optional Workspace bookmark/tracking) <-> envelope      */
/* ------------------------------------------------------------------ */

function safeAll<T = Record<string, unknown>>(db: DatabaseSync, sql: string, ...params: Array<string | number | null>): T[] {
  try {
    return db.prepare(sql).all(...params) as T[]
  } catch {
    return []
  }
}

function hasTable(db: DatabaseSync, name: string): boolean {
  try {
    return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))
  } catch {
    return false
  }
}

export interface BuildLocalSyncEnvelopeOptions {
  deviceId: string
  now?: string
  settingsSubset?: Record<string, unknown>
  /** 可选桌面工作区切片：传入时一并导出 `bookmark`（savedArticles）与 `tracking`（trackings）实体。 */
  workspace?: SyncableWorkspaceSlice
}

export function buildLocalSyncEnvelope(
  db: DatabaseSync,
  options: BuildLocalSyncEnvelopeOptions,
): LocalSyncEnvelope {
  const nowIso = options.now ?? new Date().toISOString()
  const deviceId = options.deviceId || 'local-device'
  const entities: LocalSyncEntityRecord[] = []
  const push = (kind: LocalSyncEntityKind, id: string, updatedAt: string, payload: Record<string, unknown>) => {
    if (!id) return
    entities.push({ kind, id, updatedAt: updatedAt || nowIso, deviceId, payload: sanitizeSyncPayload(payload) })
  }

  if (options.workspace?.savedArticles) {
    for (const item of options.workspace.savedArticles) {
      const entity = bookmarkToSyncEntity(item, deviceId, nowIso)
      if (entity) entities.push(entity)
    }
  }
  if (options.workspace?.trackings) {
    for (const tracking of Object.values(options.workspace.trackings)) {
      const entity = trackingToSyncEntity(tracking, deviceId, nowIso)
      if (entity) entities.push(entity)
    }
  }

  if (hasTable(db, 'article_highlights')) {
    for (const row of safeAll(db, 'SELECT * FROM article_highlights')) {
      push('highlight', String(row.id ?? ''), String(row.updated_at ?? row.created_at ?? nowIso), {
        articleUrl: String(row.article_url ?? ''),
        normalizedUrl: String(row.normalized_url ?? ''),
        articleTitle: String(row.article_title ?? ''),
        platform: String(row.platform ?? ''),
        sourceLabel: row.source_label == null ? null : String(row.source_label),
        blockIndex: Number(row.block_index ?? 0),
        startOffset: Number(row.start_offset ?? 0),
        endOffset: Number(row.end_offset ?? 0),
        quoteText: String(row.quote_text ?? ''),
        prefixText: String(row.prefix_text ?? ''),
        suffixText: String(row.suffix_text ?? ''),
        color: String(row.color ?? 'amber'),
        note: String(row.note ?? ''),
        category: String(row.category ?? 'quote'),
        createdAt: String(row.created_at ?? nowIso),
      })
    }
  }
  if (hasTable(db, 'read_items')) {
    for (const row of safeAll(db, 'SELECT item_key, kind, read_at FROM read_items')) {
      const key = String(row.item_key ?? '')
      push('read_state', key, String(row.read_at ?? nowIso), { kind: String(row.kind ?? 'url') })
    }
  }
  if (hasTable(db, 'topic_dossiers')) {
    for (const row of safeAll(db, 'SELECT * FROM topic_dossiers')) {
      push('dossier', String(row.id ?? ''), String(row.updated_at ?? row.created_at ?? nowIso), {
        title: String(row.title ?? ''),
        angle: String(row.angle ?? ''),
        status: String(row.status ?? 'inbox'),
        targetPlatform: String(row.target_platform ?? 'wechat'),
        createdAt: String(row.created_at ?? nowIso),
      })
    }
  }
  if (hasTable(db, 'dossier_items')) {
    for (const row of safeAll(db, 'SELECT * FROM dossier_items')) {
      push('dossier_item', String(row.id ?? ''), String(row.added_at ?? nowIso), {
        dossierId: String(row.dossier_id ?? ''),
        itemKind: String(row.item_kind ?? ''),
        entityId: String(row.entity_id ?? ''),
        url: row.url == null ? null : String(row.url),
        title: String(row.title ?? ''),
        excerpt: String(row.excerpt ?? ''),
        userNote: String(row.user_note ?? ''),
        sortOrder: Number(row.sort_order ?? 0),
        addedAt: String(row.added_at ?? nowIso),
      })
    }
  }
  if (hasTable(db, 'dossier_drafts')) {
    for (const row of safeAll(db, 'SELECT * FROM dossier_drafts')) {
      push('dossier_draft', String(row.id ?? ''), String(row.completed_at ?? row.started_at ?? nowIso), {
        dossierId: String(row.dossier_id ?? ''),
        mode: String(row.mode ?? 'ai_outline'),
        targetPlatform: String(row.target_platform ?? 'wechat'),
        status: String(row.status ?? 'completed'),
        payloadJson: row.payload_json == null ? null : String(row.payload_json),
        startedAt: String(row.started_at ?? nowIso),
      })
    }
  }
  if (hasTable(db, 'web_watch_sources')) {
    for (const row of safeAll(db, 'SELECT * FROM web_watch_sources')) {
      push('web_watch', String(row.id ?? ''), String(row.updated_at ?? row.created_at ?? nowIso), {
        name: String(row.name ?? ''),
        pageUrl: String(row.page_url ?? ''),
        itemSelector: String(row.item_selector ?? ''),
        titleSelector: String(row.title_selector ?? ''),
        linkSelector: String(row.link_selector ?? ''),
        summarySelector: String(row.summary_selector ?? ''),
        dateSelector: String(row.date_selector ?? ''),
        category: String(row.category ?? 'hot'),
        region: String(row.region ?? 'cn'),
        enabled: Number(row.enabled ?? 1) ? 1 : 0,
        createdAt: String(row.created_at ?? nowIso),
      })
    }
  }
  if (hasTable(db, 'search_watch_feeds')) {
    for (const row of safeAll(db, 'SELECT * FROM search_watch_feeds')) {
      push('search_watch', String(row.id ?? ''), String(row.updated_at ?? row.created_at ?? nowIso), {
        name: String(row.name ?? ''),
        query: String(row.query ?? ''),
        excludeTermsJson: String(row.exclude_terms_json ?? '[]'),
        provider: String(row.provider ?? 'bing-news-rss'),
        customTemplateUrl: String(row.custom_template_url ?? ''),
        language: String(row.language ?? 'zh-CN'),
        freshnessDays: Number(row.freshness_days ?? 7),
        category: String(row.category ?? 'hot'),
        region: String(row.region ?? 'cn'),
        enabled: Number(row.enabled ?? 1) ? 1 : 0,
        dailyQuotaLimit: Number(row.daily_quota_limit ?? 20),
        createdAt: String(row.created_at ?? nowIso),
      })
    }
  }
  if (hasTable(db, 'feed_groups')) {
    for (const row of safeAll(db, 'SELECT * FROM feed_groups')) {
      push('feed_group', String(row.id ?? ''), String(row.updated_at ?? row.created_at ?? nowIso), {
        name: String(row.name ?? ''),
        parentId: row.parent_id == null ? null : String(row.parent_id),
        sortOrder: Number(row.sort_order ?? 0),
        source: String(row.source ?? 'manual'),
        createdAt: String(row.created_at ?? nowIso),
      })
    }
  }
  if (hasTable(db, 'feed_group_members')) {
    for (const row of safeAll(db, 'SELECT * FROM feed_group_members')) {
      push('feed_group_member', `${String(row.group_id ?? '')}|${String(row.feed_url ?? '')}`, String(row.created_at ?? nowIso), {
        groupId: String(row.group_id ?? ''),
        feedUrl: String(row.feed_url ?? ''),
        feedTitle: String(row.feed_title ?? ''),
        createdAt: String(row.created_at ?? nowIso),
      })
    }
  }
  if (hasTable(db, 'audio_playback_state')) {
    for (const row of safeAll(db, 'SELECT * FROM audio_playback_state')) {
      push('audio_state', String(row.audio_url ?? ''), String(row.updated_at ?? nowIso), {
        kind: String(row.kind ?? 'article'),
        positionSec: Number(row.position_sec ?? 0),
        durationSec: Number(row.duration_sec ?? 0),
        rate: Number(row.rate ?? 1),
      })
    }
  }
  if (options.settingsSubset && Object.keys(options.settingsSubset).length > 0) {
    push('settings_subset', 'default', nowIso, options.settingsSubset)
  }

  const tombstones: LocalSyncTombstone[] = []
  if (hasTable(db, 'local_sync_tombstones')) {
    for (const row of safeAll(db, 'SELECT entity_kind, entity_id, deleted_at, device_id FROM local_sync_tombstones')) {
      const t = normalizeSyncTombstone({
        kind: String(row.entity_kind ?? '') as LocalSyncEntityKind,
        id: String(row.entity_id ?? ''),
        deletedAt: String(row.deleted_at ?? nowIso),
        deviceId: String(row.device_id ?? deviceId),
      })
      if (t) tombstones.push(t)
    }
  }

  return { schema: 1, deviceId, exportedAt: nowIso, entities, tombstones }
}

export function recordLocalSyncTombstone(
  db: DatabaseSync,
  kind: LocalSyncEntityKind,
  id: string,
  deviceId: string,
  nowIso: string = new Date().toISOString(),
): void {
  if (!SYNCABLE_KIND_SET.has(kind) || !id) return
  db.prepare(
    `INSERT INTO local_sync_tombstones (entity_kind, entity_id, deleted_at, device_id)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(entity_kind, entity_id) DO UPDATE SET deleted_at = excluded.deleted_at, device_id = excluded.device_id`,
  ).run(kind, id, nowIso, deviceId || 'local-device')
}

export interface ApplyLocalSyncEnvelopeOptions {
  now?: string
  workspace?: SyncableWorkspaceSlice
  onWorkspaceMerged?: (next: {
    savedArticles: SavedArticleItem[]
    trackings: Record<string, TopicTracking>
    changed: boolean
  }) => void
}

/**
 * 将合并后的本地知识资产写回 SQLite（以及可选工作区 bookmark/tracking）：
 * 按实体类型 upsert，墓碑对应本地行删除。
 * 仅触碰个人知识资产表；绝不触碰密钥、离线正文图片、原始热榜大表或向量缓存。
 */
export function applyLocalSyncEnvelope(
  db: DatabaseSync,
  envelope: LocalSyncEnvelope,
  options: ApplyLocalSyncEnvelopeOptions = {},
): void {
  const nowIso = options.now ?? new Date().toISOString()
  for (const raw of envelope.tombstones ?? []) {
    const t = normalizeSyncTombstone(raw)
    if (!t) continue
    try {
      db.prepare(
        `INSERT INTO local_sync_tombstones (entity_kind, entity_id, deleted_at, device_id)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(entity_kind, entity_id) DO UPDATE SET
           deleted_at = CASE WHEN excluded.deleted_at > local_sync_tombstones.deleted_at THEN excluded.deleted_at ELSE local_sync_tombstones.deleted_at END,
           device_id = excluded.device_id`,
      ).run(t.kind, t.id, t.deletedAt, t.deviceId)
    } catch {
      // ignore
    }
    try {
      if (t.kind === 'highlight' && hasTable(db, 'article_highlights')) {
        db.prepare('DELETE FROM article_highlights WHERE id = ?').run(t.id)
      } else if (t.kind === 'read_state' && hasTable(db, 'read_items')) {
        db.prepare('DELETE FROM read_items WHERE item_key = ?').run(t.id)
      } else if (t.kind === 'dossier' && hasTable(db, 'topic_dossiers')) {
        db.prepare('DELETE FROM topic_dossiers WHERE id = ?').run(t.id)
      } else if (t.kind === 'dossier_item' && hasTable(db, 'dossier_items')) {
        db.prepare('DELETE FROM dossier_items WHERE id = ?').run(t.id)
      } else if (t.kind === 'dossier_draft' && hasTable(db, 'dossier_drafts')) {
        db.prepare('DELETE FROM dossier_drafts WHERE id = ?').run(t.id)
      } else if (t.kind === 'web_watch' && hasTable(db, 'web_watch_sources')) {
        db.prepare('DELETE FROM web_watch_sources WHERE id = ?').run(t.id)
      } else if (t.kind === 'search_watch' && hasTable(db, 'search_watch_feeds')) {
        db.prepare('DELETE FROM search_watch_feeds WHERE id = ?').run(t.id)
      } else if (t.kind === 'feed_group' && hasTable(db, 'feed_groups')) {
        db.prepare('DELETE FROM feed_groups WHERE id = ?').run(t.id)
      } else if (t.kind === 'feed_group_member' && hasTable(db, 'feed_group_members')) {
        const [groupId, ...rest] = t.id.split('|')
        const feedUrl = rest.join('|')
        db.prepare('DELETE FROM feed_group_members WHERE group_id = ? AND feed_url = ?').run(groupId ?? '', feedUrl)
      } else if (t.kind === 'audio_state' && hasTable(db, 'audio_playback_state')) {
        db.prepare('DELETE FROM audio_playback_state WHERE audio_url = ?').run(t.id)
      }
    } catch {
      // 单实体删除失败不影响其他实体
    }
  }

  for (const raw of envelope.entities ?? []) {
    const e = normalizeSyncEntity(raw)
    if (!e) continue
    const p = e.payload
    try {
      if (e.kind === 'highlight' && hasTable(db, 'article_highlights')) {
        db.prepare(
          `INSERT INTO article_highlights (
             id, article_url, normalized_url, article_title, platform, source_label, block_index,
             start_offset, end_offset, quote_text, prefix_text, suffix_text, color, note, category, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             article_url = excluded.article_url, normalized_url = excluded.normalized_url,
             article_title = excluded.article_title, platform = excluded.platform, source_label = excluded.source_label,
             block_index = excluded.block_index, start_offset = excluded.start_offset, end_offset = excluded.end_offset,
             quote_text = excluded.quote_text, prefix_text = excluded.prefix_text, suffix_text = excluded.suffix_text,
             color = excluded.color, note = excluded.note, category = excluded.category, updated_at = excluded.updated_at`,
        ).run(
          e.id, String(p.articleUrl ?? ''), String(p.normalizedUrl ?? ''), String(p.articleTitle ?? ''),
          String(p.platform ?? ''), p.sourceLabel == null ? null : String(p.sourceLabel), Number(p.blockIndex ?? 0),
          Number(p.startOffset ?? 0), Number(p.endOffset ?? 0), String(p.quoteText ?? ''),
          String(p.prefixText ?? ''), String(p.suffixText ?? ''), String(p.color ?? 'amber'),
          String(p.note ?? ''), String(p.category ?? 'quote'), String(p.createdAt ?? e.updatedAt), e.updatedAt,
        )
      } else if (e.kind === 'read_state' && hasTable(db, 'read_items')) {
        db.prepare(
          `INSERT INTO read_items (item_key, kind, read_at) VALUES (?, ?, ?)
           ON CONFLICT(item_key) DO UPDATE SET read_at = excluded.read_at, kind = excluded.kind`,
        ).run(e.id, String(p.kind ?? 'url'), e.updatedAt)
      } else if (e.kind === 'dossier' && hasTable(db, 'topic_dossiers')) {
        db.prepare(
          `INSERT INTO topic_dossiers (id, title, angle, status, target_platform, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET title = excluded.title, angle = excluded.angle, status = excluded.status,
             target_platform = excluded.target_platform, updated_at = excluded.updated_at`,
        ).run(e.id, String(p.title ?? ''), String(p.angle ?? ''), String(p.status ?? 'inbox'), String(p.targetPlatform ?? 'wechat'), String(p.createdAt ?? e.updatedAt), e.updatedAt)
      } else if (e.kind === 'dossier_item' && hasTable(db, 'dossier_items')) {
        db.prepare(
          `INSERT OR REPLACE INTO dossier_items (
             id, dossier_id, item_kind, entity_id, url, title, excerpt, user_note, sort_order, added_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(e.id, String(p.dossierId ?? ''), String(p.itemKind ?? ''), String(p.entityId ?? ''), p.url == null ? null : String(p.url), String(p.title ?? ''), String(p.excerpt ?? ''), String(p.userNote ?? ''), Number(p.sortOrder ?? 0), String(p.addedAt ?? e.updatedAt))
      } else if (e.kind === 'dossier_draft' && hasTable(db, 'dossier_drafts')) {
        db.prepare(
          `INSERT OR REPLACE INTO dossier_drafts (
             id, dossier_id, mode, target_platform, provider_id, provider_kind, model, status,
             token_budget, tokens_used, usage_estimated, payload_json, error_code, error_message, started_at, completed_at, duration_ms
           ) VALUES (?, ?, ?, ?, '', '', '', ?, 0, 0, 0, ?, NULL, NULL, ?, ?, NULL)`,
        ).run(e.id, String(p.dossierId ?? ''), String(p.mode ?? 'ai_outline'), String(p.targetPlatform ?? 'wechat'), String(p.status ?? 'completed'), p.payloadJson == null ? null : String(p.payloadJson), String(p.startedAt ?? e.updatedAt), e.updatedAt)
      } else if (e.kind === 'web_watch' && hasTable(db, 'web_watch_sources')) {
        db.prepare(
          `INSERT INTO web_watch_sources (
             id, name, page_url, item_selector, title_selector, link_selector, summary_selector, date_selector,
             category, region, enabled, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, page_url = excluded.page_url,
             item_selector = excluded.item_selector, title_selector = excluded.title_selector,
             link_selector = excluded.link_selector, summary_selector = excluded.summary_selector,
             date_selector = excluded.date_selector, category = excluded.category, region = excluded.region,
             enabled = excluded.enabled, updated_at = excluded.updated_at`,
        ).run(e.id, String(p.name ?? ''), String(p.pageUrl ?? ''), String(p.itemSelector ?? ''), String(p.titleSelector ?? ''), String(p.linkSelector ?? ''), String(p.summarySelector ?? ''), String(p.dateSelector ?? ''), String(p.category ?? 'hot'), String(p.region ?? 'cn'), Number(p.enabled ?? 1) ? 1 : 0, String(p.createdAt ?? e.updatedAt), e.updatedAt)
      } else if (e.kind === 'search_watch' && hasTable(db, 'search_watch_feeds')) {
        db.prepare(
          `INSERT INTO search_watch_feeds (
             id, name, query, exclude_terms_json, provider, custom_template_url, language, freshness_days,
             category, region, enabled, daily_quota_limit, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, query = excluded.query,
             exclude_terms_json = excluded.exclude_terms_json, provider = excluded.provider,
             custom_template_url = excluded.custom_template_url, language = excluded.language,
             freshness_days = excluded.freshness_days, category = excluded.category, region = excluded.region,
             enabled = excluded.enabled, daily_quota_limit = excluded.daily_quota_limit, updated_at = excluded.updated_at`,
        ).run(e.id, String(p.name ?? ''), String(p.query ?? ''), String(p.excludeTermsJson ?? '[]'), String(p.provider ?? 'bing-news-rss'), String(p.customTemplateUrl ?? ''), String(p.language ?? 'zh-CN'), Number(p.freshnessDays ?? 7), String(p.category ?? 'hot'), String(p.region ?? 'cn'), Number(p.enabled ?? 1) ? 1 : 0, Number(p.dailyQuotaLimit ?? 20), String(p.createdAt ?? e.updatedAt), e.updatedAt)
      } else if (e.kind === 'feed_group' && hasTable(db, 'feed_groups')) {
        db.prepare(
          `INSERT INTO feed_groups (id, name, parent_id, sort_order, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, parent_id = excluded.parent_id,
             sort_order = excluded.sort_order, source = excluded.source, updated_at = excluded.updated_at`,
        ).run(e.id, String(p.name ?? ''), p.parentId == null ? null : String(p.parentId), Number(p.sortOrder ?? 0), String(p.source ?? 'manual'), String(p.createdAt ?? e.updatedAt), e.updatedAt)
      } else if (e.kind === 'feed_group_member' && hasTable(db, 'feed_group_members')) {
        db.prepare(
          `INSERT OR REPLACE INTO feed_group_members (group_id, feed_url, feed_title, created_at)
           VALUES (?, ?, ?, ?)`,
        ).run(String(p.groupId ?? ''), String(p.feedUrl ?? ''), String(p.feedTitle ?? ''), String(p.createdAt ?? e.updatedAt))
      } else if (e.kind === 'audio_state' && hasTable(db, 'audio_playback_state')) {
        db.prepare(
          `INSERT INTO audio_playback_state (audio_url, kind, position_sec, duration_sec, rate, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(audio_url) DO UPDATE SET kind = excluded.kind, position_sec = excluded.position_sec,
             duration_sec = excluded.duration_sec, rate = excluded.rate, updated_at = excluded.updated_at`,
        ).run(e.id, String(p.kind ?? 'article'), Number(p.positionSec ?? 0), Number(p.durationSec ?? 0), Number(p.rate ?? 1), e.updatedAt)
      }
    } catch {
      // 单实体写入失败不影响其他实体
    }
  }

  if (options.onWorkspaceMerged) {
    const mergedWorkspace = mergeWorkspaceFromSyncEnvelope(options.workspace, envelope, nowIso)
    options.onWorkspaceMerged(mergedWorkspace)
  }
}

export type { LocalSyncMergeStats }
