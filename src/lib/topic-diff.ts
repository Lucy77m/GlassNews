import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { TopicChange, TopicSnapshot, TopicSnapshotTrigger, TopicTracking, WorkspaceV1 } from '@/contracts/workspace'
import { tr } from '@/i18n/runtime'

function average(values: number[]): number {
  return values.length ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(4)) : 0
}

function direction(delta: number): 'up' | 'down' | 'stable' {
  return delta > 0 ? 'up' : delta < 0 ? 'down' : 'stable'
}

function snapshotId(topicId: string, trigger: TopicSnapshotTrigger, createdAt: string): string {
  return `snapshot-${topicId}-${trigger}-${createdAt}`
}

function changeId(fromId: string, toId: string, kind: TopicChange['kind']): string {
  return `change-${fromId}-${toId}-${kind}`
}

function sourceIds(cluster: TopicCluster): string[] {
  return cluster.sources.map((source) => source.id)
}

function makeSource(
  cluster: TopicCluster,
  step: number,
  createdAt: string,
  id: string,
): SourceItem {
  const isEnglish = step % 2 === 0
  return {
    id,
    platform: isEnglish ? 'rss' : 'manual',
    region: isEnglish ? 'en' : 'cn',
    title: tr('common.addFollowUpSignal', { headline: cluster.headline, step }),
    excerpt: tr('common.demoRefreshRecordUsedTo'),
    url: `https://example.com/glassnews/demo/${cluster.id}/${step}`,
    publishedAt: createdAt,
    capturedAt: createdAt,
    engagementScore: 40 + ((step * 17) % 45),
    sentiment: step % 3 === 0 ? 'mixed' : step % 2 === 0 ? 'positive' : 'neutral',
  }
}

export function buildTopicSnapshot(
  cluster: TopicCluster,
  trigger: TopicSnapshotTrigger,
  createdAt: string,
  debateVerdictHash?: string,
): TopicSnapshot {
  const cnSentimentAvg = average(cluster.cnStances.map((stance) => stance.sentimentScore))
  const enSentimentAvg = average(cluster.enStances.map((stance) => stance.sentimentScore))
  const dominantNarrative =
    cluster.temperatureGapLabel || cluster.cnStances[0]?.stanceSummary || cluster.enStances[0]?.stanceSummary || tr('common.noClearNarrativeYet')

  return {
    id: snapshotId(cluster.id, trigger, createdAt),
    topicId: cluster.id,
    version: 1,
    trigger,
    createdAt,
    heatIndex: cluster.heatIndex,
    temperatureGapScore: cluster.temperatureGapScore,
    cnSentimentAvg,
    enSentimentAvg,
    sourceIds: sourceIds(cluster),
    dominantNarrative,
    debateVerdictHash,
  }
}

function appendChange(
  changes: TopicChange[],
  prev: TopicSnapshot,
  next: TopicSnapshot,
  kind: TopicChange['kind'],
  summary: string,
  values: Pick<TopicChange, 'beforeValue' | 'afterValue' | 'magnitude' | 'direction' | 'sourceIds' | 'evidenceQuality'>,
): void {
  changes.push({
    id: changeId(prev.id, next.id, kind),
    topicId: next.topicId,
    fromSnapshotId: prev.id,
    toSnapshotId: next.id,
    kind,
    summary,
    createdAt: next.createdAt,
    ...values,
  })
}

export function computeTopicDiff(
  prev: TopicSnapshot,
  next: TopicSnapshot,
  clusterSources: SourceItem[] = [],
): TopicChange[] {
  const previousIds = new Set(prev.sourceIds)
  const currentIds = new Set(next.sourceIds)
  const addedIds = next.sourceIds.filter((id) => !previousIds.has(id))
  const removedIds = prev.sourceIds.filter((id) => !currentIds.has(id))
  const changes: TopicChange[] = []

  if (addedIds.length) {
    appendChange(changes, prev, next, 'new_sources', tr('common.addNewSources', { length: addedIds.length }), {
      beforeValue: tr('common.items', { length: prev.sourceIds.length }),
      afterValue: tr('common.items', { length: next.sourceIds.length }),
      magnitude: addedIds.length,
      direction: 'up',
      sourceIds: addedIds,
      evidenceQuality: 'anchored',
    })
  }
  if (removedIds.length) {
    appendChange(changes, prev, next, 'source_removed', tr('common.removeSources', { length: removedIds.length }), {
      beforeValue: tr('common.items', { length: prev.sourceIds.length }),
      afterValue: tr('common.items', { length: next.sourceIds.length }),
      magnitude: removedIds.length,
      direction: 'down',
      sourceIds: removedIds,
      evidenceQuality: 'anchored',
    })
  }

  const heatDelta = next.heatIndex - prev.heatIndex
  if (Math.abs(heatDelta) >= 3) {
    appendChange(changes, prev, next, 'volume_shift', tr('common.popularityPoints', { v0: heatDelta > 0 ? tr('common.rise') : tr('common.decline'), v1: Math.abs(heatDelta) }), {
      beforeValue: `${prev.heatIndex}`, afterValue: `${next.heatIndex}`, magnitude: Math.abs(heatDelta),
      direction: direction(heatDelta), sourceIds: addedIds, evidenceQuality: addedIds.length ? 'anchored' : 'insufficient',
    })
  }

  const gapDelta = next.temperatureGapScore - prev.temperatureGapScore
  if (Math.abs(gapDelta) >= 4) {
    appendChange(changes, prev, next, 'temperature_shift', tr('common.temperatureDifferencePoint', { v0: gapDelta > 0 ? tr('common.expand') : tr('common.narrow'), v1: Math.abs(gapDelta) }), {
      beforeValue: `${prev.temperatureGapScore}`, afterValue: `${next.temperatureGapScore}`, magnitude: Math.abs(gapDelta),
      direction: direction(gapDelta), sourceIds: addedIds, evidenceQuality: addedIds.length ? 'anchored' : 'insufficient',
    })
  }

  const cnDelta = next.cnSentimentAvg - prev.cnSentimentAvg
  const enDelta = next.enSentimentAvg - prev.enSentimentAvg
  if (Math.abs(cnDelta) >= 0.08 || Math.abs(enDelta) >= 0.08) {
    const strongest = Math.abs(cnDelta) >= Math.abs(enDelta) ? cnDelta : enDelta
    appendChange(changes, prev, next, 'sentiment_shift', tr('common.emotionalTendencies', { v0: strongest > 0 ? tr('common.gettingWarmer') : tr('common.weaken') }), {
      beforeValue: `${prev.cnSentimentAvg.toFixed(2)} / ${prev.enSentimentAvg.toFixed(2)}`,
      afterValue: `${next.cnSentimentAvg.toFixed(2)} / ${next.enSentimentAvg.toFixed(2)}`,
      magnitude: Number(Math.max(Math.abs(cnDelta), Math.abs(enDelta)).toFixed(4)),
      direction: direction(strongest), sourceIds: addedIds, evidenceQuality: addedIds.length ? 'anchored' : 'insufficient',
    })
  }

  if (prev.dominantNarrative !== next.dominantNarrative) {
    const sourceTitles = new Map(clusterSources.map((source) => [source.id, source.title]))
    const evidence = addedIds.map((id) => sourceTitles.get(id)).filter(Boolean).slice(0, 2)
    appendChange(
      changes,
      prev,
      next,
      'narrative_shift',
      addedIds.length ? tr('common.narrativeEmphasisChange', { v0: evidence.join('、') || next.dominantNarrative }) : tr('common.changeOfNarrativeFocusTo', { dominantNarrative: next.dominantNarrative }),
      {
        beforeValue: prev.dominantNarrative,
        afterValue: next.dominantNarrative,
        magnitude: 1,
        direction: 'reversed',
        sourceIds: addedIds,
        evidenceQuality: addedIds.length ? 'anchored' : 'insufficient',
      },
    )
  }

  return changes
}

function baselineCluster(cluster: TopicCluster, index: number, now: Date): TopicCluster {
  const sources = cluster.sources.slice(0, Math.max(1, cluster.sources.length - 1))
  return {
    ...cluster,
    sources,
    heatIndex: Math.max(0, cluster.heatIndex - (index + 1) * 2),
    temperatureGapScore: Math.max(0, cluster.temperatureGapScore - (index % 2 ? 4 : 5)),
    sparkline24h: cluster.sparkline24h.map((value, position) => Math.max(0, value - (position === cluster.sparkline24h.length - 1 ? 3 : 1))),
    updatedAt: new Date(now.getTime() - (index + 1) * 3_600_000).toISOString(),
  }
}

export function createSeedBaselines(clusters: TopicCluster[], now = new Date()): Pick<WorkspaceV1, 'trackings' | 'snapshots' | 'changes'> {
  const trackings: Record<string, TopicTracking> = {}
  const snapshots: TopicSnapshot[] = []
  const changes: TopicChange[] = []

  clusters.forEach((cluster, index) => {
    const createdAt = now.toISOString()
    const baseline = buildTopicSnapshot(baselineCluster(cluster, index, now), 'seed', new Date(now.getTime() - 3_600_000).toISOString())
    const current = buildTopicSnapshot(cluster, 'seed', createdAt)
    snapshots.push(baseline, current)
    changes.push(...computeTopicDiff(baseline, current, cluster.sources))
    trackings[cluster.id] = {
      topicId: cluster.id,
      status: cluster.id === 'cluster-open-model' || cluster.id === 'cluster-supply-chain' ? 'watching' : 'untracked',
      pinned: cluster.id === 'cluster-open-model',
      createdAt,
      lastChangedAt: changes.some((change) => change.topicId === cluster.id) ? createdAt : undefined,
    }
  })

  return { trackings, snapshots, changes }
}

export function applyDemoRefreshStep(cluster: TopicCluster, nextStep: number): TopicCluster {
  const safeStep = Math.max(1, Math.floor(nextStep))
  const maxSourceNumber = cluster.sources.reduce((max, source) => {
    const match = source.id.match(/^S(\d+)$/)
    return match ? Math.max(max, Number(match[1])) : max
  }, 0)
  const createdAt = new Date(Date.parse(cluster.updatedAt) + safeStep * 60_000).toISOString()
  const newSource = makeSource(cluster, safeStep, createdAt, `S${maxSourceNumber + 1}`)
  const gapDelta = safeStep % 2 === 0 ? 5 : -5
  const sparkline = [...cluster.sparkline24h]
  if (sparkline.length) sparkline[sparkline.length - 1] = Math.min(99, Math.max(0, (sparkline[sparkline.length - 1] ?? 0) + 3 + (safeStep % 3)))
  return {
    ...cluster,
    sources: [...cluster.sources, newSource],
    heatIndex: Math.min(99, cluster.heatIndex + 3 + (safeStep % 3)),
    temperatureGapScore: Math.min(100, Math.max(0, cluster.temperatureGapScore + gapDelta)),
    temperatureGapLabel: safeStep % 2 === 0 ? tr('common.divergenceWidens', { temperatureGapLabel: cluster.temperatureGapLabel }) : tr('common.newDivergenceOccurs', { temperatureGapLabel: cluster.temperatureGapLabel }),
    sparkline24h: sparkline,
    updatedAt: createdAt,
  }
}