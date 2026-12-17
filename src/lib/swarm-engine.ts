import type { PredictionCapsule, SwarmCohortSnapshot, SwarmSimulation } from '@/contracts/glassnews'
import type {
  BackendSwarmRun,
  SwarmBacktestPoint,
  SwarmDepth,
  SwarmExportDigest,
  SwarmPrediction,
} from '@/contracts/swarm'
import { SWARM_DEPTH_ANCHORS, SWARM_DEPTH_LABELS } from '@/contracts/swarm'
import { tr } from '@/i18n/runtime'

export type CohortDeltaEntry = {
  id: string
  name: string
  sharePercent: number
  deltaShare: number
  avgSentiment: number
  deltaSentiment: number
  dominantNarrative: string
}

export function normalizeCohortShares(
  cohorts: SwarmCohortSnapshot['cohorts'],
): SwarmCohortSnapshot['cohorts'] {
  if (cohorts.length === 0) return []
  const positiveWeights = cohorts.map((c) => Math.max(1, c.sharePercent))
  const total = positiveWeights.reduce((acc, w) => acc + w, 0)
  const rounded = positiveWeights.map((w) => Math.round((w / total) * 1000) / 10)
  const partialSum = rounded.slice(0, -1).reduce((acc, v) => acc + v, 0)
  const lastShare = Math.round((100 - partialSum) * 10) / 10
  rounded[rounded.length - 1] = Math.max(0.1, lastShare)

  return cohorts.map((cohort, idx) => ({
    ...cohort,
    sharePercent: rounded[idx],
    avgSentiment: Math.max(-1, Math.min(1, Math.round(cohort.avgSentiment * 100) / 100)),
  }))
}

export function computeAverageSentiment(snapshot: SwarmCohortSnapshot): number {
  const totalWeight = snapshot.cohorts.reduce((acc, c) => acc + Math.max(0, c.sharePercent), 0)
  if (totalWeight <= 0) return 0
  const sum = snapshot.cohorts.reduce((acc, c) => acc + c.avgSentiment * Math.max(0, c.sharePercent), 0)
  return Math.max(-1, Math.min(1, Math.round((sum / totalWeight) * 100) / 100))
}

export function resolveStepSnapshot(
  timeline: SwarmCohortSnapshot[],
  hour: number,
): SwarmCohortSnapshot {
  if (timeline.length === 0) {
    return { stepHour: hour, cohorts: [], syntheticPosts: [] }
  }
  const sorted = [...timeline].sort((a, b) => a.stepHour - b.stepHour)
  const exact = sorted.find((s) => s.stepHour === hour)
  if (exact) {
    return { ...exact, cohorts: normalizeCohortShares(exact.cohorts) }
  }

  if (hour <= sorted[0].stepHour) {
    return { ...sorted[0], stepHour: hour, cohorts: normalizeCohortShares(sorted[0].cohorts) }
  }
  const last = sorted[sorted.length - 1]
  if (hour >= last.stepHour) {
    return { ...last, stepHour: hour, cohorts: normalizeCohortShares(last.cohorts) }
  }

  let prev = sorted[0]
  let next = last
  for (let i = 0; i < sorted.length - 1; i++) {
    if (sorted[i].stepHour <= hour && sorted[i + 1].stepHour >= hour) {
      prev = sorted[i]
      next = sorted[i + 1]
      break
    }
  }

  const span = Math.max(1, next.stepHour - prev.stepHour)
  const t = (hour - prev.stepHour) / span

  const interpolatedCohorts = prev.cohorts.map((c, idx) => {
    const target = next.cohorts[idx] ?? c
    return {
      ...c,
      sharePercent: c.sharePercent + (target.sharePercent - c.sharePercent) * t,
      avgSentiment: c.avgSentiment + (target.avgSentiment - c.avgSentiment) * t,
      x: Math.round(c.x + (target.x - c.x) * t),
      y: Math.round(c.y + (target.y - c.y) * t),
      dominantNarrative: t >= 0.5 ? target.dominantNarrative : c.dominantNarrative,
    }
  })

  return {
    stepHour: hour,
    cohorts: normalizeCohortShares(interpolatedCohorts),
    syntheticPosts: t >= 0.5 ? next.syntheticPosts : prev.syntheticPosts,
  }
}

/** 取不晚于请求时刻的最近真实锚点时刻，保证前端展示与访谈落盘指向同一时间步。 */
export function resolveAnchorHour(timeline: SwarmCohortSnapshot[], hour: number): number {
  if (timeline.length === 0) return hour
  const sorted = [...timeline].sort((a, b) => a.stepHour - b.stepHour)
  const hit = [...sorted].reverse().find((snapshot) => snapshot.stepHour <= hour)
  return hit?.stepHour ?? sorted[0].stepHour
}

export function computeForkedSwarm(
  simulation: SwarmSimulation,
  activeVariableIds: string[],
  customNote?: string | string[],
): {
  forkedTimeline: SwarmCohortSnapshot[]
  executiveBrief: string
} {
  const activeVariableIdSet = new Set(activeVariableIds)
  const activeVars = simulation.variables.filter((v) => activeVariableIdSet.has(v.id))
  const notes = [...new Set((Array.isArray(customNote) ? customNote : [customNote ?? '']).map(note => note.trim()).filter(Boolean))]
  if (activeVars.length === 0 && notes.length === 0) {
    return {
      forkedTimeline: simulation.timeline.map((s) => ({
        ...s,
        cohorts: normalizeCohortShares(s.cohorts),
      })),
      executiveBrief: simulation.executiveBrief,
    }
  }

  let sentimentBias = 0
  let polarizationSpread = 0

  for (const variable of activeVars) {
    const id = variable.id
    if (id.endsWith('-v1')) {
      sentimentBias += 0.24
      polarizationSpread -= 0.04
    } else if (id.endsWith('-v2')) {
      sentimentBias -= 0.26
      polarizationSpread += 0.12
    } else if (id.endsWith('-v3')) {
      sentimentBias += 0.14
      polarizationSpread += 0.05
    } else {
      sentimentBias += 0.08
      polarizationSpread += 0.07
    }
  }

  for (const note of notes) {
    const lower = note.toLowerCase()
    const negativeCue = /质疑|下调|漏洞|失败|封禁|风险|延期|delay|fail|ban|risk/.test(lower)
    sentimentBias += (negativeCue ? -0.18 : 0.16) / notes.length
    polarizationSpread += 0.08 / notes.length
  }

  const labelsSummary = [
    ...activeVars.map((v) => v.label),
    ...notes.map(note => tr('common.breakingEvents', { note })),
  ]

  const forkedTimeline = simulation.timeline.map((snapshot) => {
    const progress = snapshot.stepHour === 0 ? 0.15 : Math.min(1, 0.25 + (snapshot.stepHour / 72) * 0.75)

    const shiftedCohorts = snapshot.cohorts.map((cohort, idx) => {
      const directionBias = idx % 2 === 0 ? sentimentBias : sentimentBias * 0.72 - polarizationSpread * 0.35
      const shareDelta =
        idx === 0
          ? activeVars.length * 3.8 * progress
          : idx === 1
            ? -activeVars.length * 2.1 * progress
            : (idx % 2 === 0 ? 1.4 : -1.2) * progress

      return {
        ...cohort,
        sharePercent: Math.max(4, cohort.sharePercent + shareDelta),
        avgSentiment: Math.max(-0.95, Math.min(0.95, cohort.avgSentiment + directionBias * progress)),
        dominantNarrative:
          snapshot.stepHour >= 12 && idx === 0 && labelsSummary[0]
            ? tr('common.drivenByFocusConvergedIn', { v0: labelsSummary[0].slice(0, 14) })
            : cohort.dominantNarrative,
      }
    })

    const forkedPosts = snapshot.syntheticPosts.map((post, pIdx) => ({
      ...post,
      id: `${post.id}-fork`,
      content:
        pIdx === 0 && snapshot.stepHour >= 6
          ? tr('common.conditionalDeductionHoursAfterWas', { stepHour: snapshot.stepHour, v1: labelsSummary[0] ?? tr('common.newConditions'), v2: sentimentBias >= 0 ? tr('common.convergenceConfirmation') : tr('common.prudentContraction') })
          : post.content,
      isSynthetic: true as const,
    }))

    return {
      stepHour: snapshot.stepHour,
      cohorts: normalizeCohortShares(shiftedCohorts),
      syntheticPosts: forkedPosts,
    }
  })

  const directionDesc =
    sentimentBias >= 0.08
      ? tr('common.accelerateConvergenceAndRaisePositive')
      : sentimentBias <= -0.08
        ? tr('common.divergenceIntensifiesAndTriggersDownward')
        : tr('common.aLongShortTugOf')

  const executiveBrief = tr('common.summaryOfConditionalDeductionItems', { length: labelsSummary.length, v1: labelsSummary.join('；'), directionDesc })

  return { forkedTimeline, executiveBrief }
}

/** 舆论极化度（0–100）：按群体占比加权计算情绪离散度，纯确定性、零模型依赖。 */
export function computePolarization(snapshot: SwarmCohortSnapshot): number {
  const cohorts = snapshot.cohorts
  const totalWeight = cohorts.reduce((sum, cohort) => sum + Math.max(0, cohort.sharePercent), 0)
  if (totalWeight <= 0 || cohorts.length === 0) return 0
  const mean =
    cohorts.reduce((sum, cohort) => sum + cohort.avgSentiment * Math.max(0, cohort.sharePercent), 0) /
    totalWeight
  const variance =
    cohorts.reduce(
      (sum, cohort) =>
        sum + Math.max(0, cohort.sharePercent) * (cohort.avgSentiment - mean) ** 2,
      0,
    ) / totalWeight
  return Math.max(0, Math.min(100, Math.round(Math.sqrt(variance) * 160)))
}

/** 中外温差：按群体归属加权比较国内与海外的平均情绪，返回 0–100 的温差强度。 */
export function computeBilingualGap(cohorts: SwarmCohortSnapshot['cohorts']): {
  hasBoth: boolean
  cnAvg: number
  enAvg: number
  gapScore: number
} {
  const weighted = (focus: 'cn' | 'en') => {
    const rows = cohorts.filter((cohort) => cohort.regionFocus === focus)
    const weight = rows.reduce((sum, cohort) => sum + Math.max(0, cohort.sharePercent), 0)
    if (weight <= 0) return null
    return (
      rows.reduce((acc, cohort) => acc + cohort.avgSentiment * Math.max(0, cohort.sharePercent), 0) /
      weight
    )
  }
  const cnAvg = weighted('cn')
  const enAvg = weighted('en')
  const hasBoth = cnAvg !== null && enAvg !== null
  return {
    hasBoth,
    cnAvg: cnAvg ?? 0,
    enAvg: enAvg ?? 0,
    gapScore: hasBoth ? Math.round(Math.abs((cnAvg as number) - (enAvg as number)) * 100) : 0,
  }
}

/** 找出当前时间轴上偏离最大的拐点（情绪变化绝对值最大的一步）。 */
export function findInflectionPoint(
  timeline: SwarmCohortSnapshot[],
): { hour: number; delta: number } | null {
  if (timeline.length < 2) return null
  const sorted = [...timeline].sort((a, b) => a.stepHour - b.stepHour)
  let best: { hour: number; delta: number } | null = null
  for (let index = 1; index < sorted.length; index++) {
    const delta = Math.abs(
      computeAverageSentiment(sorted[index]) - computeAverageSentiment(sorted[index - 1]),
    )
    if (!best || delta > Math.abs(best.delta)) {
      best = { hour: sorted[index].stepHour, delta }
    }
  }
  return best
}

/**
 * 推演 vs 真实走势回测叠画：把时间落在 [startedAt, startedAt + 72h] 的真实快照
 * 对齐到推演时间轴，零额外 Token 消耗。
 */
export function alignSnapshotBacktest(
  snapshots: Array<{
    id: string
    createdAt: string
    cnSentimentAvg: number
    enSentimentAvg: number
    sourceIds: string[]
  }>,
  startedAt: string,
): SwarmBacktestPoint[] {
  const start = Date.parse(startedAt)
  if (!Number.isFinite(start)) return []
  const points: SwarmBacktestPoint[] = []
  for (const snapshot of snapshots) {
    const at = Date.parse(snapshot.createdAt)
    if (!Number.isFinite(at)) continue
    const hour = (at - start) / 3_600_000
    if (hour < 0 || hour > 72) continue
    const hasBoth = Number.isFinite(snapshot.cnSentimentAvg) && Number.isFinite(snapshot.enSentimentAvg)
    const sentiment = hasBoth
      ? (snapshot.cnSentimentAvg + snapshot.enSentimentAvg) / 2
      : Number.isFinite(snapshot.cnSentimentAvg)
        ? snapshot.cnSentimentAvg
        : snapshot.enSentimentAvg
    if (!Number.isFinite(sentiment)) continue
    points.push({
      hour: Math.round(hour * 10) / 10,
      sentiment: Math.max(-1, Math.min(1, Math.round(sentiment * 100) / 100)),
      snapshotId: snapshot.id,
      createdAt: snapshot.createdAt,
      sourceCount: snapshot.sourceIds.length,
    })
  }
  return points.sort((a, b) => a.hour - b.hour)
}

export type SwarmSlotResolution = {
  ready: boolean
  providerId: string
  model: string
  kind: 'openai-compatible' | 'anthropic' | 'ollama'
  baseUrl: string
  reason?: string
  suggestion?: { providerId: string; model: string; label: string }
}

/**
 * 选择主区当前展示的推演记录：
 * - 推演进行中：只展示本次实时记录（已产出 +0h 及之后时间步时），不展示旧历史；
 * - 完成后：优先选中的已落盘记录；落盘尚未回读时用本次实时记录兜底；
 * - 空闲：选中的记录，否则最近一条。
 */
export function selectActiveSwarmRun(input: {
  running: boolean
  runs: BackendSwarmRun[]
  selectedRunId: string
  liveRun: BackendSwarmRun | null
}): BackendSwarmRun | null {
  const selected = input.runs.find((run) => run.id === input.selectedRunId) ?? null
  if (input.running) {
    if (input.liveRun?.doc && input.liveRun.doc.timeline.length > 0) return input.liveRun
    return selected ?? input.runs[0] ?? null
  }
  if (selected) return selected
  if (input.liveRun && input.selectedRunId === input.liveRun.id) return input.liveRun
  return input.runs[0] ?? null
}

/** 进度事件归属判定：仅接受当前专题且由本窗口当前运行拥有的推演事件。 */
export function shouldAcceptSwarmEvent(input: {
  eventTopicId?: string
  eventRunId: string
  clusterId: string
  running: boolean
  liveRunId: string
}): boolean {
  if (!input.clusterId || !input.eventTopicId || input.eventTopicId !== input.clusterId) return false
  return input.running || input.eventRunId === input.liveRunId
}

type SlotSettings = {
  byok: {
    providers: Array<{
      id: string
      label?: string
      name?: string
      kind: 'openai-compatible' | 'anthropic' | 'ollama'
      baseUrl: string
      enabled: boolean
      models?: string[]
    }>
    slots: Record<string, { providerId: string; model: string }>
  }
}

/**
 * 推演模型槽位解析：优先 `swarmAgentModel`；若其 provider 未启用或无凭据
 * （常见于默认指向本地 Ollama 但用户只配了云端模型），按
 * `fastDebateModel` → `reportModel` → 首个已就绪 provider 顺序给出可一键改用的建议。
 */
export function resolveSwarmSlot(
  settings: SlotSettings,
  credentials: Record<string, { configured: boolean } | undefined>,
): SwarmSlotResolution {
  const providers = settings.byok.providers
  const providerById = new Map(providers.map((item) => [item.id, item]))
  const slots = settings.byok.slots
  const usable = (providerId: string): boolean => {
    const provider = providerById.get(providerId)
    if (!provider || !provider.enabled) return false
    return provider.kind === 'ollama' || Boolean(credentials[provider.id]?.configured)
  }
  const build = (providerId: string, model: string): SwarmSlotResolution | null => {
    const provider = providerById.get(providerId)
    if (!provider) return null
    return {
      ready: true,
      providerId: provider.id,
      model,
      kind: provider.kind,
      baseUrl: provider.baseUrl,
    }
  }

  const primary = slots.swarmAgentModel
  const primaryProvider = primary ? providerById.get(primary.providerId) : undefined

  const pickFallback = (
    excludeProviderId?: string,
  ): { providerId: string; model: string; label: string } | null => {
    for (const key of ['fastDebateModel', 'reportModel'] as const) {
      const slot = slots[key]
      if (!slot || !usable(slot.providerId)) continue
      if (excludeProviderId && slot.providerId === excludeProviderId) continue
      if (primary && slot.providerId === primary.providerId && slot.model === primary.model) continue
      const provider = providerById.get(slot.providerId)
      if (provider) {
        return { providerId: provider.id, model: slot.model, label: provider.label ?? provider.name ?? provider.id }
      }
    }
    const firstUsable = providers.find(
      (provider) => usable(provider.id) && provider.id !== excludeProviderId,
    )
    if (!firstUsable) return null
    const matchedSlot = ['fastDebateModel', 'reportModel']
      .map((key) => slots[key])
      .find((slot) => slot && slot.providerId === firstUsable.id)
    return {
      providerId: firstUsable.id,
      model: matchedSlot?.model ?? firstUsable.models?.[0] ?? primary?.model ?? firstUsable.id,
      label: firstUsable.label ?? firstUsable.name ?? firstUsable.id,
    }
  }

  if (primary && usable(primary.providerId)) {
    const resolved = build(primary.providerId, primary.model)
    if (resolved) {
      // 默认指向上基本地 Ollama、但用户只配了云端研判模型时：
      // 仍允许点击运行，但在顶部清晰提示并提供一键改用已就绪云端模型。
      if (primaryProvider?.kind === 'ollama') {
        const suggestion = pickFallback(primary.providerId)
        if (suggestion) {
          return {
            ...resolved,
            reason: tr('common.theDefaultDeductionModelPoints', { model: primary.model }),
            suggestion,
          }
        }
      }
      return resolved
    }
  }

  const fallbackOrder: Array<'fastDebateModel' | 'reportModel'> = ['fastDebateModel', 'reportModel']
  for (const key of fallbackOrder) {
    const slot = slots[key]
    if (!slot || !usable(slot.providerId)) continue
    const resolved = build(slot.providerId, slot.model)
    if (resolved) {
      return {
        ...resolved,
        reason: tr('common.theDefaultDeductionModelIs'),
        suggestion: {
          providerId: resolved.providerId,
          model: resolved.model,
          label: providerById.get(resolved.providerId)?.label ?? resolved.providerId,
        },
      }
    }
  }

  const suggestion = pickFallback()
  if (suggestion) {
    return {
      ready: false,
      providerId: primary?.providerId ?? suggestion.providerId,
      model: primary?.model ?? suggestion.model,
      kind: 'openai-compatible',
      baseUrl: '',
      reason: tr('common.theDeductionModelIsNot2'),
      suggestion,
    }
  }

  return {
    ready: false,
    providerId: primary?.providerId ?? '',
    model: primary?.model ?? '',
    kind: 'openai-compatible',
    baseUrl: '',
    reason: tr('common.anAvailableInferenceModelHas'),
  }
}

export function resolveDepthAnchors(depth: SwarmDepth): number[] {
  return [...SWARM_DEPTH_ANCHORS[depth]]
}

/** 把一次已完成推演收敛成可导出 / 可贴入笔记库的摘要。 */
export function buildSwarmDigest(run: {
  id: string
  model: string
  depth: SwarmDepth
  startedAt: string
  tokensUsed: number
  usageEstimated: boolean
  parentRunId?: string
  shockHour?: number
  doc?: {
    seed: {
      variables: Array<{ id: string; label: string }>
      cohorts: Array<{ name: string; regionFocus?: string }>
    }
    timeline: SwarmCohortSnapshot[]
    steps: Array<{ stepHour: number; polarization: number; maxDivergence: string; summary: string }>
    brief: string
    predictions: Array<{ claim: string; checkCriteria: string; confidence: string }>
    fork?: { conditions: string[]; notes: string[] }
  }
  activeVariableIds?: string[]
}): SwarmExportDigest | null {
  if (!run.doc || run.doc.timeline.length === 0) return null
  const last = run.doc.timeline[run.doc.timeline.length - 1]
  const regionByName = new Map(run.doc.seed.cohorts.map((cohort) => [cohort.name, cohort.regionFocus]))
  const storedFork = run.doc.fork
  const conditions = storedFork
    ? [
        ...new Set([
          ...storedFork.conditions,
          ...storedFork.notes.map((note) => tr('common.breakingEvents', { note })),
        ]),
      ]
    : (run.activeVariableIds ?? [])
        .map((id) => run.doc?.seed.variables.find((variable) => variable.id === id)?.label)
        .filter((label): label is string => Boolean(label))

  return {
    runId: run.id,
    model: run.model,
    depthLabel: SWARM_DEPTH_LABELS[run.depth] ?? SWARM_DEPTH_LABELS.standard,
    startedAt: run.startedAt,
    tokensUsed: run.tokensUsed,
    tokensEstimated: run.usageEstimated,
    brief: run.doc.brief,
    cohorts: last.cohorts.map((cohort) => ({
      name: cohort.name,
      regionFocus: cohort.regionFocus ?? regionByName.get(cohort.name),
      sharePercent: cohort.sharePercent,
      avgSentiment: cohort.avgSentiment,
      dominantNarrative: cohort.dominantNarrative,
    })),
    steps: run.doc.steps.map((step) => ({
      stepHour: step.stepHour,
      polarization: step.polarization,
      maxDivergence: step.maxDivergence,
      summary: step.summary,
    })),
    branches: run.doc.predictions,
    fork:
      run.parentRunId != null
        ? {
            parentRunId: run.parentRunId,
            shockHour: run.shockHour ?? 0,
            conditions,
          }
        : undefined,
  }
}

/** 仅用真实模型产出的可核验预测生成复盘胶囊载荷，不再用截断总评或固定话术兜底。 */
export function buildSwarmCapsulePayload(input: {
  clusterId: string
  clusterHeadline: string
  modelUsed: string
  prediction: SwarmPrediction
}): Omit<PredictionCapsule, 'id' | 'status' | 'createdAt'> {
  return {
    clusterId: input.clusterId,
    clusterHeadline: input.clusterHeadline,
    originMode: 'swarm',
    claim: input.prediction.claim,
    checkCriteria: input.prediction.checkCriteria,
    confidenceLabel: tr('common.deductionPredictionConfidence', { confidence: input.prediction.confidence }),
    modelUsed: input.modelUsed,
    dueAt: new Date(Date.now() + 72 * 3_600_000).toISOString(),
  }
}
