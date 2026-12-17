import type { SwarmCohortSnapshot } from '../../src/contracts/glassnews'
import type {
  SwarmPrediction,
  SwarmRegionFocus,
  SwarmSeed,
  SwarmSeedCohort,
  SwarmStepMeta,
} from '../../src/contracts/swarm'
import type { WhatIfVariable } from '../../src/contracts/glassnews'

/** 单步情绪变化幅值钳位：跨群体互动可以突变，但不允许出现失真跳变。 */
export const MAX_STEP_SENTIMENT_DELTA = 0.35
export const MIN_COHORTS = 3
export const MAX_COHORTS = 5

export class SwarmParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SwarmParseError'
  }
}

export function extractJsonObject(raw: string): unknown {
  const text = String(raw ?? '').trim()
  if (!text) throw new SwarmParseError('模型输出为空')
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1] : text
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start < 0 || end <= start) throw new SwarmParseError('模型输出未包含 JSON 对象')
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as unknown
  } catch {
    throw new SwarmParseError('模型输出不是合法 JSON')
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function num(value: unknown, fallback = 0): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

/** 占比守恒：先按正权重归一，再让末位吃掉舍入误差，保证合计严格 100.0。 */
export function normalizeShares(shares: number[]): number[] {
  if (shares.length === 0) return []
  const weights = shares.map((value) => Math.max(0.5, value))
  const total = weights.reduce((sum, value) => sum + value, 0)
  const rounded = weights.map((weight) => Math.round((weight / total) * 1000) / 10)
  const head = rounded.slice(0, -1).reduce((sum, value) => sum + value, 0)
  rounded[rounded.length - 1] = Math.max(0.1, Math.round((100 - head) * 10) / 10)
  return rounded
}

function parseRegion(value: unknown): SwarmRegionFocus {
  const raw = text(value).toLowerCase()
  if (raw === 'cn' || raw === 'en' || raw === 'global') return raw
  if (/国内|中国|大陆/.test(raw)) return 'cn'
  if (/海外|英文|国际/.test(raw)) return 'en'
  return 'global'
}

function positions(sharePercent: number, avgSentiment: number): { x: number; y: number } {
  return {
    x: Math.round(clamp(50 + avgSentiment * 38 + (sharePercent - 20) * 0.4, 4, 96)),
    y: Math.round(clamp(50 - avgSentiment * 38, 4, 96)),
  }
}

export function parseSwarmSeed(
  raw: unknown,
): { seed: Omit<SwarmSeed, 'bilingual' | 'debateSeed'>; anchor: SwarmCohortSnapshot } {
  const record = asRecord(extractJsonObject(String(raw)))
  if (!record) throw new SwarmParseError('群体建模输出不是对象')
  const cohortRows = Array.isArray(record.cohorts) ? record.cohorts : []
  const drafts: SwarmSeedCohort[] = []
  for (const [index, row] of cohortRows.slice(0, MAX_COHORTS).entries()) {
    const item = asRecord(row)
    if (!item) continue
    const name = text(item.name)
    if (!name) continue
    drafts.push({
      id: `c${index + 1}`,
      name,
      regionFocus: parseRegion(item.regionFocus),
      sharePercent: clamp(num(item.sharePercent, 100 / Math.max(1, cohortRows.length)), 0.5, 90),
      avgSentiment: clamp(num(item.avgSentiment), -1, 1),
      dominantNarrative: text(item.dominantNarrative, '关注事件后续实证'),
      rationale: text(item.rationale) || undefined,
    })
  }

  if (drafts.length < MIN_COHORTS) {
    throw new SwarmParseError(`群体画像不足 ${MIN_COHORTS} 个`)
  }

  const shares = normalizeShares(drafts.map((cohort) => cohort.sharePercent))
  const cohorts: SwarmSeedCohort[] = drafts.map((cohort, index) => ({
    ...cohort,
    sharePercent: shares[index],
  }))

  const variables: WhatIfVariable[] = []
  for (const [index, row] of (Array.isArray(record.variables) ? record.variables : [])
    .slice(0, 4)
    .entries()) {
    const item = asRecord(row)
    if (!item) continue
    const label = text(item.label)
    if (!label) continue
    variables.push({
      id: `v${index + 1}`,
      label,
      isPreset: true,
      active: false,
      impactSummary: text(item.impactSummary) || undefined,
    })
  }

  const cohortByName = new Map(cohorts.map((cohort) => [cohort.name, cohort]))
  const posts: SwarmCohortSnapshot['syntheticPosts'] = []
  for (const [index, row] of (Array.isArray(record.posts) ? record.posts : []).slice(0, 5).entries()) {
    const item = asRecord(row)
    if (!item) continue
    const content = text(item.content)
    if (!content) continue
    const cohortName = text(item.cohortName)
    const matched =
      cohortByName.get(cohortName) ?? cohorts[index % cohorts.length]
    posts.push({
      id: `seed-post-${index + 1}`,
      personaId: `seed-persona-${index + 1}`,
      personaName: text(item.personaName, `${matched.name}成员`),
      cohortName: matched.name,
      content,
      isSynthetic: true as const,
    })
  }

  const anchor: SwarmCohortSnapshot = {
    stepHour: 0,
    cohorts: cohorts.map((cohort) => ({
      id: cohort.id,
      name: cohort.name,
      regionFocus: cohort.regionFocus,
      sharePercent: cohort.sharePercent,
      avgSentiment: cohort.avgSentiment,
      dominantNarrative: cohort.dominantNarrative,
      ...positions(cohort.sharePercent, cohort.avgSentiment),
    })),
    syntheticPosts: posts,
  }

  return {
    seed: {
      cohorts,
      variables,
      anchorSummary: text(record.anchorSummary, '起点态势已建立'),
      anchorPolarization: clamp(Math.round(num(record.polarization, 45)), 0, 100),
    },
    anchor,
  }
}

export function parseSwarmStep(
  raw: unknown,
  context: { stepHour: number; seed: Pick<SwarmSeed, 'cohorts'>; previous: SwarmCohortSnapshot },
): { snapshot: SwarmCohortSnapshot; meta: SwarmStepMeta } {
  const record = asRecord(extractJsonObject(String(raw)))
  if (!record) throw new SwarmParseError('时间步输出不是对象')
  const rows = Array.isArray(record.cohorts) ? record.cohorts : []
  if (rows.length === 0) throw new SwarmParseError('时间步缺少群体数据')

  const previousById = new Map(context.previous.cohorts.map((cohort) => [cohort.id, cohort]))
  const previousByName = new Map(context.previous.cohorts.map((cohort) => [cohort.name, cohort]))
  const seedById = new Map(context.seed.cohorts.map((cohort) => [cohort.id, cohort]))

  type Draft = {
    id: string
    sharePercent: number
    avgSentiment: number
    dominantNarrative: string
    name: string
    regionFocus: SwarmRegionFocus
  }

  const drafts: Draft[] = []
  const seenIds = new Set<string>()
  // 限制接受行数并按 base.id 去重，避免重复群体或超量群体破坏 3–5 群体不变量。
  for (const row of rows.slice(0, MAX_COHORTS * 3)) {
    if (drafts.length >= MAX_COHORTS) break
    const item = asRecord(row)
    if (!item) continue
    const id = text(item.id)
    const name = text(item.name)
    const base = previousById.get(id) ?? previousByName.get(name)
    if (!base) continue
    if (seenIds.has(base.id)) continue
    seenIds.add(base.id)
    const seedCohort = seedById.get(base.id)
    const rawSentiment = num(item.avgSentiment, base.avgSentiment)
    const clampedDelta = clamp(
      rawSentiment - base.avgSentiment,
      -MAX_STEP_SENTIMENT_DELTA,
      MAX_STEP_SENTIMENT_DELTA,
    )
    drafts.push({
      id: base.id,
      name: base.name,
      regionFocus: (seedCohort?.regionFocus ?? base.regionFocus ?? 'global') as SwarmRegionFocus,
      sharePercent: clamp(num(item.sharePercent, base.sharePercent), 0.5, 92),
      avgSentiment: clamp(base.avgSentiment + clampedDelta, -1, 1),
      dominantNarrative: text(item.dominantNarrative, base.dominantNarrative),
    })
  }

  // 模型漏群时用上一步状态补齐，绝不让群体凭空消失。
  for (const base of context.previous.cohorts) {
    if (drafts.some((draft) => draft.id === base.id)) continue
    drafts.push({
      id: base.id,
      name: base.name,
      regionFocus: (seedById.get(base.id)?.regionFocus ?? base.regionFocus ?? 'global') as SwarmRegionFocus,
      sharePercent: base.sharePercent,
      avgSentiment: base.avgSentiment,
      dominantNarrative: base.dominantNarrative,
    })
  }

  const shares = normalizeShares(drafts.map((draft) => draft.sharePercent))
  const cohorts = drafts
    .map((draft, index) => ({
      id: draft.id,
      name: draft.name,
      regionFocus: draft.regionFocus,
      sharePercent: shares[index],
      avgSentiment: Math.round(clamp(draft.avgSentiment, -1, 1) * 100) / 100,
      dominantNarrative: draft.dominantNarrative,
      ...positions(shares[index], draft.avgSentiment),
    }))
    .sort((a, b) => a.id.localeCompare(b.id))

  const cohortById = new Map(cohorts.map((cohort) => [cohort.id, cohort]))
  const posts: SwarmCohortSnapshot['syntheticPosts'] = []
  for (const [index, row] of (Array.isArray(record.posts) ? record.posts : []).slice(0, 5).entries()) {
    const item = asRecord(row)
    if (!item) continue
    const content = text(item.content)
    if (!content) continue
    const cohortId = text(item.cohortId)
    if (cohorts.length === 0) continue
    const matched =
      cohortById.get(cohortId) ?? cohorts[index % cohorts.length]
    posts.push({
      id: `step-${context.stepHour}-post-${index + 1}`,
      personaId: `step-${context.stepHour}-persona-${index + 1}`,
      personaName: text(item.personaName, `${matched.name}成员`),
      cohortName: matched.name,
      content,
      isSynthetic: true as const,
    })
  }

  return {
    snapshot: { stepHour: context.stepHour, cohorts, syntheticPosts: posts },
    meta: {
      stepHour: context.stepHour,
      polarization: clamp(Math.round(num(record.polarization, 50)), 0, 100),
      maxDivergence: text(record.maxDivergence, '暂无明显分歧'),
      summary: text(record.summary, `+${context.stepHour}h 态势已更新`),
    },
  }
}

export function parseSwarmBrief(raw: unknown): {
  brief: string
  predictions: SwarmPrediction[]
} {
  const record = asRecord(extractJsonObject(String(raw)))
  if (!record) throw new SwarmParseError('总评输出不是对象')
  const brief = text(record.executiveSummary)
  if (!brief) throw new SwarmParseError('总评缺少 executiveSummary')
  const predictions: SwarmPrediction[] = []
  for (const row of (Array.isArray(record.predictions) ? record.predictions : []).slice(0, 3)) {
    const item = asRecord(row)
    if (!item) continue
    const claim = text(item.claim)
    if (!claim) continue
    predictions.push({
      claim,
      checkCriteria: text(item.checkCriteria, '以后续同题信源的新增事实为核验标准'),
      confidence: text(item.confidence, '未评估'),
    })
  }
  return { brief, predictions }
}

export function parseSwarmInterview(
  raw: unknown,
  allowedSourceIds: string[],
): { answer: string; citedSourceIds: string[] } {
  const record = asRecord(extractJsonObject(String(raw)))
  if (!record) throw new SwarmParseError('访谈输出不是对象')
  const answer = text(record.answer)
  if (!answer) throw new SwarmParseError('访谈缺少回答正文')
  const allowed = new Set(allowedSourceIds)
  const rawCited = Array.isArray(record.citedSourceIds) ? record.citedSourceIds : []
  const allCited = rawCited
    .map((item) => text(item))
    .filter(Boolean)
    .slice(0, 12)
  const unknown = allCited.filter((id) => !allowed.has(id))
  if (unknown.length > 0) {
    throw new SwarmParseError('invalid_citation')
  }
  const cited = [...new Set(allCited)].slice(0, 6)
  return { answer, citedSourceIds: cited }
}

/** 舆论极化度（0–100）：按群体占比加权计算情绪离散度，与前端实现保持一致。 */
export function computePolarization(snapshot: SwarmCohortSnapshot): number {
  const cohorts = snapshot.cohorts
  const totalWeight = cohorts.reduce((sum, cohort) => sum + Math.max(0, cohort.sharePercent), 0)
  if (totalWeight <= 0 || cohorts.length === 0) return 0
  const mean =
    cohorts.reduce((sum, cohort) => sum + cohort.avgSentiment * Math.max(0, cohort.sharePercent), 0) /
    totalWeight
  const variance =
    cohorts.reduce(
      (sum, cohort) => sum + Math.max(0, cohort.sharePercent) * (cohort.avgSentiment - mean) ** 2,
      0,
    ) / totalWeight
  return Math.max(0, Math.min(100, Math.round(Math.sqrt(variance) * 160)))
}

/** 中外预测温差：按群体归属加权比较 cn 与 en 的平均情绪。 */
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
    const sum = rows.reduce(
      (acc, cohort) => acc + cohort.avgSentiment * Math.max(0, cohort.sharePercent),
      0,
    )
    return sum / weight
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
