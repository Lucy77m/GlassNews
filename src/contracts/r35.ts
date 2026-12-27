import type { AutomationRuleActions, AutomationRuleConditions } from './automation'

export const BACKTEST_DAYS = [1, 7, 30] as const
export type BacktestDays = (typeof BACKTEST_DAYS)[number]
/** 命中比例超过它时提示「太宽」。 */
export const BACKTEST_BROAD_RATIO = 0.4

export type BacktestConditionKind = 'keywords' | 'platforms' | 'categories' | 'heat' | 'platformCount' | 'tempGap' | 'lifecycle'

export interface RuleBacktestInput {
  /** 正在编辑的规则；与它自己的已保存版本不计重叠。 */
  ruleId?: string
  conditions: AutomationRuleConditions
  actions: Pick<AutomationRuleActions, 'mute'>
  days: BacktestDays
}

export interface RuleBacktestSample {
  id: string
  headline: string
  updatedAt: string
  /** 实际满足的条件；关键词给出命中的词。 */
  hits: { kind: BacktestConditionKind; words?: string[] }[]
}

export interface RuleBacktestResult {
  days: BacktestDays
  /** 时间范围内保留着的话题总数。 */
  total: number
  matched: number
  /** 静音规则会额外少看的条数，不含已被其他静音规则挡住的。 */
  newlyMuted?: number
  daily: { date: string; count: number }[]
  samples: RuleBacktestSample[]
  overlaps: { id: string; name: string; count: number }[]
  /** 只有最近保存值、无法还原当时状态的条件。 */
  estimated: BacktestConditionKind[]
  /** 本机保留的最早一条；晚于起始日时说明范围内的旧数据已被清理或还没采集。 */
  oldestKept?: string
}

export type InterestStance = 'more' | 'less'

/** 用户明确点选的「想多看 / 少看」。不从阅读行为推断。 */
export interface InterestRule {
  kind: 'source' | 'entity' | 'keyword'
  /** 来源为稳定键（`adapter:` / `feed:`），其余为名称或词。 */
  value: string
  stance: InterestStance
  createdAt: string
  /** 来源的显示名。 */
  label?: string
  /** 从哪条新闻添加。 */
  origin?: string
}

export interface InterestImpact {
  days: BacktestDays
  total: number
  /** 与传入的偏好逐条对应的命中话题数。 */
  counts: number[]
}

export interface R35Bridge {
  backtestRule: (input: RuleBacktestInput) => Promise<RuleBacktestResult | null>
  /** 与试跑共用同一个只读通道。 */
  countInterests: (interests: readonly InterestRule[]) => Promise<InterestImpact | null>
}
