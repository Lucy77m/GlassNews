import type { SwarmCohortSnapshot, WhatIfVariable } from './glassnews'

/**
 * R10 趋势推演契约。
 *
 * 推演是「按需触发的可选增强层」：零 Key 的免费实时热点链路不读取本文件的任何类型，
 * 也不因本文件失败而降级。所有合成发言一律标记 `isSynthetic`，界面必须显示
 * 「模拟推演 · 非真实发言」。
 */

export type SwarmDepth = 'quick' | 'standard' | 'deep'
export type SwarmRunStatus = 'running' | 'completed' | 'aborted' | 'failed'
export type SwarmRegionFocus = 'cn' | 'en' | 'global'
export type SwarmErrorCode =
  | 'topic_missing'
  | 'credential_missing'
  | 'provider_request'
  | 'provider_timeout'
  | 'invalid_json'
  | 'invalid_citation'
  | 'budget_exhausted'
  | 'run_in_progress'
  | 'aborted'
  | 'unsupported'

/** 三档推演深度的固定时间锚点（小时）。 */
export const SWARM_DEPTH_ANCHORS: Record<SwarmDepth, number[]> = {
  quick: [0, 24, 72],
  standard: [0, 12, 24, 48, 72],
  deep: [0, 6, 12, 24, 48, 72],
}

export const SWARM_DEPTH_LABELS: Record<SwarmDepth, string> = {
  quick: '快速 · 3 个锚点',
  standard: '标准 · 5 个锚点',
  deep: '深度 · 6 个锚点',
}

export interface SwarmSeedCohort {
  id: string
  name: string
  regionFocus: SwarmRegionFocus
  sharePercent: number
  avgSentiment: number
  dominantNarrative: string
  rationale?: string
}

export interface SwarmStepMeta {
  stepHour: number
  polarization: number
  maxDivergence: string
  summary: string
}

export interface SwarmPrediction {
  claim: string
  checkCriteria: string
  confidence: string
}

export interface SwarmSeed {
  cohorts: SwarmSeedCohort[]
  variables: WhatIfVariable[]
  anchorSummary: string
  anchorPolarization: number
  bilingual: { hasBoth: boolean; cnAvg: number; enAvg: number; gapScore: number }
  debateSeed?: { coreDivergences: string[]; triggerSignals: string[] }
}

export interface SwarmRunDoc {
  seed: SwarmSeed
  anchors: number[]
  timeline: SwarmCohortSnapshot[]
  steps: SwarmStepMeta[]
  brief: string
  predictions: SwarmPrediction[]
}

export interface BackendSwarmInput {
  clusterId: string
  providerId: string
  baseUrl: string
  model: string
  kind: 'openai-compatible' | 'anthropic' | 'ollama'
  depth?: SwarmDepth
  variableIds?: string[]
  customNotes?: string[]
  /** 反事实分叉的基准运行 id：复用其群体底座与 +0h 锚点。 */
  parentRunId?: string
  /** 分叉生效时刻，取值 0 / 12 / 24，默认 0。 */
  shockHour?: 0 | 12 | 24
}

export interface BackendSwarmRun {
  id: string
  topicId: string
  providerId: string
  providerKind: BackendSwarmInput['kind']
  model: string
  status: SwarmRunStatus
  depth: SwarmDepth
  parentRunId?: string
  shockHour: number
  tokenBudget: number
  tokensUsed: number
  usageEstimated: boolean
  startedAt: string
  completedAt?: string
  durationMs?: number
  doc?: SwarmRunDoc
  errorCode?: SwarmErrorCode
  errorMessage?: string
}

export interface BackendSwarmResult {
  ok: boolean
  runId?: string
  status?: SwarmRunStatus
  modelUsed?: string
  durationMs?: number
  clusterId?: string
  doc?: SwarmRunDoc
  tokensUsed?: number
  tokenBudget?: number
  usageEstimated?: boolean
  error?: string
  errorCode?: SwarmErrorCode
}

export type SwarmEventKind = 'stage' | 'step' | 'token' | 'done' | 'aborted' | 'failed'

export interface SwarmProgressEvent {
  runId: string
  kind: SwarmEventKind
  stage: 'seed' | 'evolve' | 'summary'
  label: string
  stepHour?: number
  tokensUsed: number
  tokenBudget: number
  usageEstimated: boolean
  timeline?: SwarmCohortSnapshot[]
  brief?: string
  error?: string
}

export interface BackendSwarmInterviewInput {
  clusterId: string
  runId: string
  cohortId: string
  question: string
  stepHour?: number
  activeVariables?: string[]
  providerId: string
  baseUrl: string
  model: string
  kind: BackendSwarmInput['kind']
}

export interface BackendSwarmInterviewResult {
  ok: boolean
  id?: string
  answer?: string
  citedSourceIds?: string[]
  modelUsed?: string
  error?: string
  errorCode?: SwarmErrorCode
}

export interface SwarmInterviewRecord {
  id: string
  runId: string
  cohortId: string
  clusterId: string
  question: string
  answer: string
  citedSourceIds: string[]
  stepHour: number
  model: string
  createdAt: string
}

/** 推演完成后回测用的真实快照点（不消耗任何 Token）。 */
export interface SwarmBacktestPoint {
  hour: number
  sentiment: number
  snapshotId: string
  createdAt: string
  sourceCount: number
}

/** 落盘到 Markdown / 本地笔记库的推演摘要。 */
export interface SwarmExportDigest {
  runId: string
  model: string
  depthLabel: string
  startedAt: string
  tokensUsed: number
  tokensEstimated: boolean
  brief: string
  cohorts: Array<{
    name: string
    regionFocus?: string
    sharePercent: number
    avgSentiment: number
    dominantNarrative: string
  }>
  steps: Array<{ stepHour: number; polarization: number; maxDivergence: string; summary: string }>
  branches: SwarmPrediction[]
  fork?: { parentRunId: string; shockHour: number; conditions: string[] }
}
