import type { SourceItem, TopicCluster } from '../../src/contracts/glassnews'
import type { SwarmCohortSnapshot } from '../../src/contracts/glassnews'
import type { BackendDebateResult } from '../../src/contracts/backend'
import type {
  BackendSwarmInput,
  BackendSwarmResult,
  BackendSwarmRun,
  SwarmErrorCode,
  SwarmProgressEvent,
  SwarmRunDoc,
  SwarmSeed,
  SwarmStepMeta,
} from '../../src/contracts/swarm'
import { SWARM_DEPTH_ANCHORS, SWARM_DEPTH_LABELS } from '../../src/contracts/swarm'
import { readDecryptedCredential } from '../settings-service'
import { listBackendDebateRuns } from './debate-runner'
import { callStructuredProvider, estimateTokensFromText } from './provider'
import {
  computeBilingualGap,
  parseSwarmBrief,
  parseSwarmSeed,
  parseSwarmStep,
  SwarmParseError,
} from './swarm-parser'
import {
  buildSwarmBriefPrompt,
  buildSwarmSeedPrompt,
  buildSwarmStepPrompt,
  hasBilingualStances,
} from './swarm-prompts'
import {
  finishSwarmRun,
  getRunningSwarmRun,
  getSwarmRun,
  insertSwarmRun,
  pruneSwarmHistory,
  saveSwarmRunProgress,
  syncTopicSwarmFlag,
} from './swarm-store'
import { hash } from './source-utils'
import { getBackendTopicDetail } from './topic-store'
import { redactSecretText } from '../secret-text'

export const DEFAULT_SWARM_TOKEN_BUDGET = 16_000

const OUTPUT_RESERVE = { seed: 900, step: 720, brief: 520 } as const

export interface SwarmRunOptions {
  signal?: AbortSignal
  emit?: (event: SwarmProgressEvent) => void
  tokenBudget?: number
  /** 单元测试注入（生产路径始终走 safeStorage 解密）。 */
  secret?: string
}

const LIMIT = { context: 12 } as const

function sampleSources(cluster: TopicCluster): SourceItem[] {
  return [...cluster.sources]
    .sort((a, b) => b.engagementScore - a.engagementScore)
    .slice(0, LIMIT.context)
}

function collectDebateSeed(clusterId: string): { coreDivergences: string[]; triggerSignals: string[] } | undefined {
  try {
    const completed = listBackendDebateRuns(clusterId).find((run) => run.status === 'completed')
    if (!completed?.output) return undefined
    const coreDivergences = completed.output.coreDivergences.filter(Boolean).slice(0, 5)
    const triggerSignals = completed.output.branches72h
      .map((branch) => branch.triggerSignal)
      .filter(Boolean)
      .slice(0, 4)
    if (coreDivergences.length === 0 && triggerSignals.length === 0) return undefined
    return { coreDivergences, triggerSignals }
  } catch {
    return undefined
  }
}

function resolveActiveVariables(
  seed: SwarmSeed,
  input: BackendSwarmInput,
): { labels: string[]; notes: string[] } {
  const ids = new Set(input.variableIds ?? [])
  const labels = seed.variables.filter((variable) => ids.has(variable.id)).map((v) => v.label)
  const notes = (input.customNotes ?? [])
    .map((note) => note.trim())
    .filter(Boolean)
    .slice(0, 4)
  return { labels, notes }
}

function lastSnapshot(timeline: SwarmCohortSnapshot[]): SwarmCohortSnapshot {
  return timeline[timeline.length - 1] ?? { stepHour: 0, cohorts: [], syntheticPosts: [] }
}

function metaAt(steps: SwarmStepMeta[], hour: number, seed: SwarmSeed): SwarmStepMeta {
  const exact = steps.find((step) => step.stepHour === hour)
  if (exact) return exact
  const prior = [...steps]
    .filter((step) => step.stepHour <= hour)
    .sort((a, b) => b.stepHour - a.stepHour)[0]
  if (prior) return { ...prior, stepHour: hour }
  return {
    stepHour: hour,
    polarization: seed.anchorPolarization,
    maxDivergence: seed.anchorSummary,
    summary: seed.anchorSummary,
  }
}

/** 分叉继承基准步骤元信息：+0h 锚步必须随继承保留，缺失时用基准 seed 补齐。 */
function inheritStepMetas(
  parentDoc: SwarmRunDoc,
  shockHour: number,
): SwarmStepMeta[] {
  const inherited = parentDoc.steps.filter(
    (step) => step.stepHour === 0 || step.stepHour < shockHour,
  )
  const withAnchor = inherited.some((step) => step.stepHour === 0)
    ? inherited
    : [
        {
          stepHour: 0,
          polarization: parentDoc.seed.anchorPolarization,
          maxDivergence: parentDoc.seed.anchorSummary,
          summary: parentDoc.seed.anchorSummary,
        },
        ...inherited,
      ]
  return [...withAnchor].sort((a, b) => a.stepHour - b.stepHour)
}

function buildEmptyDoc(seed: SwarmSeed, anchors: number[]): SwarmRunDoc {
  return {
    seed,
    anchors,
    timeline: [],
    steps: [],
    brief: '',
    predictions: [],
  }
}

export async function runSwarm(
  input: BackendSwarmInput,
  options: SwarmRunOptions = {},
): Promise<BackendSwarmResult> {
  const requestedDepth = input.depth ?? 'standard'
  const budget = Math.max(4_000, Math.round(options.tokenBudget ?? DEFAULT_SWARM_TOKEN_BUDGET))
  const startedAt = new Date().toISOString()
  const startedMs = Date.now()

  const detail = getBackendTopicDetail(input.clusterId)
  if (!detail) return { ok: false, errorCode: 'topic_missing', error: '议题不存在或已被清理' }
  const cluster = detail.cluster

  if (getRunningSwarmRun(cluster.id)) {
    return {
      ok: false,
      errorCode: 'run_in_progress',
      error: '该专题已有推演正在进行，请先中止或等待其完成',
    }
  }

  const secret: string | undefined =
    input.kind === 'ollama'
      ? undefined
      : (options.secret ?? readDecryptedCredential(input.providerId) ?? undefined)
  if (input.kind !== 'ollama' && !secret) {
    return { ok: false, errorCode: 'credential_missing', error: '未找到已加密保存的模型密钥' }
  }

  const requestedParentId = input.parentRunId?.trim() ?? ''
  const parent = requestedParentId ? getSwarmRun(requestedParentId) : null
  if (requestedParentId) {
    if (!parent || parent.topicId !== cluster.id) {
      return {
        ok: false,
        errorCode: 'parent_invalid',
        error: '基准推演记录不存在或不属于当前专题',
      }
    }
    if (parent.status === 'running') {
      return {
        ok: false,
        errorCode: 'run_in_progress',
        error: '基准推演尚未完成，请等待后再发起条件分叉',
      }
    }
    if (parent.status !== 'completed' && parent.status !== 'aborted') {
      return {
        ok: false,
        errorCode: 'parent_invalid',
        error: '基准推演未产出可复用的推演结果',
      }
    }
    if (!parent.doc || parent.doc.timeline.length === 0) {
      return {
        ok: false,
        errorCode: 'parent_invalid',
        error: '基准推演尚未产出可复用的时间步',
      }
    }
  }
  const parentDoc = parent?.doc && parent.doc.timeline.length > 0 ? parent.doc : null
  const shockHour = parentDoc ? (input.shockHour ?? 0) : 0
  const parentDepth =
    parent?.depth && Object.prototype.hasOwnProperty.call(SWARM_DEPTH_ANCHORS, parent.depth)
      ? parent.depth
      : 'standard'
  // 分叉必须沿用基准深度，保证时间锚点与基准曲线逐点可比；基准推演仍按用户选择。
  const depth = parentDoc ? parentDepth : requestedDepth
  const anchors = [...SWARM_DEPTH_ANCHORS[depth]]

  const runId = `swarm_${hash(`${cluster.id}|${input.providerId}|${input.model}|${depth}|${startedAt}`)}`
  insertSwarmRun({
    id: runId,
    topicId: cluster.id,
    providerId: input.providerId,
    providerKind: input.kind,
    model: input.model,
    depth,
    parentRunId: parentDoc ? (parent?.id ?? requestedParentId) : undefined,
    shockHour,
    tokenBudget: budget,
    startedAt,
  })

  let tokensUsed = 0
  let usageEstimated = false
  let stage: SwarmProgressEvent['stage'] = 'seed'
  let doc: SwarmRunDoc | null = null

  const emit = (
    event: Omit<
      SwarmProgressEvent,
      'runId' | 'topicId' | 'tokensUsed' | 'tokenBudget' | 'usageEstimated' | 'seed' | 'anchors' | 'fork'
    >,
  ) => {
    options.emit?.({
      ...event,
      runId,
      topicId: cluster.id,
      tokensUsed,
      tokenBudget: budget,
      usageEstimated,
      seed: doc?.seed,
      anchors: doc?.anchors ?? anchors,
      fork: doc?.fork,
    })
  }

  const abortedNow = () => options.signal?.aborted === true

  const toSwarmCode = (code?: BackendDebateResult['errorCode']): SwarmErrorCode =>
    code === 'provider_timeout' ||
    code === 'provider_request' ||
    code === 'invalid_json' ||
    code === 'invalid_citation' ||
    code === 'credential_missing' ||
    code === 'topic_missing'
      ? code
      : 'provider_request'

  const finish = (result: {
    ok: boolean
    status: 'completed' | 'aborted' | 'failed'
    doc?: SwarmRunDoc
    errorCode?: SwarmErrorCode
    error?: string
  }): BackendSwarmResult => {
    const durationMs = Date.now() - startedMs
    finishSwarmRun({
      runId,
      status: result.status,
      doc: doc ?? undefined,
      tokensUsed,
      usageEstimated,
      durationMs,
      errorCode: result.errorCode,
      errorMessage: result.error,
    })
    syncTopicSwarmFlag(cluster.id)
    try {
      pruneSwarmHistory(cluster.id)
    } catch {
      // 历史裁剪失败不影响本次推演结果与已落盘产物
    }
    if (result.status === 'aborted') {
      emit({ kind: 'aborted', stage, label: result.error ?? '推演已中止', error: result.error })
    } else if (result.status === 'failed') {
      emit({ kind: 'failed', stage, label: result.error ?? '推演失败', error: result.error })
    } else {
      emit({
        kind: 'done',
        stage: 'summary',
        label: '推演完成',
        timeline: doc?.timeline,
        brief: doc?.brief,
      })
    }
    return {
      ...result,
      runId,
      modelUsed: input.model,
      durationMs,
      tokensUsed,
      tokenBudget: budget,
      usageEstimated,
      clusterId: cluster.id,
      doc: result.doc ?? doc ?? undefined,
    }
  }

  const budgetBlocked = (reserve: number): boolean => tokensUsed + reserve > budget

  try {
    // ── Stage 1 · 群体建模 / 继承底座 ──────────────────────────────────────
    let seed: SwarmSeed
    let anchor: SwarmCohortSnapshot
    let isForkSeed = false

    if (parentDoc) {
      seed = parentDoc.seed
      anchor = parentDoc.timeline[0]
      isForkSeed = true
      const inherited = parentDoc.timeline.filter(
        (snapshot) => snapshot.stepHour === 0 || snapshot.stepHour < shockHour,
      )
      doc = {
        ...buildEmptyDoc(seed, anchors),
        timeline: inherited.map((snapshot) => ({ ...snapshot })),
        steps: inheritStepMetas(parentDoc, shockHour),
      }
      tokensUsed = 0
      emit({
        kind: 'stage',
        stage: 'seed',
        label: `复用基准群体底座与 +0h 锚点，+${shockHour}h 起分叉`,
        timeline: doc.timeline,
        brief: parentDoc.brief,
      })
    } else {
      const debateSeed = collectDebateSeed(cluster.id)
      const prompt = buildSwarmSeedPrompt({
        cluster,
        depth,
        debateSeed,
        activeVariables: [],
        notes: [],
      })
      if (budgetBlocked(estimateTokensFromText(prompt) + OUTPUT_RESERVE.seed)) {
        return finish({
          ok: false,
          status: 'aborted',
          errorCode: 'budget_exhausted',
          error: `已达 ${budget} tokens 预算，尚未开始群体建模`,
        })
      }
      emit({ kind: 'stage', stage: 'seed', label: '正在建立群体画像与 +0h 锚点' })
      const call = await callStructuredProvider(
        { kind: input.kind, baseUrl: input.baseUrl, model: input.model },
        prompt,
        secret,
        { signal: options.signal, maxOutputTokens:Math.max(1,budget-tokensUsed-estimateTokensFromText(prompt)) },
      )
      tokensUsed += call.ok ? call.usage.totalTokens : 0
      if (call.ok) usageEstimated = usageEstimated || call.usage.estimated
      if (!call.ok) {
        const abortedByUser = abortedNow() && call.aborted
        return finish({
          ok: false,
          status: abortedByUser ? 'aborted' : 'failed',
          errorCode: abortedByUser ? 'aborted' : toSwarmCode(call.errorCode),
          error: abortedByUser ? (call.error ?? '推演已中止') : call.error,
        })
      }
      const parsed = parseSwarmSeed(call.text)
      const bilingual = hasBilingualStances(cluster)
        ? computeBilingualGap(parsed.anchor.cohorts)
        : { hasBoth: false, cnAvg: 0, enAvg: 0, gapScore: 0 }
      seed = {
        ...parsed.seed,
        bilingual,
        debateSeed: debateSeed
          ? {
              coreDivergences: debateSeed.coreDivergences,
              triggerSignals: debateSeed.triggerSignals,
            }
          : undefined,
      }
      anchor = parsed.anchor
      doc = {
        ...buildEmptyDoc(seed, anchors),
        timeline: [anchor],
        steps: [
          {
            stepHour: 0,
            polarization: seed.anchorPolarization,
            maxDivergence: seed.anchorSummary,
            summary: seed.anchorSummary,
          },
        ],
      }
      saveSwarmRunProgress({ runId, doc, tokensUsed, usageEstimated })
      emit({
        kind: 'step',
        stage: 'seed',
        stepHour: 0,
        label: `+0h 锚点就绪 · ${seed.cohorts.length} 个群体`,
        timeline: doc.timeline,
        brief: seed.anchorSummary,
      })
    }

    // ── Stage 2 · 递进时间步演化 ─────────────────────────────────────────
    stage = 'evolve'
    const active = resolveActiveVariables(seed, input)
    const forkActive = isForkSeed || active.labels.length > 0 || active.notes.length > 0

    if (isForkSeed && doc) {
      doc.fork = {
        parentRunId: input.parentRunId ?? parent?.id ?? '',
        shockHour,
        variableIds: [...new Set(input.variableIds ?? [])],
        conditions: active.labels,
        notes: active.notes,
      }
      saveSwarmRunProgress({ runId, doc, tokensUsed, usageEstimated })
    }

    if (forkActive) {
      emit({
        kind: 'stage',
        stage: 'evolve',
        label: `按 ${active.labels.length + active.notes.length} 项条件从 +${shockHour}h 开始分叉演化`,
        timeline: doc?.timeline,
      })
    }

    for (const hour of anchors) {
      if (hour === 0) continue
      if (isForkSeed && hour < shockHour) continue
      if (!doc) throw new SwarmParseError('推演文档缺失')
      if (abortedNow()) {
        return finish({
          ok: false,
          status: 'aborted',
          errorCode: 'aborted',
          error: '推演已中止，已保留已完成的时间步',
        })
      }
      const previous = lastSnapshot(doc.timeline)
      const previousMeta = metaAt(doc.steps, previous.stepHour, seed)
      const prompt = buildSwarmStepPrompt({
        cluster,
        depth,
        seed,
        previous,
        stepHour: hour,
        polarization: previousMeta.polarization,
        maxDivergence: previousMeta.maxDivergence,
        isFork: isForkSeed,
        activeVariables: active.labels,
        notes: active.notes,
      })
      // 真实预算闸门：按「本步提示词 + 预估输出」判断，超额则立即停手并保留已付时间步。
      if (budgetBlocked(estimateTokensFromText(prompt) + OUTPUT_RESERVE.step)) {
        return finish({
          ok: false,
          status: 'aborted',
          errorCode: 'budget_exhausted',
          error: `已达 ${budget} tokens 预算，已保留 +${lastSnapshot(doc.timeline).stepHour}h 前的推演结果`,
        })
      }
      emit({
        kind: 'stage',
        stage: 'evolve',
        stepHour: hour,
        label: `演化到 +${hour}h`,
        timeline: doc.timeline,
      })
      const call = await callStructuredProvider(
        { kind: input.kind, baseUrl: input.baseUrl, model: input.model },
        prompt,
        secret,
        { signal: options.signal, maxOutputTokens:Math.max(1,budget-tokensUsed-estimateTokensFromText(prompt)) },
      )
      if (call.ok) {
        tokensUsed += call.usage.totalTokens
        usageEstimated = usageEstimated || call.usage.estimated
        const parsedStep = parseSwarmStep(call.text, { stepHour: hour, seed, previous })
        doc.timeline = [...doc.timeline, parsedStep.snapshot].sort(
          (a, b) => a.stepHour - b.stepHour,
        )
        doc.steps = [...doc.steps.filter((step) => step.stepHour !== hour), parsedStep.meta].sort(
          (a, b) => a.stepHour - b.stepHour,
        )
        saveSwarmRunProgress({ runId, doc, tokensUsed, usageEstimated })
        emit({
          kind: 'step',
          stage: 'evolve',
          stepHour: hour,
          label: parsedStep.meta.summary || `+${hour}h 已更新`,
          timeline: doc.timeline,
          brief: parsedStep.meta.summary,
        })
        emit({ kind: 'token', stage: 'evolve', stepHour: hour, label: `已用 ${tokensUsed} tokens` })
      } else {
        return finish({
          ok: false,
          status: call.aborted && abortedNow() ? 'aborted' : 'failed',
          errorCode: call.aborted && abortedNow() ? 'aborted' : toSwarmCode(call.errorCode),
          error: call.aborted && abortedNow()
            ? '推演已中止，已保留已完成的时间步'
            : call.error,
        })
      }
    }

    // ── Stage 3 · 总评与可核验预测 ───────────────────────────────────────
    stage = 'summary'
    if (!doc) throw new SwarmParseError('推演文档缺失')
    const briefPrompt = buildSwarmBriefPrompt({
      cluster,
      seed,
      timeline: doc.timeline,
      steps: doc.steps,
    })
    if (budgetBlocked(estimateTokensFromText(briefPrompt) + OUTPUT_RESERVE.brief)) {
      return finish({
        ok: false,
        status: 'aborted',
        errorCode: 'budget_exhausted',
        error: `已达 ${budget} tokens 预算，群体演化已保留，总评未生成`,
      })
    }
    emit({ kind: 'stage', stage: 'summary', label: '正在生成总评与可核验预测', timeline: doc.timeline })
    const briefCall = await callStructuredProvider(
      { kind: input.kind, baseUrl: input.baseUrl, model: input.model },
      briefPrompt,
      secret,
      { signal: options.signal, maxOutputTokens:Math.max(1,budget-tokensUsed-estimateTokensFromText(briefPrompt)) },
    )
    const degradeSummary = (reason: string) => {
      if (!doc) return
      doc.brief =
        doc.brief ||
        `推演已完成 ${doc.timeline.length} 个时间步，但总评生成失败（${reason}）。已保留群体演化结果，可稍后重跑总评。`
      doc.summaryWarning = reason
      saveSwarmRunProgress({ runId, doc, tokensUsed, usageEstimated })
    }

    if (briefCall.ok) {
      tokensUsed += briefCall.usage.totalTokens
      usageEstimated = usageEstimated || briefCall.usage.estimated
      try {
        const parsedBrief = parseSwarmBrief(briefCall.text)
        doc.brief = parsedBrief.brief
        doc.predictions = parsedBrief.predictions
        delete doc.summaryWarning
        saveSwarmRunProgress({ runId, doc, tokensUsed, usageEstimated })
        emit({
          kind: 'token',
          stage: 'summary',
          label: `总评完成，累计 ${tokensUsed} tokens`,
          timeline: doc.timeline,
          brief: doc.brief,
        })
      } catch (error) {
        if (!(error instanceof SwarmParseError)) throw error
        degradeSummary(`总评输出未通过校验：${error.message}`)
      }
    } else if (abortedNow()) {
      return finish({
        ok: false,
        status: 'aborted',
        errorCode: 'aborted',
        error: '推演已中止，群体演化与总评前状态已保留',
      })
    } else {
      // 总评失败不丢弃已完成的群体演化：统一降级并记录可诊断的 summaryWarning。
      degradeSummary(briefCall.error ?? '总评调用失败')
    }

    return finish({
      ok: true,
      status: 'completed',
      doc,
      errorCode: undefined,
      error: undefined,
    })
  } catch (error) {
    const message =
      error instanceof SwarmParseError
        ? error.message === 'invalid_citation'
          ? '模型引用了当前议题之外的信源'
          : `模型输出未通过校验：${error.message}`
        : error instanceof Error
          ? error.message
          : '推演请求失败'
    if (process.env.GLASSNEWS_SWARM_DEBUG === '1' && error instanceof Error) {
      console.error('[swarm]', redactSecretText(error.stack ?? error.message))
    }
    return finish({
      ok: false,
      status: abortedNow() ? 'aborted' : 'failed',
      errorCode:
        abortedNow()
          ? 'aborted'
          : error instanceof SwarmParseError
            ? 'invalid_json'
            : 'provider_request',
      error: message,
    })
  }
}

export function describeSwarmDepth(depth: BackendSwarmInput['depth']): string {
  return SWARM_DEPTH_LABELS[depth ?? 'standard']
}
