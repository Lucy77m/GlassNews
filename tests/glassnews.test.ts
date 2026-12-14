import { describe, expect, it } from 'vitest'
import { capsules, clusters, debates, getCluster, getDebate, getSwarm, swarms } from '@/data/mock'
import { computeRegionMetrics, getDomainTheme } from '@/lib/cluster-metrics'
import { buildCapsuleMarkdown, buildReviewMarkdown } from '@/lib/export-markdown'
import {
  computeAverageSentiment,
  computeForkedSwarm,
  resolveStepSnapshot,
} from '@/lib/swarm-engine'
import {
  applyCapsuleVerification,
  filterCapsulesByDomain,
  filterClustersByDomain,
} from '@/lib/workspace-filters'

describe('GlassNews broadsheet contract & simulation engine', () => {
  it('provides four cross-platform topic clusters with anchored sources', () => {
    expect(clusters).toHaveLength(4)
    expect(clusters.every((cluster) => cluster.hasDebate && cluster.hasSwarm)).toBe(true)
    expect(clusters.every((cluster) => cluster.sources.length >= 4)).toBe(true)
    expect(clusters.every((cluster) => cluster.sources.every((source) => /^S\d+$/.test(source.id)))).toBe(true)
    expect(clusters.every((cluster) => cluster.cnStances.length > 0 && cluster.enStances.length > 0)).toBe(true)
  })

  it('provides 4 independent debates with reply chains and same-cluster source citations', () => {
    expect(debates).toHaveLength(4)
    const debateIds = new Set(debates.map((d) => d.clusterId))
    expect(debateIds.size).toBe(4)

    for (const debate of debates) {
      const cluster = getCluster(debate.clusterId)
      const sourceIds = new Set(cluster.sources.map((source) => source.id))
      const msgIds = new Set(debate.messages.map((m) => m.id))
      expect(debate.messages).toHaveLength(5)
      expect(
        debate.messages.every((message) =>
          message.citedSourceIds.every((id) => sourceIds.has(id)),
        ),
      ).toBe(true)
      expect(
        debate.messages
          .filter((m) => m.round === 2 && m.replyToMessageId)
          .every((m) => msgIds.has(m.replyToMessageId!)),
      ).toBe(true)
    }
  })

  it('keeps 4 independent swarms with strict 100% cohort share sums and step resolution', () => {
    expect(swarms).toHaveLength(4)
    for (const swarm of swarms) {
      for (const snap of swarm.timeline) {
        const total = snap.cohorts.reduce((acc, c) => acc + c.sharePercent, 0)
        expect(Math.abs(total - 100)).toBeLessThan(0.11)
        expect(snap.syntheticPosts.every((p) => p.isSynthetic)).toBe(true)
      }
      // Intermediate hours (18h, 36h) must interpolate rather than fall back to T+0h
      const snap0 = resolveStepSnapshot(swarm.timeline, 0)
      const snap18 = resolveStepSnapshot(swarm.timeline, 18)
      const snap36 = resolveStepSnapshot(swarm.timeline, 36)
      expect(snap18.stepHour).toBe(18)
      expect(snap36.stepHour).toBe(36)
      const sum18 = snap18.cohorts.reduce((acc, c) => acc + c.sharePercent, 0)
      expect(Math.abs(sum18 - 100)).toBeLessThan(0.11)
      expect(snap18.cohorts[0].sharePercent).not.toBe(snap0.cohorts[0].sharePercent)
    }

    expect(getDebate('missing-id')).toBeUndefined()
    expect(getSwarm('missing-id')).toBeUndefined()
  })

  it('computes deterministic forked trajectories when What-If variables are active', () => {
    const swarm = swarms[0]
    const v1 = swarm.variables[0].id
    const forked = computeForkedSwarm(swarm, [v1], '追加公开全并发压测基准')
    expect(forked.forkedTimeline).toHaveLength(swarm.timeline.length)

    const base48 = resolveStepSnapshot(swarm.timeline, 48)
    const fork48 = resolveStepSnapshot(forked.forkedTimeline, 48)
    expect(computeAverageSentiment(fork48)).not.toBe(computeAverageSentiment(base48))
    const total = fork48.cohorts.reduce((acc, c) => acc + c.sharePercent, 0)
    expect(Math.abs(total - 100)).toBeLessThan(0.11)
    expect(forked.executiveBrief).toContain('条件推演小结')
  })

  it('renders Markdown for reviews and single forecast records', () => {
    const markdown = buildReviewMarkdown(clusters[0], debates[0])
    expect(markdown).toContain(`# ${clusters[0].headline}`)
    expect(markdown).toContain('## 多方研判结论')
    expect(markdown).toContain('## 参考信源')
    expect(markdown).toContain('[S1]')

    const capMd = buildCapsuleMarkdown(capsules[2])
    expect(capMd).toContain(capsules[2].claim)
    expect(capMd).toContain('预测记录')
    expect(capMd).toContain('符合预期')
    expect(capMd).toContain('到期时间')

    const unclearMd = buildCapsuleMarkdown({
      ...capsules[0],
      status: 'verified_unclear',
      verifiedAt: '2026-12-13T03:00:00.000Z',
      snoozedUntil: '2026-12-14T03:00:00.000Z',
    })
    expect(unclearMd).toContain('无法判断')
    expect(unclearMd).toContain('核验时间')
    expect(unclearMd).toContain('延后至')
  })

  it('ships 6 ledger capsules with models, scores and all supported statuses', () => {
    expect(capsules).toHaveLength(6)
    expect(new Set(capsules.map((capsule) => capsule.status))).toEqual(
      new Set(['pending', 'verified_true', 'verified_partial', 'verified_reversed']),
    )
    expect(
      capsules.every(
        (c) => typeof c.confidenceScore === 'number' && typeof c.modelUsed === 'string',
      ),
    ).toBe(true)
  })

  it('assigns domain themes and balanced 100%-sum CN/EN metrics per cluster', () => {
    const validThemes = new Set(['ai', 'finance', 'governance', 'creator'])
    for (const cluster of clusters) {
      expect(cluster.domainTheme && validThemes.has(cluster.domainTheme)).toBe(true)
      expect(getDomainTheme(cluster).id).toBe(cluster.domainTheme)
      const metrics = computeRegionMetrics(cluster)
      expect(metrics.cnSharePct).not.toBeNull()
      expect(metrics.enSharePct).not.toBeNull()
      expect(metrics.cnSharePct! + metrics.enSharePct!).toBe(100)
      expect(metrics.cnAvgSentiment).toBeGreaterThanOrEqual(-1)
      expect(metrics.cnAvgSentiment).toBeLessThanOrEqual(1)
      expect(metrics.enAvgSentiment).toBeGreaterThanOrEqual(-1)
      expect(metrics.enAvgSentiment).toBeLessThanOrEqual(1)
      expect(metrics.leadCnQuote?.text.length).toBeGreaterThan(0)
      expect(metrics.leadEnQuote?.text.length).toBeGreaterThan(0)
    }
  })

  it('filters clusters and ledger capsules globally by domain and updates verification state cleanly', () => {
    const aiClusters = filterClustersByDomain(clusters, 'ai')
    expect(aiClusters).toHaveLength(1)
    expect(aiClusters[0].id).toBe('cluster-open-model')

    const aiCapsules = filterCapsulesByDomain(capsules, clusters, 'ai')
    expect(aiCapsules.length).toBeGreaterThan(0)
    expect(aiCapsules.every((c) => c.clusterId === 'cluster-open-model')).toBe(true)

    const targetId = capsules[0].id
    const updated = applyCapsuleVerification(capsules, targetId, {
      status: 'verified_partial',
      verificationNote: '实测出现局部延迟抖动，仅部分命中。',
      evidenceUrls: ['https://example.com/evidence-1'],
      missedVariables: ['量化误差'],
    })
    const verified = updated.find((c) => c.id === targetId)
    expect(verified?.status).toBe('verified_partial')
    expect(verified?.snoozedUntil).toBeUndefined()
    expect(verified?.verificationNote).toContain('部分命中')
    expect(verified?.evidenceUrls).toEqual(['https://example.com/evidence-1'])
    expect(verified?.missedVariables).toEqual(['量化误差'])
  })
})
