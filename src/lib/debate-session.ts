import type { BackendDebateResult, BackendDebateRun } from '@/contracts/backend'
import type { DebateMessage, DebateSession, ObserverRole } from '@/contracts/glassnews'
import { tr } from '@/i18n/runtime'

const OBSERVER_ROLES = new Set<DebateMessage['observerRole']>([
  'insider',
  'public',
  'skeptic',
  'historian',
  'viral_analyst',
])

/**
 * 视角 → 默认立场映射：真实模型只输出 `observerRole`，立场侧由前端按角色补齐，
 * 避免所有条目都退化成中性色而无法区分建设性 / 质疑性发言。
 */
export const OBSERVER_ROLE_STANCE: Record<ObserverRole, NonNullable<DebateMessage['stanceSide']>> = {
  insider: 'constructive',
  public: 'neutral',
  skeptic: 'skeptic',
  historian: 'neutral',
  viral_analyst: 'constructive',
}

type DebateOutput = NonNullable<BackendDebateResult['output']>

function resolveObserverRole(raw: unknown): DebateMessage['observerRole'] {
  return typeof raw === 'string' && OBSERVER_ROLES.has(raw as DebateMessage['observerRole'])
    ? (raw as DebateMessage['observerRole'])
    : 'skeptic'
}

function resolveRound(raw: unknown): DebateMessage['round'] {
  if (raw === 2) return 2
  if (raw === 3) return 3
  return 1
}

/** 校验并归一化 `createdAt`：非法或缺失时间回退到当前时刻，避免下游 `Date.parse` 得到 NaN。 */
function resolveCreatedAt(raw?: string): string {
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw)
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString()
  }
  return new Date().toISOString()
}

export function debateSessionFromOutput(
  output: DebateOutput,
  input: {
    id: string
    clusterId: string
    modelUsed: string
    durationMs?: number
    createdAt?: string
    isDemo?: boolean
  },
): DebateSession {
  const createdAt = resolveCreatedAt(input.createdAt)
  const createdAtMs = Date.parse(createdAt)

  return {
    id: input.id,
    clusterId: input.clusterId,
    modelUsed: input.modelUsed,
    durationMs: input.durationMs ?? 0,
    createdAt,
    isDemo: input.isDemo ?? false,
    messages: output.messages.map((message, index) => {
      const observerRole = resolveObserverRole(message.observerRole)
      return {
        ...message,
        id: `${input.id}-m${index + 1}`,
        observerRole,
        stanceSide: OBSERVER_ROLE_STANCE[observerRole],
        round: resolveRound(message.round),
      }
    }),
    verdict: {
      consensus: output.consensus,
      coreDivergences: output.coreDivergences,
      branches72h: output.branches72h,
    },
    suggestedCapsules: output.branches72h.map((branch) => ({
      claim: branch.outcomeSummary,
      dueAt: new Date(createdAtMs + 72 * 3_600_000).toISOString(),
      checkCriteria: branch.triggerSignal,
    })),
  }
}

export function debateSessionFromResult(result: BackendDebateResult): DebateSession | null {
  if (!result.ok || !result.output || !result.clusterId) return null
  return debateSessionFromOutput(result.output, {
    id: result.runId ?? `debate-${Date.now()}`,
    clusterId: result.clusterId,
    modelUsed: result.modelUsed ?? tr('common.localModel'),
    durationMs: result.durationMs,
    isDemo: false,
  })
}

/** 按专题增量合并运行历史：只替换该专题记录并按时间倒序，绝不吞掉其它专题结果。 */
export function mergeDebateRunsForTopic(
  current: BackendDebateRun[],
  topicId: string,
  runs: BackendDebateRun[],
): BackendDebateRun[] {
  const others = current.filter((run) => run.topicId !== topicId)
  return [...runs, ...others].sort(
    (a, b) => (Date.parse(b.startedAt) || 0) - (Date.parse(a.startedAt) || 0),
  )
}

export function debateSessionFromRun(run: BackendDebateRun): DebateSession | null {
  if (run.status !== 'completed' || !run.output) return null
  return debateSessionFromOutput(run.output, {
    id: run.id,
    clusterId: run.topicId,
    modelUsed: run.model,
    durationMs: run.durationMs,
    createdAt: run.completedAt ?? run.startedAt,
    isDemo: false,
  })
}
