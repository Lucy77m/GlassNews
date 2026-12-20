import type { DatabaseSync } from 'node:sqlite'
import { BILINGUAL_ENTITY_GROUPS } from '../../backend/clustering-ontology'
import { runDbDiagnostics } from '../../backend/db-diagnostics'
import { buildEntityProfile } from '../../backend/entity-profile'
import { listReadingHistory } from '../../backend/reading-history'
import { listSavedSearches } from '../../backend/saved-searches'
import { mergeTopics, revertTopicCuration, splitTopicSource } from '../../backend/topic-curation'
import { redactSensitiveText } from '../redaction'
import { ToolFailure, clampInt, dbOrThrow, type HandlerHost } from './shared'

const countTables = new Set([
  'reading_history',
  'saved_searches',
  'topic_curation_overrides',
  'local_imported_docs',
])

/** 统计单表行数，缺表时返回 0（用于 R23 诊断摘要）。 */
function tableCount(db: DatabaseSync, table: string): number {
  if (!countTables.has(table)) throw new Error('Unknown count table')
  try {
    const row = db.prepare(`SELECT COUNT(*) AS n FROM "${table.replace(/"/g, '""')}"`).get() as
      | { n?: number }
      | undefined
    return Number(row?.n ?? 0)
  } catch {
    return 0
  }
}

/** 实体 30 天全景档案（Zero-AI 确定性聚合，只读）。 */
export function getEntityProfileRead(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
  const entity = typeof args.entity === 'string' ? args.entity.trim().slice(0, 120) : ''
  if (!entity) throw new ToolFailure('INVALID_ARGUMENT', 'entity 不能为空')
  const days: 7 | 30 = args.days === 7 ? 7 : 30
  const generatedAt = new Date(host.nowMs()).toISOString()
  return dbOrThrow(host.withDb(
    (db) => buildEntityProfile({ entity, days }, db, generatedAt) as unknown as Record<string, unknown>,
    {
      entity,
      aliases: [entity],
      days,
      generatedAt,
      topicCount: 0,
      sourceCount: 0,
      daily: [],
      topics: [],
      rumors: { unverified: 0, confirmed: 0, debunked: 0, disputed: 0, marketSignal: 0, items: [] },
      differences: { total: 0, numeric: 0, date: 0, status: 0, samples: [] },
      coverage: { averageBlindspotCount: 0, averageTemperatureGap: 0, cnSentimentAvg: 0, enSentimentAvg: 0 },
      githubRepos: [],
      dossierIds: [],
    },
  ))
}

/** 最近阅读历史（仅本机，不进备份，只读）。 */
export function listReadingHistoryRead(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
  const query = {
    query: typeof args.query === 'string' ? args.query.trim() : undefined,
    limit: clampInt(args.limit, 30, 1, 200),
    offset: clampInt(args.offset, 0, 0, 100000),
  }
  const result = dbOrThrow(host.withDb(
    (db) => listReadingHistory(query, db),
    { ok: true, items: [], total: 0 },
  ))
  return { total: result.total, items: result.items }
}

/** 已保存检索（Backup v4 data.r23，只读）。 */
export function listSavedSearchesRead(host: HandlerHost, _args: Record<string, unknown>): Record<string, unknown> {
  const searches = dbOrThrow(host.withDb((db) => listSavedSearches(db), []))
  return { total: searches.length, searches }
}

/** 脱敏诊断摘要（schema、完整性、表行数、FTS 健康与 R23 数据量）。 */
export function getDiagnosticSummaryRead(host: HandlerHost, _args: Record<string, unknown>): Record<string, unknown> {
  return dbOrThrow(host.withDb<Record<string, unknown>>(
    (db) => {
      const report = runDbDiagnostics(db, { dbPath: host.getDbPath() }) as unknown as Record<string, unknown>
      return {
        ...report,
        r23: {
          readingHistory: tableCount(db, 'reading_history'),
          savedSearches: tableCount(db, 'saved_searches'),
          topicCurationOverrides: tableCount(db, 'topic_curation_overrides'),
          activeTopicCurationOverrides: (() => {
            try {
              const row = db.prepare('SELECT COUNT(*) AS n FROM topic_curation_overrides WHERE active = 1').get() as
                | { n?: number }
                | undefined
              return Number(row?.n ?? 0)
            } catch {
              return 0
            }
          })(),
          localImportedDocs: tableCount(db, 'local_imported_docs'),
        },
      }
    },
    { schemaVersion: 0, integrity: 'unknown', r23: { readingHistory: 0, savedSearches: 0, topicCurationOverrides: 0, activeTopicCurationOverrides: 0, localImportedDocs: 0 } },
  ))
}

/** 实体本体候选索引（双语句别名固定表，只读资源 glassnews://entities 使用）。 */
export function readEntityIndex(): Record<string, unknown> {
  return {
    note: '本机 Zero-AI 双语句实体本体候选（中/英/日/韩别名对齐）；用 get_entity_profile 查询任意实体的 30 天全景档案。',
    count: BILINGUAL_ENTITY_GROUPS.length,
    entities: BILINGUAL_ENTITY_GROUPS.slice(0, 400).map((group) => ({
      id: group.id,
      en: group.enAliases.slice(0, 6),
      zh: group.zhAliases.slice(0, 6),
    })),
  }
}

/**
 * 人工合并 / 拆分 / 撤销议题聚类纠偏（受 allowWrites 门控）。
 * 写入 topic_curation_overrides 并在重算与后续同步中保真，不覆盖用户意图。
 */
export function curateTopicCluster(host: HandlerHost, args: Record<string, unknown>): Record<string, unknown> {
  const action = typeof args.action === 'string' ? args.action.trim() : ''
  if (!['merge', 'split', 'revert'].includes(action)) {
    throw new ToolFailure('INVALID_ARGUMENT', 'action 必须是 merge / split / revert')
  }
  const nowIso = new Date(host.nowMs()).toISOString()
  const fallback: Record<string, unknown> = { ok: false, error: 'db_unavailable' }
  return dbOrThrow(host.withDb(
    (db): Record<string, unknown> => {
      if (action === 'merge') {
        return mergeTopics(
          db,
          {
            sourceTopicId: String(args.sourceTopicId ?? ''),
            targetTopicId: String(args.targetTopicId ?? ''),
            reason: typeof args.reason === 'string' ? args.reason : undefined,
          },
          nowIso,
        ) as unknown as Record<string, unknown>
      }
      if (action === 'split') {
        return splitTopicSource(
          db,
          {
            topicId: String(args.topicId ?? ''),
            sourceId: String(args.sourceId ?? ''),
            newHeadline: typeof args.newHeadline === 'string' ? args.newHeadline : undefined,
          },
          nowIso,
        ) as unknown as Record<string, unknown>
      }
      return revertTopicCuration(db, String(args.overrideId ?? ''), nowIso) as unknown as Record<string, unknown>
    },
    fallback,
    { write: true },
  ))
}

/** 构造「实体 30 天全景简报」提示词（prompts/get entity_30d_brief）。 */
export function buildEntityBriefPrompt(
  host: HandlerHost,
  def: { description: string },
  args: Record<string, unknown>,
): Record<string, unknown> {
  const entity = typeof args.entity === 'string' ? args.entity.trim().slice(0, 120) : ''
  if (!entity) throw new ToolFailure('INVALID_ARGUMENT', 'entity 不能为空')
  const days: 7 | 30 = args.days === 7 ? 7 : 30
  const profile = getEntityProfileRead(host, { entity, days }) as {
    topicCount: number
    sourceCount: number
    topics: Array<{ headline: string; heatIndex: number; sourceCount: number; updatedAt: string }>
    rumors: { unverified: number; confirmed: number; debunked: number; disputed: number }
    differences: { total: number; numeric: number; date: number; status: number }
    coverage: { averageBlindspotCount: number; averageTemperatureGap: number }
  }
  const topTopics = (profile.topics ?? [])
    .slice(0, 12)
    .map((topic, index) => `${index + 1}. ${topic.headline}（热度 ${topic.heatIndex} · 来源 ${topic.sourceCount} · 更新 ${topic.updatedAt}）`)
    .join('\n')
  const text = `请基于以下 GlassNews 实体 30 天全景档案生成实体情报简报：\n- 全部事实必须可回溯到下列关联议题与来源，不得编造数据、日期或原话。\n- 严守时间诚实：未知发布时间仅可标注观察/收录时间。\n- 含未证实/已辟谣传闻时必须保留中性风险提示。\n\n实体：${entity}｜窗口：${days} 天｜关联议题：${profile.topicCount}｜来源：${profile.sourceCount}\n\n## 关联议题时间轴\n${topTopics || '（该窗口内暂无关联议题）'}\n\n## 传闻核验\n待证 ${profile.rumors.unverified} · 已实锤 ${profile.rumors.confirmed} · 已辟谣 ${profile.rumors.debunked} · 争议 ${profile.rumors.disputed}\n\n## 报道差异\n合计 ${profile.differences.total} 处（数值 ${profile.differences.numeric} · 日期 ${profile.differences.date} · 状态 ${profile.differences.status}）\n\n## 覆盖与温差\n平均盲点维度 ${profile.coverage.averageBlindspotCount} · 中外温差 ${profile.coverage.averageTemperatureGap}`
  return {
    description: def.description,
    messages: [{ role: 'user', content: { type: 'text', text: redactSensitiveText(text) } }],
  }
}
