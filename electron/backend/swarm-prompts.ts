import type { TopicCluster } from '../../src/contracts/glassnews'
import type { SwarmCohortSnapshot } from '../../src/contracts/glassnews'
import type { SwarmDepth, SwarmSeed } from '../../src/contracts/swarm'
import { buildEvidenceGuardrails, type PromptGuardrailOptions } from './prompt-guardrails'

const SOURCE_LIMIT: Record<SwarmDepth, number> = { quick: 8, standard: 10, deep: 12 }

const SEED_SCHEMA = `{
  "cohorts": [
    { "name": "群体中文名", "regionFocus": "cn|en|global", "sharePercent": 26.5, "avgSentiment": -0.08, "dominantNarrative": "该群体此刻的关注点", "rationale": "为何这样分布" }
  ],
  "polarization": 42,
  "anchorSummary": "+0h 的整体态势一句话",
  "variables": [
    { "label": "可能发生的具体变化", "impactSummary": "若发生，对群体分布的影响" }
  ],
  "posts": [
    { "personaName": "身份化昵称", "cohortName": "所属群体名", "content": "该群体 +0h 的一句典型发言" }
  ]
}`

const STEP_SCHEMA = `{
  "cohorts": [
    { "id": "c1", "sharePercent": 27.1, "avgSentiment": 0.12, "dominantNarrative": "本时刻该群体的关注点" }
  ],
  "polarization": 48,
  "maxDivergence": "当前最大分歧点",
  "summary": "本时间步的态势摘要",
  "posts": [
    { "personaName": "身份化昵称", "cohortId": "c1", "content": "该群体本时刻的一句典型发言" }
  ]
}`

const BRIEF_SCHEMA = `{
  "executiveSummary": "总评（含可核验的观察指标）",
  "predictions": [
    { "claim": "可被后续真实数据验证的判断", "checkCriteria": "核验标准", "confidence": "低|中低|中|中高" }
  ]
}`

const INTERVIEW_SCHEMA = `{
  "answer": "以该群体口吻给出的第一人称回答",
  "citedSourceIds": ["src-1"]
}`

function sourceBlock(cluster: TopicCluster, depth: SwarmDepth): string {
  return cluster.sources
    .slice(0, SOURCE_LIMIT[depth])
    .map((source) => `[${source.id}] ${source.title}\n${source.excerpt}\n${source.url}`)
    .join('\n\n')
}

function stanceDigest(cluster: TopicCluster): string {
  const line = (stances: TopicCluster['cnStances']) =>
    stances
      .slice(0, 4)
      .map(
        (stance) =>
          `- ${stance.sourceLabel ?? stance.platform}（情绪 ${stance.sentimentScore.toFixed(2)}，热度占比 ${stance.heatShare.toFixed(1)}%）：${stance.stanceSummary}`,
      )
      .join('\n')
  const cn = cluster.cnStances.length > 0 ? line(cluster.cnStances) : '- 暂无国内立场样本'
  const en = cluster.enStances.length > 0 ? line(cluster.enStances) : '- 暂无海外立场样本'
  return `国内立场：\n${cn}\n\n海外立场：\n${en}`
}

export function hasBilingualStances(cluster: TopicCluster): boolean {
  return cluster.cnStances.length > 0 && cluster.enStances.length > 0
}

export function buildSwarmSeedPrompt(input: {
  cluster: TopicCluster
  depth: SwarmDepth
  debateSeed?: { coreDivergences: string[]; triggerSignals: string[] }
  activeVariables: string[]
  notes: string[]
  guardrails?: PromptGuardrailOptions
}): string {
  const { cluster, depth, debateSeed, activeVariables, notes } = input
  const bilingual = hasBilingualStances(cluster)
  const debateBlock = debateSeed
    ? [
        '## 已有研判结论（同一议题，必须承接其分歧，不要重复论证）',
        ...debateSeed.coreDivergences.slice(0, 5).map((item) => `- 核心分歧：${item}`),
        ...debateSeed.triggerSignals.slice(0, 4).map((item) => `- 72 小时触发信号：${item}`),
        '',
      ].join('\n')
    : ''
  const conditionBlock = [
    activeVariables.length > 0 ? `- 已勾选假设条件：${activeVariables.join('、')}` : '',
    notes.length > 0 ? `- 用户补充的突发事件：${notes.join('、')}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  return [
    '你是 GlassNews 的群体动力学推演引擎。你只依据给定的真实信源与立场摘要建模，不得虚构信源之外的事实。',
    '所有发言都是模拟推演，不是真实用户发言。',
    '',
    '## 任务（Stage 1 · 群体建模 + +0h 锚点）',
    '1) 给出 5 个该议题专属的讨论群体画像（3–5 个亦可），占比合计 100%，情绪取值 -1..1。',
    bilingual
      ? '2) 本议题同时存在国内与海外立场，请让群体覆盖国内、海外与跨区三类，regionFocus 分别写作 cn / en / global。'
      : '2) 若议题主要发生在国内舆论场，regionFocus 统一写 cn；若主要发生在海外，统一写 en。',
    '3) 给出 3–4 条具体、可观测、彼此不重复的假设条件变量（variables）。',
    '4) 输出 +0h 锚点：polarization 为 0–100 的舆论极化度，anchorSummary 一句话概括。',
    '5) posts 输出 3–4 条 +0h 模拟发言，personaName 用身份化昵称，cohortName 必须属于上面给出的群体名。',
    '',
    '## 输出要求',
    '- 只输出单个 JSON 对象，不要 Markdown、不要代码块围栏、不要解释性前缀。',
    '- 顶层字段必须且只能为 cohorts、polarization、anchorSummary、variables、posts。',
    '',
    '## JSON Schema',
    SEED_SCHEMA,
    '',
    '## 约束',
    '- cohorts 至少 3 个，sharePercent 合计 100；avgSentiment 在 -1..1 之间。',
    '- 同一群体的 dominantNarrative 不超过 40 个汉字，必须写清具体争议点。',
    '- 严禁出现真实用户名、真实账号；发言一律是模拟推演的合成内容。',
    '',
    debateBlock,
    conditionBlock ? `## 本次推演的额外条件\n${conditionBlock}\n` : '',
    buildEvidenceGuardrails(input.guardrails ?? {}),
    `## 议题\n${cluster.headline}`,
    cluster.neutralSummary,
    '## 立场摘要',
    stanceDigest(cluster),
    '## 真实信源',
    sourceBlock(cluster, depth),
  ]
    .filter((part) => part !== '')
    .join('\n')
}

export function buildSwarmStepPrompt(input: {
  cluster: TopicCluster
  depth: SwarmDepth
  seed: SwarmSeed
  previous: SwarmCohortSnapshot
  stepHour: number
  polarization: number
  maxDivergence: string
  isFork: boolean
  activeVariables: string[]
  notes: string[]
}): string {
  const { cluster, depth, seed, previous, stepHour, polarization, maxDivergence, isFork } = input
  const previousState = previous.cohorts
    .map(
      (cohort) =>
        `- ${cohort.id} ${cohort.name}：占比 ${cohort.sharePercent.toFixed(1)}%，情绪 ${cohort.avgSentiment.toFixed(2)}，关注点「${cohort.dominantNarrative}」`,
    )
    .join('\n')
  const previousPosts = previous.syntheticPosts
    .slice(0, 3)
    .map((post) => `- ${post.cohortName} / ${post.personaName}：${post.content}`)
    .join('\n')
  const forkBlock = isFork
    ? [
        '## 反事实分叉条件（本次推演与基准趋势的分叉点）',
        ...input.activeVariables.map((item) => `- 假设条件：${item}`),
        ...input.notes.map((item) => `- 突发事件：${item}`),
        '请在演化中体现这些条件带来的路径偏移，并保持占比合计 100%。',
        '',
      ].join('\n')
    : ''

  return [
    '你是 GlassNews 的群体动力学推演引擎。这是递进式时间步演化，必须承接上一步的群体状态。',
    '',
    `## 任务（Stage 2 · 演化到 +${stepHour}h）`,
    `基于上一步（+${previous.stepHour}h）的群体状态、极化度、最大分歧与发言摘要，演化到 +${stepHour}h。`,
    '群体间会互相影响：出现回声室强化、跨群体说服或反作用传导，不要只做线性插值。',
    '- 每个群体情绪单步变化幅度不得超过 0.35，占比合计必须为 100%。',
    '- 群体不可改名：cohorts 的 id 必须与上一步完全一致。',
    '',
    '## 输出要求',
    '- 只输出单个 JSON 对象，不要 Markdown、不要代码块围栏。',
    '- 顶层字段必须且只能为 cohorts、polarization、maxDivergence、summary、posts。',
    '',
    '## JSON Schema',
    STEP_SCHEMA,
    '',
    '## 上一步群体状态',
    previousState,
    '',
    '## 上一步极化度与最大分歧',
    `- 极化度：${polarization}/100`,
    `- 最大分歧：${maxDivergence || '（暂无明显分歧）'}`,
    '',
    '## 上一步模拟发言摘要',
    previousPosts || '- （无）',
    '',
    forkBlock,
    '## 议题',
    cluster.headline,
    '## 真实信源（事实陈述必须与之一致）',
    sourceBlock(cluster, depth),
  ]
    .filter((part) => part !== '')
    .join('\n')
}

export function buildSwarmBriefPrompt(input: {
  cluster: TopicCluster
  seed: SwarmSeed
  timeline: SwarmCohortSnapshot[]
  steps: Array<{ stepHour: number; polarization: number; maxDivergence: string; summary: string }>
}): string {
  const { cluster, seed, timeline, steps } = input
  const first = timeline[0]
  const last = timeline[timeline.length - 1]
  const trajectory = timeline
    .map(
      (snapshot) =>
        `+${snapshot.stepHour}h：${snapshot.cohorts
          .map((cohort) => `${cohort.name} ${cohort.sharePercent.toFixed(1)}%/${cohort.avgSentiment.toFixed(2)}`)
          .join('，')}`,
    )
    .join('\n')
  return [
    '你是 GlassNews 的推演总评编辑。基于下面这次群体推演，写出可核验的总评与预测建议。',
    '',
    '## 任务（Stage 3 · 总评与可核验预测）',
    '1) executiveSummary：150–260 字总评，必须点明主导群体、最大风险与最值得盯的观察指标。',
    '2) predictions：2–3 条可被后续真实数据验证的判断，checkCriteria 必须写成可观测的量化或事件标准。',
    '',
    '## 输出要求',
    '- 只输出单个 JSON 对象，不要 Markdown、不要代码块围栏。',
    '- 顶层字段必须且只能为 executiveSummary、predictions。',
    '',
    '## JSON Schema',
    BRIEF_SCHEMA,
    '',
    '## 议题',
    cluster.headline,
    '',
    '## 群体底座',
    seed.cohorts.map((cohort) => `- ${cohort.name}（${cohort.regionFocus}）：${cohort.dominantNarrative}`).join('\n'),
    '',
    '## 演化轨迹',
    trajectory,
    '',
    '## 各时间步摘要',
    steps.map((step) => `- +${step.stepHour}h（极化 ${step.polarization}）：${step.summary}`).join('\n'),
    '',
    `起点 +${first?.stepHour ?? 0}h 到终点 +${last?.stepHour ?? 72}h 的变化必须与轨迹一致，不得引入新的事实。`,
  ]
    .filter((part) => part !== '')
    .join('\n')
}

export function buildSwarmInterviewPrompt(input: {
  cluster: TopicCluster
  cohortName: string
  cohortNarrative: string
  sharePercent: number
  avgSentiment: number
  stepHour: number
  question: string
  activeVariables: string[]
  summary: string
}): string {
  const allowedIds = input.cluster.sources.map((source) => source.id)
  return [
    '你是 GlassNews 的模拟群体访谈官。你要以指定群体的第一人称视角回答用户追问。',
    '回答是模拟推演内容，不是真实用户发言，也不代表任何真实个人。',
    '',
    '## 任务',
    `- 访谈对象群体：${input.cohortName}（+${input.stepHour}h 占比 ${input.sharePercent.toFixed(1)}%，平均情绪 ${input.avgSentiment.toFixed(2)}）`,
    `- 该群体当前关注点：${input.cohortNarrative}`,
    `- 当前态势：${input.summary || '（无摘要）'}`,
    input.activeVariables.length > 0
      ? `- 本次推演生效的假设条件：${input.activeVariables.join('、')}`
      : '- 本次推演为基准趋势，无额外假设条件',
    `- 用户追问：${input.question}`,
    '',
    '## 输出要求',
    '- 只输出单个 JSON 对象，不要 Markdown、不要代码块围栏。',
    '- 顶层字段必须且只能为 answer、citedSourceIds。',
    '',
    '## JSON Schema',
    INTERVIEW_SCHEMA,
    '',
    '## 引用规则',
    `- citedSourceIds 只能从这些 ID 中挑选：${allowedIds.join(', ')}`,
    '- 没有可引用信源时返回空数组，禁止编造 ID。',
    '',
    '## 可引用信源',
    sourceBlock(input.cluster, 'standard'),
    '',
    '## 议题',
    input.cluster.headline,
  ].join('\n')
}
