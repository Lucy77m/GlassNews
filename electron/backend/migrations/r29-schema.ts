import type { DatabaseSync } from 'node:sqlite'
import type { AiEntityTag } from '../../../src/contracts/glassnews'
import {
  classifyAiCircle,
  normalizeAiCircleTier,
  resolveTopicAiCircle,
} from '../../../src/lib/ai-circle'
import { ensureColumn } from './ensure-column'

function parseTags(raw: unknown): AiEntityTag[] {
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed.filter((item) => typeof item === 'string') as AiEntityTag[]) : []
  } catch {
    return []
  }
}

/**
 * R29 / SQLite v24：
 * 1. `sources` / `topics` 新增 `ai_circle_tier`（none/core/broad）并按新分类器回填存量记录；
 * 2. 根治 R27 B-06：`search_index_docs` 新增 `fts_rowid` 映射与部分唯一索引，删除改为 O(log N) 主键定位；
 * 3. 幂等迁移，兼容 v13–v23；Backup 保持 v4。
 */
export function migrateR29SignalPrecision(db: DatabaseSync): void {
  ensureColumn(db, 'sources', 'ai_circle_tier', "TEXT NOT NULL DEFAULT 'none'")
  ensureColumn(db, 'topics', 'ai_circle_tier', "TEXT NOT NULL DEFAULT 'none'")
  ensureColumn(db, 'search_index_docs', 'fts_rowid', 'INTEGER')

  // B-06：一次性 O(N) 回填既有 FTS 行号映射（仅补 NULL，重复执行幂等）。
  const updateFtsRow = db.prepare(
    'UPDATE search_index_docs SET fts_rowid = ? WHERE doc_id = ? AND fts_rowid IS NULL',
  )
  for (const row of db.prepare('SELECT rowid, doc_id FROM search_index_fts').iterate()) {
    const record = row as { rowid?: unknown; doc_id?: unknown }
    if (record.rowid == null || record.doc_id == null) continue
    updateFtsRow.run(Number(record.rowid), String(record.doc_id))
  }
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_search_index_docs_fts_rowid
      ON search_index_docs(fts_rowid) WHERE fts_rowid IS NOT NULL;
  `)

  // 存量 sources 按新分类器回填三层分级。
  const updateSource = db.prepare(
    'UPDATE sources SET ai_circle_tier = ?, is_ai_related = ?, ai_tags_json = ? WHERE id = ?',
  )
  const sourceRows = db
    .prepare('SELECT id, title, excerpt, category, platform, source_label FROM sources')
    .all() as Array<Record<string, unknown>>
  for (const row of sourceRows) {
    const classified = classifyAiCircle({
      title: String(row.title ?? ''),
      excerpt: String(row.excerpt ?? ''),
      category: row.category == null ? undefined : String(row.category),
      platform: row.platform == null ? undefined : String(row.platform),
      sourceLabel: row.source_label == null ? undefined : String(row.source_label),
    })
    updateSource.run(
      classified.tier,
      classified.isAiRelated ? 1 : 0,
      JSON.stringify(classified.aiTags),
      String(row.id),
    )
  }

  // 存量 topics 由主标题与核心来源多数决定，不再单源传染。
  const links = db
    .prepare(
      `SELECT ts.topic_id, s.title, s.excerpt, s.category, s.platform, s.source_label,
              s.ai_tags_json, s.ai_circle_tier
       FROM topic_sources ts JOIN sources s ON s.id = ts.source_id`,
    )
    .all() as Array<Record<string, unknown>>
  const sourcesByTopic = new Map<string, Array<Record<string, unknown>>>()
  for (const link of links) {
    const topicId = String(link.topic_id ?? '')
    if (!topicId) continue
    const group = sourcesByTopic.get(topicId) ?? []
    group.push(link)
    sourcesByTopic.set(topicId, group)
  }
  const updateTopic = db.prepare(
    'UPDATE topics SET ai_circle_tier = ?, is_ai_related = ?, ai_tags_json = ? WHERE id = ?',
  )
  const topicRows = db
    .prepare('SELECT id, headline, neutral_summary, category FROM topics')
    .all() as Array<Record<string, unknown>>
  for (const row of topicRows) {
    const topicId = String(row.id ?? '')
    const resolved = resolveTopicAiCircle({
      headline: String(row.headline ?? ''),
      summary: String(row.neutral_summary ?? ''),
      category: row.category == null ? undefined : String(row.category),
      sources: (sourcesByTopic.get(topicId) ?? []).map((source) => ({
        title: String(source.title ?? ''),
        excerpt: String(source.excerpt ?? ''),
        category: source.category == null ? undefined : String(source.category),
        platform: source.platform == null ? undefined : String(source.platform),
        sourceLabel: source.source_label == null ? undefined : String(source.source_label),
        aiTags: parseTags(source.ai_tags_json),
        aiCircleTier: normalizeAiCircleTier(source.ai_circle_tier),
      })),
    })
    const tier = resolved.tier === 'none' && row.category === 'ai' ? 'core' : resolved.tier
    updateTopic.run(tier, tier !== 'none' ? 1 : 0, JSON.stringify(resolved.aiTags), topicId)
  }

  db.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '24')").run()
}
