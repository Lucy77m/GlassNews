import type { SwarmCohortSnapshot, SwarmSimulation } from '@/contracts/glassnews'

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

export function computeForkedSwarm(
  simulation: SwarmSimulation,
  activeVariableIds: string[],
  customNote?: string | string[],
): {
  forkedTimeline: SwarmCohortSnapshot[]
  executiveBrief: string
} {
  const activeVars = simulation.variables.filter((v) => activeVariableIds.includes(v.id))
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
    ...notes.map(note => `突发事件：${note}`),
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
            ? `受「${labelsSummary[0].slice(0, 14)}」牵引，关注点提前收敛`
            : cohort.dominantNarrative,
      }
    })

    const forkedPosts = snapshot.syntheticPosts.map((post, pIdx) => ({
      ...post,
      id: `${post.id}-fork`,
      content:
        pIdx === 0 && snapshot.stepHour >= 6
          ? `【条件推演 · +${snapshot.stepHour} 小时】在「${labelsSummary[0] ?? '新条件'}」触发后，我所在群体的核心判断明显转向${sentimentBias >= 0 ? '收敛确认' : '审慎收缩'}。`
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
      ? '加速收敛并抬升正向预期'
      : sentimentBias <= -0.08
        ? '分化加剧并触发警惕性下修'
        : '呈现多空拉锯并延长观望窗口'

  const executiveBrief = `条件推演小结（已启用 ${labelsSummary.length} 项假设条件：${labelsSummary.join('；')}）：群体整体情绪在 +24 小时后${directionDesc}，讨论焦点进一步向核心群体集中。`

  return { forkedTimeline, executiveBrief }
}
