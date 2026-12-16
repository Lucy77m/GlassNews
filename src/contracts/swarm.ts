import type { SwarmCohortSnapshot, WhatIfVariable } from './glassnews'
import { tr } from '../i18n/runtime'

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
  | 'parent_invalid'
  | 'run_not_ready'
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
  get quick() { return tr('common.fast3AnchorPoints') },
  get standard() { return tr('common.standard5AnchorPoints') },
  get deep() { return tr('common.depth6AnchorPoints') },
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

/** 反事实分叉的持久化条件：随 `doc.fork` 落盘，重启与导出均可回溯。 */
export interface SwarmForkMeta {
  parentRunId: string
  shockHour: number
  variableIds: string[]
  conditions: string[]
  notes: string[]
}

export interface SwarmRunDoc {
  seed: SwarmSeed
  anchors: number[]
  timeline: SwarmCohortSnapshot[]
  steps: SwarmStepMeta[]
  brief: string
  predictions: SwarmPrediction[]
  /** 仅分叉运行存在：记录生效假设条件与自定义突发事件。 */
  fork?: SwarmForkMeta
  /** 总评调用或校验失败但群体演化已保留时的降级说明（运行仍为 completed）。 */
  summaryWarning?: string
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
  /** 分叉条件摘要：列表接口不返回完整 doc 时仍用于历史栏展示。 */
  fork?: SwarmForkMeta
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
  /** 进度事件归属专题：渲染端据此丢弃其它专题或旧窗口的事件。 */
  topicId: string
  kind: SwarmEventKind
  stage: 'seed' | 'evolve' | 'summary'
  label: string
  stepHour?: number
  tokensUsed: number
  tokenBudget: number
  usageEstimated: boolean
  timeline?: SwarmCohortSnapshot[]
  /** 供运行中实时渲染的群体底座与锚点（推演进行中尚未回收到完整记录时使用）。 */
  seed?: SwarmSeed
  anchors?: number[]
  fork?: SwarmForkMeta
  brief?: string
  error?: string
}

export interface BackendSwarmInterviewInput {
  previewOnly?:boolean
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
  promptEstimate?:number
  ok: boolean
  id?: string
  answer?: string
  citedSourceIds?: string[]
  modelUsed?: string
  tokensUsed?: number
  usageEstimated?: boolean
  error?: string
  errorCode?: SwarmErrorCode
}

export interface SwarmFailedInterviewUsage {
  id: string
  runId: string
  cohortId: string
  tokensUsed: number
  usageEstimated: boolean
  tokenBudget: number
  createdAt: string
}

export interface SwarmInterviewRecord {
  tokensUsed?:number
  tokenBudget?:number
  usageEstimated?:boolean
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
