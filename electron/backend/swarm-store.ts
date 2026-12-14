import type {
  BackendSwarmInput,
  BackendSwarmRun,
  SwarmInterviewRecord,
  SwarmRunDoc,
  SwarmRunStatus,
} from '../../src/contracts/swarm'
import type { DbRow } from './database'
import { db } from './source-utils'

function runFromRow(row: DbRow, includeDoc = true): BackendSwarmRun {
  let doc: SwarmRunDoc | undefined
  if (row.payload_json) {
    try {
      doc = JSON.parse(String(row.payload_json)) as SwarmRunDoc
    } catch {
      doc = undefined
    }
  }
  return {
    id: String(row.id),
    topicId: String(row.topic_id),
    providerId: String(row.provider_id),
    providerKind: String(row.provider_kind) as BackendSwarmInput['kind'],
    model: String(row.model),
    status: String(row.status) as SwarmRunStatus,
    depth: (String(row.depth) as BackendSwarmRun['depth']) || 'standard',
    parentRunId: row.parent_run_id ? String(row.parent_run_id) : undefined,
    shockHour: Number(row.shock_hour ?? 0),
    tokenBudget: Number(row.token_budget ?? 0),
    tokensUsed: Number(row.tokens_used ?? 0),
    usageEstimated: Number(row.usage_estimated ?? 0) === 1,
    startedAt: String(row.started_at),
    completedAt: row.completed_at ? String(row.completed_at) : undefined,
    durationMs: row.duration_ms == null ? undefined : Number(row.duration_ms),
    doc: includeDoc ? doc : undefined,
    fork: doc?.fork,
    errorCode: row.error_code ? (String(row.error_code) as BackendSwarmRun['errorCode']) : undefined,
    errorMessage: row.error_message ? String(row.error_message) : undefined,
  }
}

/** 列表默认返回完整记录；IPC 列表接口传 `includeDoc:false` 只回轻量摘要 + 分叉条件。 */
export function listSwarmRuns(
  topicId?: string,
  options: { includeDoc?: boolean } = {},
): BackendSwarmRun[] {
  const includeDoc = options.includeDoc !== false
  const rows = topicId
    ? db()
        .prepare('SELECT * FROM swarm_runs WHERE topic_id = ? ORDER BY started_at DESC')
        .all(topicId)
    : db().prepare('SELECT * FROM swarm_runs ORDER BY started_at DESC').all()
  return (rows as DbRow[]).map((row) => runFromRow(row, includeDoc))
}

export function getSwarmRun(runId: string): BackendSwarmRun | null {
  const row = db().prepare('SELECT * FROM swarm_runs WHERE id = ?').get(runId) as DbRow | undefined
  return row ? runFromRow(row) : null
}

export function getRunningSwarmRun(topicId: string): BackendSwarmRun | null {
  const row = db()
    .prepare("SELECT * FROM swarm_runs WHERE topic_id = ? AND status = 'running' ORDER BY started_at DESC")
    .get(topicId) as DbRow | undefined
  return row ? runFromRow(row) : null
}

export function insertSwarmRun(input: {
  id: string
  topicId: string
  providerId: string
  providerKind: BackendSwarmInput['kind']
  model: string
  depth: BackendSwarmRun['depth']
  parentRunId?: string
  shockHour: number
  tokenBudget: number
  startedAt: string
}): void {
  db()
    .prepare(
      `INSERT INTO swarm_runs (
        id, topic_id, provider_id, provider_kind, model, status, depth, parent_run_id,
        shock_hour, token_budget, tokens_used, usage_estimated, started_at
      ) VALUES (?, ?, ?, ?, ?, 'running', ?, ?, ?, ?, 0, 0, ?)`,
    )
    .run(
      input.id,
      input.topicId,
      input.providerId,
      input.providerKind,
      input.model,
      input.depth,
      input.parentRunId ?? null,
      input.shockHour,
      input.tokenBudget,
      input.startedAt,
    )
}

export function saveSwarmRunProgress(input: {
  runId: string
  doc: SwarmRunDoc
  tokensUsed: number
  usageEstimated: boolean
}): void {
  db()
    .prepare(
      'UPDATE swarm_runs SET payload_json = ?, tokens_used = ?, usage_estimated = ? WHERE id = ?',
    )
    .run(
      JSON.stringify(input.doc),
      Math.max(0, Math.round(input.tokensUsed)),
      input.usageEstimated ? 1 : 0,
      input.runId,
    )
}

export function finishSwarmRun(input: {
  runId: string
  status: Exclude<SwarmRunStatus, 'running'>
  doc?: SwarmRunDoc
  tokensUsed: number
  usageEstimated: boolean
  durationMs: number
  errorCode?: string
  errorMessage?: string
}): void {
  db()
    .prepare(
      `UPDATE swarm_runs
       SET status = ?, completed_at = ?, duration_ms = ?, tokens_used = ?, usage_estimated = ?,
           payload_json = COALESCE(?, payload_json), error_code = ?, error_message = ?
       WHERE id = ?`,
    )
    .run(
      input.status,
      new Date().toISOString(),
      Math.max(0, Math.round(input.durationMs)),
      Math.max(0, Math.round(input.tokensUsed)),
      input.usageEstimated ? 1 : 0,
      input.doc ? JSON.stringify(input.doc) : null,
      input.errorCode ?? null,
      input.errorMessage ?? null,
      input.runId,
    )
}

function collectRunTree(runId: string): Array<{ id: string; topicId: string; status: string }> {
  const rows = db()
    .prepare(
      `WITH RECURSIVE tree(id) AS (
         SELECT id FROM swarm_runs WHERE id = ?
         UNION ALL
         SELECT child.id FROM swarm_runs child
         INNER JOIN tree parent ON child.parent_run_id = parent.id
       )
       SELECT run.id, run.topic_id, run.status FROM swarm_runs run
       WHERE run.id IN (SELECT id FROM tree)`,
    )
    .all(runId) as DbRow[]
  return rows.map((row) => ({
    id: String(row.id ?? ''),
    topicId: String(row.topic_id ?? ''),
    status: String(row.status ?? ''),
  }))
}

export function deleteSwarmRun(runId: string): boolean {
  const existing = getSwarmRun(runId)
  if (!existing) return false
  const tree = collectRunTree(runId)
  if (tree.length === 0) return false
  // 运行中的记录（含其后代）禁止删除：必须先中止，避免主进程完成写回撞空行。
  if (tree.some((entry) => entry.status === 'running')) return false
  const affectedTopics = new Set(tree.map((entry) => entry.topicId).filter(Boolean))
  db().exec('BEGIN')
  try {
    const deleteInterviews = db().prepare('DELETE FROM swarm_interviews WHERE run_id = ?')
    const deleteRun = db().prepare('DELETE FROM swarm_runs WHERE id = ?')
    for (const entry of tree) {
      deleteInterviews.run(entry.id)
      deleteRun.run(entry.id)
    }
    db().exec('COMMIT')
  } catch (error) {
    db().exec('ROLLBACK')
    throw error
  }
  for (const topicId of affectedTopics) syncTopicSwarmFlag(topicId)
  return true
}

export const SWARM_HISTORY_LIMIT = 40

/**
 * 单专题历史推演上限：超出后按开始时间淘汰最旧的叶子记录（含其访谈），
 * 运行中或仍被其他记录当作父节点的记录一律跳过，保证分叉链可回溯。
 */
export function pruneSwarmHistory(topicId: string, keep = SWARM_HISTORY_LIMIT): number {
  const rows = db()
    .prepare('SELECT id FROM swarm_runs WHERE topic_id = ? ORDER BY started_at DESC, id DESC')
    .all(topicId) as DbRow[]
  if (rows.length <= keep) return 0
  let removed = 0
  const hasChild = db().prepare('SELECT 1 AS hit FROM swarm_runs WHERE parent_run_id = ? LIMIT 1')
  for (const row of rows.slice(keep)) {
    const id = String(row.id ?? '')
    if (!id) continue
    const run = getSwarmRun(id)
    if (!run || run.status === 'running') continue
    if (hasChild.get(id)) continue
    db().exec('BEGIN')
    try {
      db().prepare('DELETE FROM swarm_interviews WHERE run_id = ?').run(id)
      const result = db().prepare('DELETE FROM swarm_runs WHERE id = ?').run(id)
      db().exec('COMMIT')
      if (Number(result.changes ?? 0) > 0) removed += 1
    } catch (error) {
      db().exec('ROLLBACK')
      throw error
    }
  }
  if (removed > 0) syncTopicSwarmFlag(topicId)
  return removed
}

/** 议题 `has_swarm` 只反映「是否留下可回溯的推演」，删除后立即重算。 */
export function syncTopicSwarmFlag(topicId: string): void {
  try {
    const row = db()
      .prepare(
        `SELECT COUNT(*) AS total FROM swarm_runs
         WHERE topic_id = ?
           AND (status IN ('completed', 'aborted')
                OR (status = 'failed' AND payload_json IS NOT NULL AND payload_json <> ''))`,
      )
      .get(topicId) as DbRow | undefined
    db()
      .prepare('UPDATE topics SET has_swarm = ? WHERE id = ?')
      .run(Number(row?.total ?? 0) > 0 ? 1 : 0, topicId)
  } catch {
    // 议题可能已被留存清理删除，忽略即可
  }
}

function interviewFromRow(row: DbRow): SwarmInterviewRecord {
  let cited: string[] = []
  try {
    const parsed = JSON.parse(String(row.cited_source_ids_json ?? '[]')) as unknown
    if (Array.isArray(parsed)) cited = parsed.filter((item): item is string => typeof item === 'string')
  } catch {
    cited = []
  }
  return {
    id: String(row.id),
    runId: String(row.run_id),
    cohortId: String(row.cohort_id),
    clusterId: String(row.cluster_id),
    question: String(row.question),
    answer: String(row.answer),
    tokensUsed:row.tokens_used==null?undefined:Number(row.tokens_used),
    usageEstimated:!!row.usage_estimated,tokenBudget:row.token_budget==null?undefined:Number(row.token_budget),
    citedSourceIds: cited,
    stepHour: Number(row.step_hour ?? 0),
    model: String(row.model ?? ''),
    createdAt: String(row.created_at),
  }
}

export function listSwarmInterviews(runId: string, cohortId?: string): SwarmInterviewRecord[] {
  const rows = cohortId
    ? db()
        .prepare(
          'SELECT * FROM swarm_interviews WHERE run_id = ? AND cohort_id = ? ORDER BY created_at ASC',
        )
        .all(runId, cohortId)
    : db()
        .prepare('SELECT * FROM swarm_interviews WHERE run_id = ? ORDER BY created_at ASC')
        .all(runId)
  return (rows as DbRow[]).map(interviewFromRow)
}

export function insertSwarmInterview(record: SwarmInterviewRecord): void {
  db()
    .prepare(
      `INSERT OR REPLACE INTO swarm_interviews (
        id, run_id, cohort_id, cluster_id, question, answer, cited_source_ids_json,
        step_hour, model, created_at, tokens_used, usage_estimated, token_budget
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      record.id,
      record.runId,
      record.cohortId,
      record.clusterId,
      record.question,
      record.answer,
      JSON.stringify(record.citedSourceIds),
      record.stepHour,
      record.model,
      record.createdAt, record.tokensUsed??null,record.usageEstimated?1:0,record.tokenBudget??null,
    )
}

export function clearSwarmInterviews(runId: string, cohortId?: string): number {
  const result = cohortId
    ? db()
        .prepare('DELETE FROM swarm_interviews WHERE run_id = ? AND cohort_id = ?')
        .run(runId, cohortId)
    : db().prepare('DELETE FROM swarm_interviews WHERE run_id = ?').run(runId)
  return Number(result.changes ?? 0)
}
