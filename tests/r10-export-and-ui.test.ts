import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildReviewMarkdown } from '../src/lib/export-markdown'
import { buildSwarmDigest } from '../src/lib/swarm-engine'
import type { TopicCluster } from '../src/contracts/glassnews'

const ROOT = resolve(__dirname, '..')
const SWARM_DIR = join(ROOT, 'src', 'views', 'swarm')

function readSwarmDir(): Array<{ name: string; code: string; lines: number }> {
  return readdirSync(SWARM_DIR)
    .filter((entry) => statSync(join(SWARM_DIR, entry)).isFile())
    .map((entry) => {
      const code = readFileSync(join(SWARM_DIR, entry), 'utf8')
      return { name: entry, code, lines: code.split('\n').length }
    })
}

const CLUSTER: TopicCluster = {
  id: 'topic-swarm',
  headline: '开源推理框架并发压测引发争议',
  neutralSummary: '社区围绕尾延迟与成本说法出现分歧。',
  tags: [],
  heatIndex: 80,
  temperatureGapScore: 30,
  temperatureGapLabel: '中外关注点不同',
  sparkline24h: [],
  cnStances: [],
  enStances: [],
  sources: [
    {
      id: 'src-1',
      platform: 'zhihu',
      region: 'cn',
      title: '国内开发者实测',
      excerpt: '实测摘要',
      url: 'https://example.org/1',
      publishedAt: '2026-12-14T10:00:00.000Z',
      engagementScore: 90,
      sentiment: 'mixed',
    },
  ],
  hasDebate: false,
  hasSwarm: true,
  updatedAt: '2026-12-14T12:00:00.000Z',
}

describe('R10 Wave 4 · 推演界面守卫', () => {
  it('keeps SwarmView within the 380-line budget and splits responsibilities', () => {
    const files = readSwarmDir()
    const view = files.find((file) => file.name === 'SwarmView.tsx')
    expect(view).toBeDefined()
    expect(view!.lines).toBeLessThanOrEqual(380)
    for (const required of [
      'SwarmHeaderBar.tsx',
      'SwarmEmptyState.tsx',
      'SwarmKpiStrip.tsx',
      'SwarmRail.tsx',
    ]) {
      expect(files.some((file) => file.name === required)).toBe(true)
    }
  })

  it('never mounts the cursor-light WebGL controls inside the swarm views', () => {
    for (const file of readSwarmDir()) {
      expect(file.code).not.toContain('liquid-glass/controls/Checkbox')
      expect(file.code).not.toContain('liquid-glass/controls/RangeSlider')
      expect(file.code).not.toContain('RangeSlider')
      expect(file.code).not.toContain('dangerouslySetInnerHTML')
    }
    const rail = readSwarmDir().find((file) => file.name === 'SwarmRail.tsx')
    // 语义化纯 CSS 勾选框：只用原生 input，不引入任何玻璃控件
    expect(rail!.code).toContain('type="checkbox"')
    const bar = readSwarmDir().find((file) => file.name === 'SwarmTimelineBar.tsx')
    expect(bar!.code).toContain('type="range"')
  })

  it('disables cursor light on the slide-to-confirm control', () => {
    const bar = readSwarmDir().find((file) => file.name === 'SwarmTimelineBar.tsx')
    expect(bar!.code).toContain('cursorLight={false}')
    expect(bar!.code).toContain('hint={false}')
  })

  it('keeps the synthetic-simulation disclosure in the view and the interview drawer', () => {
    const view = readSwarmDir().find((file) => file.name === 'SwarmView.tsx')
    const drawer = readFileSync(join(ROOT, 'src/components/drawers/InterviewDrawer.tsx'), 'utf8')
    expect(view!.code).toContain("t('aiDesk.simulationDeductionUnrealSpeech')")
    expect(drawer).toContain("t('modals.simulatedDeductionNotRealSpeech')")
    // 访谈必须走主进程真实模型与引用校验，不允许再返回本地固定话术
    expect(drawer).toContain("getPlatformAdapter().swarm.ask")
    expect(drawer).not.toContain('模拟演示助手')
    expect(drawer).toContain("t('modals.clearAndAskAgain')")
  })

  it('never renders a fake refresh or demo-only banner in the swarm tabs', () => {
    for (const file of readSwarmDir()) {
      expect(file.code).not.toContain('未调用模型')
      expect(file.code).not.toContain('模拟拉取更新')
      expect(file.code).not.toContain('演示参数')
    }
  })

  it('wires timeline step settings, dynamic ticks and real-prediction-only capsule saves', () => {
    const files = new Map(readSwarmDir().map((file) => [file.name, file.code]))
    const view = files.get('SwarmView.tsx')!
    const strip = files.get('SwarmActionStrip.tsx') ?? ''
    const swarmCode = `${view}\n${strip}`
    expect(view).toContain('playbackStep')
    expect(view).toContain('useSwarmViewControls')
    expect(swarmCode).toContain('SWARM_DEPTH_ANCHORS')
    expect(view).not.toContain('const TICKS')
    expect(view).not.toContain('群体情绪将沿当前轨迹继续演化。')
    expect(swarmCode).toContain('buildSwarmCapsulePayload')
    const band = files.get('CohortShiftBand.tsx')!
    expect(band).not.toContain('5 个群体占比分布条')
    expect(band).toContain('snapshot.cohorts.length')
    const bar = files.get('SwarmTimelineBar.tsx')!
    expect(bar).toContain('predictionReady')
    expect(bar).toContain('predictionSaved')
    const rail = files.get('SwarmRail.tsx')!
    expect(rail).toContain('run.fork')
    const router = readFileSync(join(ROOT, 'src/app/components/ActiveViewRouter.tsx'), 'utf8')
    expect(router).toContain('settings.reading.swarmStepHour')
    const runner = readFileSync(join(ROOT, 'src/app/hooks/useSwarmRunner.ts'), 'utf8')
    expect(runner).toContain('getRun(')
    const handlers = readFileSync(join(ROOT, 'src/app/hooks/useWorkspaceHandlers.ts'), 'utf8')
    expect(handlers).not.toContain('趋势推演当前处于冻结状态')
    expect(handlers).toContain("t('common.thisPredictionIsAlreadyIn')")
  })
})

describe('R10 Wave 3 · 推演摘要导出', () => {
  const doc = {
    seed: {
      cohorts: [
        { id: 'c1', name: '工程内核派', regionFocus: 'cn' as const, sharePercent: 30, avgSentiment: -0.1, dominantNarrative: '先看并发尾延迟' },
        { id: 'c2', name: '海外评测社区', regionFocus: 'en' as const, sharePercent: 25, avgSentiment: 0.05, dominantNarrative: '复算账单' },
      ],
      variables: [{ id: 'v1', label: '团队开源压测脚本', isPreset: true, active: false }],
      anchorSummary: '起点观望',
      anchorPolarization: 44,
      bilingual: { hasBoth: true, cnAvg: -0.1, enAvg: 0.05, gapScore: 15 },
      debateSeed: { coreDivergences: ['成本下降是否可持续'], triggerSignals: ['出现独立复算帖'] },
    },
    anchors: [0, 12, 24],
    timeline: [
      {
        stepHour: 0,
        cohorts: [],
        syntheticPosts: [],
      },
      {
        stepHour: 24,
        cohorts: [
          { id: 'c1', name: '工程内核派', regionFocus: 'cn' as const, sharePercent: 55, avgSentiment: 0.2, dominantNarrative: '转向确认', x: 1, y: 2 },
          { id: 'c2', name: '海外评测社区', regionFocus: 'en' as const, sharePercent: 45, avgSentiment: -0.05, dominantNarrative: '仍要求复算', x: 3, y: 4 },
        ],
        syntheticPosts: [],
      },
    ],
    steps: [
      { stepHour: 0, polarization: 44, maxDivergence: '起点观望', summary: '起点观望' },
      { stepHour: 24, polarization: 58, maxDivergence: '是否采信第三方复算', summary: '+24h 极化上升' },
    ],
    brief: '主导群体转为工程内核派，但海外仍要求独立复算。',
    predictions: [
      { claim: '48 小时内出现独立复算', checkCriteria: '出现 ≥1 篇第三方复算', confidence: '中' },
    ],
  }

  it('builds a digest from a completed run doc', () => {
    const digest = buildSwarmDigest({
      id: 'run-1',
      model: 'qwen4',
      depth: 'standard',
      startedAt: '2026-12-15T00:00:00.000Z',
      tokensUsed: 1200,
      usageEstimated: false,
      parentRunId: 'run-0',
      shockHour: 12,
      activeVariableIds: ['v1'],
      doc,
    })
    expect(digest).not.toBeNull()
    expect(digest!.depthLabel).toBe('标准 · 5 个锚点')
    expect(digest!.cohorts).toHaveLength(2)
    expect(digest!.steps).toHaveLength(2)
    expect(digest!.fork).toEqual({
      parentRunId: 'run-0',
      shockHour: 12,
      conditions: ['团队开源压测脚本'],
    })
  })

  it('appends the swarm summary section to the review markdown', () => {
    const digest = buildSwarmDigest({
      id: 'run-1',
      model: 'qwen4',
      depth: 'quick',
      startedAt: '2026-12-15T00:00:00.000Z',
      tokensUsed: 800,
      usageEstimated: true,
      doc,
    })!
    const markdown = buildReviewMarkdown(CLUSTER, undefined, {
      includeSourceFooter: true,
      swarm: digest,
      includeSwarm: true,
    })
    expect(markdown).toContain('## 趋势推演摘要')
    expect(markdown).toContain('### 群体演化（终态）')
    expect(markdown).toContain('### 关键拐点与时间步')
    expect(markdown).toContain('### 可核验预测')
    expect(markdown).toContain('| 工程内核派 | cn | 55.0% |')
    expect(markdown).toContain('48 小时内出现独立复算')
    expect(markdown).toContain('模拟推演 · 非真实发言')
    expect(markdown).toContain('含字符估算')

    const withoutSwarm = buildReviewMarkdown(CLUSTER, undefined, {
      swarm: digest,
      includeSwarm: false,
    })
    expect(withoutSwarm).not.toContain('## 趋势推演摘要')
  })

  it('omits the swarm section when there is no digest at all', () => {
    const markdown = buildReviewMarkdown(CLUSTER, undefined, { swarm: null })
    expect(markdown).not.toContain('## 趋势推演摘要')
    expect(markdown).toContain('## 多方研判结论')
  })
})
