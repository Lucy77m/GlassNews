import { trimDiagnostics } from './migrations/r24-schema'
import type { DatabaseSync } from 'node:sqlite'
import { type DbRow } from './database'

/**
 * R21 容量护栏：向量缓存 LRU ≤ 20,000、同步运行记录 ≤ 100、删除墓碑保留 90 天、评论缓存 TTL 与 LRU ≤ 1,500。
 * 表不存在（旧测试库）时静默跳过。
 */
export function enforceR21Caps(
  db: DatabaseSync,
  nowMs: number,
): {
  deletedTextEmbeddings?: number
  deletedLocalSyncRuns?: number
  deletedLocalSyncTombstones?: number
  deletedExternalCommentCache?: number
  deletedReadingHistory?: number
} {
  let deletedTextEmbeddings = 0
  let deletedLocalSyncRuns = 0
  let deletedLocalSyncTombstones = 0
  let deletedExternalCommentCache = 0
  let deletedReadingHistory = 0
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='stability_events'").get()) trimDiagnostics(db)
  try {
    const total = Number(
      (db.prepare('SELECT COUNT(*) AS cnt FROM text_embeddings_cache').get() as DbRow | undefined)?.cnt ?? 0,
    )
    if (total > 20_000) {
      deletedTextEmbeddings = Number(
        db
          .prepare(
            `DELETE FROM text_embeddings_cache WHERE text_hash NOT IN (
               SELECT text_hash FROM text_embeddings_cache ORDER BY last_used_at DESC, text_hash DESC LIMIT 20000
             )`,
          )
          .run().changes,
      )
    }
  } catch {
    // 旧测试库可能尚未创建该表
  }
  try {
    const total = Number(
      (db.prepare('SELECT COUNT(*) AS cnt FROM local_sync_runs').get() as DbRow | undefined)?.cnt ?? 0,
    )
    if (total > 100) {
      deletedLocalSyncRuns = Number(
        db
          .prepare(
            `DELETE FROM local_sync_runs WHERE id NOT IN (
               SELECT id FROM local_sync_runs ORDER BY started_at DESC, id DESC LIMIT 100
             )`,
          )
          .run().changes,
      )
    }
  } catch {
    // ignore
  }
  try {
    const cutoffIso = new Date(nowMs - 90 * 86_400_000).toISOString()
    deletedLocalSyncTombstones = Number(
      db.prepare('DELETE FROM local_sync_tombstones WHERE deleted_at < ?').run(cutoffIso).changes,
    )
  } catch {
    // ignore
  }
  try {
    const nowIso = new Date(nowMs).toISOString()
    deletedExternalCommentCache = Number(
      db.prepare('DELETE FROM external_comment_cache WHERE expires_at <= ?').run(nowIso).changes,
    )
    const total = Number(
      (db.prepare('SELECT COUNT(*) AS cnt FROM external_comment_cache').get() as DbRow | undefined)?.cnt ?? 0,
    )
    if (total > 1500) {
      deletedExternalCommentCache += Number(
        db
          .prepare(
            `DELETE FROM external_comment_cache WHERE cache_key NOT IN (
               SELECT cache_key FROM external_comment_cache ORDER BY fetched_at DESC, cache_key DESC LIMIT 1500
             )`,
          )
          .run().changes,
      )
    }
  } catch {
    // 旧测试库可能尚未创建该表
  }
  // R23：最近阅读历史滚动上限 2,000 条（保留最近阅读的记录）
  try {
    const total = Number(
      (db.prepare('SELECT COUNT(*) AS cnt FROM reading_history').get() as DbRow | undefined)?.cnt ?? 0,
    )
    if (total > 2000) {
      deletedReadingHistory = Number(
        db
          .prepare(
            `DELETE FROM reading_history WHERE normalized_url NOT IN (
               SELECT normalized_url FROM reading_history ORDER BY last_read_at DESC, normalized_url DESC LIMIT 2000
             )`,
          )
          .run().changes,
      )
    }
  } catch {
    // 旧测试库可能尚未创建该表
  }
  return {
    deletedTextEmbeddings,
    deletedLocalSyncRuns,
    deletedLocalSyncTombstones,
    deletedExternalCommentCache,
    deletedReadingHistory,
  }
}
