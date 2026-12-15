import type { SwarmCohortSnapshot } from '../../src/contracts/glassnews'
import type {
  BackendSwarmInterviewInput,
  BackendSwarmInterviewResult,
  SwarmErrorCode,
  SwarmFailedInterviewUsage,
  SwarmInterviewRecord,
} from '../../src/contracts/swarm'
import { readDecryptedCredential } from '../settings-service'
import { callStructuredProvider, estimateTokensFromText } from './provider'
import { buildSwarmInterviewPrompt } from './swarm-prompts'
import { parseSwarmInterview, SwarmParseError } from './swarm-parser'
import { getSwarmRun, insertSwarmInterview, listSwarmInterviews } from './swarm-store'
import { db, hash } from './source-utils'
import { getBackendTopicDetail } from './topic-store'

function snapshotAt(timeline: SwarmCohortSnapshot[], hour: number): SwarmCohortSnapshot | undefined {
  const sorted = [...timeline].sort((a, b) => a.stepHour - b.stepHour)
  let resolved: SwarmCohortSnapshot | undefined = sorted[0]
  for (const snapshot of sorted) {
    if (snapshot.stepHour <= hour) resolved = snapshot
  }
  return resolved ?? sorted[sorted.length - 1]
}

export async function askSwarmInterview(
  input: BackendSwarmInterviewInput,
  options: { secret?: string;tokenBudget?:number;signal?:AbortSignal;timeoutMs?:number } = {},
): Promise<BackendSwarmInterviewResult> {
  const run = getSwarmRun(input.runId)
  if (!run || !run.doc || run.doc.timeline.length === 0) {
    return { ok: false, errorCode: 'topic_missing', error: '推演记录不存在或尚未产出时间步' }
  }
  if (run.topicId !== input.clusterId) {
    return { ok: false, errorCode: 'topic_missing', error: '推演记录与当前专题不匹配' }
  }
  if (run.status === 'running') {
    return { ok: false, errorCode: 'run_in_progress', error: '推演尚未完成，暂不能发起模拟群体访谈' }
  }
  if (run.status === 'failed') {
    return { ok: false, errorCode: 'run_not_ready', error: '该推演未产出可访谈的结果，请先在已完成的推演上发起访谈' }
  }
  const detail = getBackendTopicDetail(input.clusterId)
  if (!detail) {
    return { ok: false, errorCode: 'topic_missing', error: '议题不存在或已被清理' }
  }
  const cluster = detail.cluster
  const allowedSourceIds = cluster.sources.map((source) => source.id)

  const question = input.question.trim()
  if (!question) {
    return { ok: false, errorCode: 'provider_request', error: '追问内容不能为空' }
  }

  const rawHour = Number(input.stepHour)
  const stepHour = Number.isFinite(rawHour) ? Math.max(0, Math.min(72, Math.round(rawHour))) : 0
  const snapshot = snapshotAt(run.doc.timeline, stepHour)
  const anchorHour = snapshot?.stepHour ?? stepHour
  const cohort =
    snapshot?.cohorts.find((item) => item.id === input.cohortId) ??
    run.doc.seed.cohorts.find((item) => item.id === input.cohortId)
  if (!cohort) {
    return { ok: false, errorCode: 'topic_missing', error: '该推演记录中不存在此群体' }
  }
  const cohortName = 'name' in cohort ? cohort.name : input.cohortId
  const dominantNarrative =
    'dominantNarrative' in cohort ? cohort.dominantNarrative : '关注事件后续实证'

  const secret =
    input.kind === 'ollama'
      ? undefined
      : (options.secret ?? readDecryptedCredential(input.providerId) ?? undefined)
  if (input.kind !== 'ollama' && !secret) {
    return { ok: false, errorCode: 'credential_missing', error: '未找到已加密保存的模型密钥' }
  }

  const stepMeta =
    run.doc.steps.find((step) => step.stepHour === snapshot?.stepHour) ??
    run.doc.steps[run.doc.steps.length - 1]

  const prompt = buildSwarmInterviewPrompt({
    cluster,
    cohortName,
    cohortNarrative: dominantNarrative,
    sharePercent: 'sharePercent' in cohort ? cohort.sharePercent : 0,
    avgSentiment: 'avgSentiment' in cohort ? cohort.avgSentiment : 0,
    stepHour: anchorHour,
    question,
    activeVariables: (input.activeVariables ?? []).map((item) => item.trim()).filter(Boolean),
    summary: stepMeta?.summary ?? '',
  })

  const tokenBudget=options.tokenBudget??4000
  const promptEstimate=estimateTokensFromText(prompt)
  if(input.previewOnly) return {ok:true,promptEstimate}
  const remaining=tokenBudget-promptEstimate
  if(remaining<1) return {ok:false,errorCode:'budget_exhausted',error:'提示词超过单次访谈预算，请缩短问题或提高预算'}
  const call = await callStructuredProvider(
    { kind: input.kind, baseUrl: input.baseUrl, model: input.model },
    prompt,
    secret,{maxOutputTokens:remaining,signal:options.signal,timeoutMs:options.timeoutMs},
  )
  if (!call.ok) {
    const code: SwarmErrorCode = call.aborted
      ? 'aborted'
      : call.errorCode === 'provider_timeout' || call.errorCode === 'provider_request'
        ? call.errorCode
        : 'provider_request'
    return { ok: false, errorCode: code, error: call.aborted ? '访谈已取消' : call.error }
  }

  let parsed: { answer: string; citedSourceIds: string[] }
  try {
    parsed = parseSwarmInterview(call.text, allowedSourceIds)
  } catch (error) {
    recordFailedInterviewUsage(input, call.usage.totalTokens, call.usage.estimated, tokenBudget)
    if (error instanceof SwarmParseError && error.message === 'invalid_citation') {
      return {
        ok: false,
        errorCode: 'invalid_citation',
        error: '模型引用了当前议题之外的信源，已拒绝该回答',
        tokensUsed: call.usage.totalTokens,
        usageEstimated: call.usage.estimated,
      }
    }
    return {
      ok: false,
      errorCode: 'invalid_json',
      error: error instanceof Error ? `访谈输出未通过校验：${error.message}` : '访谈输出无效',
      tokensUsed: call.usage.totalTokens,
      usageEstimated: call.usage.estimated,
    }
  }

  const record: SwarmInterviewRecord = {
    id: `interview_${hash(`${input.runId}|${input.cohortId}|${question}|${Date.now()}`)}`,
    runId: input.runId,
    cohortId: input.cohortId,
    clusterId: input.clusterId,
    question,
    tokenBudget,tokensUsed:call.usage.totalTokens,usageEstimated:call.usage.estimated,
    answer: parsed.answer,
    citedSourceIds: parsed.citedSourceIds,
    stepHour: anchorHour,
    model: input.model,
    createdAt: new Date().toISOString(),
  }
  insertSwarmInterview(record)

  return {
    ok: true,
    id: record.id,
    answer: record.answer,
    citedSourceIds: record.citedSourceIds,
    modelUsed: input.model,
    tokensUsed: call.usage.totalTokens,
    usageEstimated: call.usage.estimated,
  }
}

function recordFailedInterviewUsage(
  input: BackendSwarmInterviewInput,
  tokensUsed: number,
  usageEstimated: boolean,
  tokenBudget: number,
): void {
  db().prepare('INSERT INTO interview_failed_usage VALUES (?,?,?,?,?,?,?)')
    .run(
      crypto.randomUUID(),
      input.runId,
      input.cohortId,
      Math.max(0, Math.round(tokensUsed)),
      usageEstimated ? 1 : 0,
      tokenBudget,
      new Date().toISOString(),
    )
}

export function listInterviews(runId: string, cohortId?: string): SwarmInterviewRecord[] {
  return listSwarmInterviews(runId, cohortId)
}

export function listFailedInterviewUsage(
  runId: string,
  cohortId?: string,
): SwarmFailedInterviewUsage[] {
  const rows = (cohortId
    ? db().prepare('SELECT * FROM interview_failed_usage WHERE run_id = ? AND cohort_id = ? ORDER BY created_at ASC, id ASC').all(runId, cohortId)
    : db().prepare('SELECT * FROM interview_failed_usage WHERE run_id = ? ORDER BY created_at ASC, id ASC').all(runId)) as Array<Record<string, unknown>>
  return rows.map((row) => ({
    id: String(row.id),
    runId: String(row.run_id),
    cohortId: String(row.cohort_id ?? ''),
    tokensUsed: Number(row.tokens ?? 0),
    usageEstimated: Number(row.estimated ?? 0) === 1,
    tokenBudget: Number(row.budget ?? 0),
    createdAt: String(row.created_at ?? ''),
  }))
}
