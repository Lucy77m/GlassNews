import { describe, expect, it } from 'vitest'
import { capsules } from '@/data/mock/capsules'
import { clusters } from '@/data/mock/clusters'
import {
  applyDemoRefreshStep,
  buildTopicSnapshot,
  computeTopicDiff,
} from '@/lib/topic-diff'
import {
  applyTopicDemoRefresh,
  captureMaterialToWorkspace,
  markAllTopicChangesRead,
  markSingleChangeRead,
  saveManualTopicSnapshot,
  setTopicTrackingStatus,
  toggleTopicPinnedState,
} from '@/lib/workspace-actions'
import {
  createWorkspaceFromSeeds,
  getEffectiveClusters,
  getTotalUnreadWatchingChanges,
  getUnreadChangeCountForTopic,
  sanitizeWorkspace,
} from '@/lib/workspace-store'

describe('工作台议题追踪与变化引擎', () => {
  const now = new Date('2026-12-13T03:00:00.000Z')

  it('creates deterministic snapshots and changes', () => {
    const cluster = clusters[0]
    const first = buildTopicSnapshot(cluster, 'seed', now.toISOString())
    const refreshed = applyDemoRefreshStep(cluster, 1)
    const second = buildTopicSnapshot(refreshed, 'demo_refresh', now.toISOString())
    expect(computeTopicDiff(first, second, refreshed.sources).map((change) => change.kind)).toEqual([
      'new_sources',
      'volume_shift',
      'temperature_shift',
      'narrative_shift',
    ])
    expect(computeTopicDiff(first, second, refreshed.sources)).toEqual(
      computeTopicDiff(first, second, refreshed.sources),
    )
  })

  it('marks narrative changes without new sources as needing verification', () => {
    const cluster = clusters[0]
    const first = buildTopicSnapshot(cluster, 'seed', now.toISOString())
    const second = { ...first, id: 'next', dominantNarrative: '新的叙事重点' }
    const changes = computeTopicDiff(first, second, cluster.sources)
    expect(changes[0]?.evidenceQuality).toBe('insufficient')
    expect(changes[0]?.summary).toContain('待核实')
  })

  it('seeds tracking, unread changes, and resumes expired pauses', () => {
    const seeded = createWorkspaceFromSeeds(clusters, capsules, now)
    expect(seeded.trackings['cluster-open-model']?.status).toBe('watching')
    expect(getUnreadChangeCountForTopic(seeded, 'cluster-open-model')).toBeGreaterThan(0)
    const paused = {
      ...seeded,
      trackings: {
        ...seeded.trackings,
        'cluster-open-model': {
          ...seeded.trackings['cluster-open-model'],
          status: 'paused',
          mutedUntil: '2026-12-12T00:00:00.000Z',
        },
      },
    }
    const clean = sanitizeWorkspace(paused, clusters, capsules, now)
    expect(clean.trackings['cluster-open-model']?.status).toBe('watching')
    expect(clean.trackings['cluster-open-model']?.mutedUntil).toBeUndefined()
  })

  it('preserves intentional empty workspaces and rejects damaged records', () => {
    const empty = createWorkspaceFromSeeds([], [], now)
    const clean = sanitizeWorkspace(empty, clusters, capsules, now)
    expect(clean.trackings).toEqual({})
    expect(clean.capsules).toEqual([])
    expect(() => sanitizeWorkspace({ ...empty, trackings: { broken: null } })).toThrow('结构损坏')
    expect(() => sanitizeWorkspace({ ...empty, customClusters: [{ id: 'broken' }] })).toThrow('结构损坏')
  })

  it('handles lifecycle status transitions, pinning, snapshots, and read counts', () => {
    let ws = createWorkspaceFromSeeds(clusters, capsules, now)
    const targetId = clusters[0].id
    const firstChange = ws.changes.find((c) => c.topicId === targetId)
    expect(firstChange).toBeDefined()

    // Pause clears unread count from watching badge until resumed
    ws = setTopicTrackingStatus(ws, targetId, 'paused', { pauseDays: 3 }, now)
    expect(ws.trackings[targetId]?.status).toBe('paused')
    expect(ws.trackings[targetId]?.mutedUntil).toBeDefined()
    expect(getUnreadChangeCountForTopic(ws, targetId, now)).toBe(0)

    ws = setTopicTrackingStatus(ws, targetId, 'watching', undefined, now)
    expect(ws.trackings[targetId]?.status).toBe('watching')
    expect(getUnreadChangeCountForTopic(ws, targetId, now)).toBeGreaterThan(0)

    // Pinning an untracked topic promotes it to watching
    const untrackedId = clusters[2].id
    ws = toggleTopicPinnedState(ws, untrackedId, now)
    expect(ws.trackings[untrackedId]?.pinned).toBe(true)
    expect(ws.trackings[untrackedId]?.status).toBe('watching')

    // Demo refresh creates incremental source & diff changes; manual snapshot adds checkpoint
    const beforeTotalUnread = getTotalUnreadWatchingChanges(ws, now)
    const refreshed = applyTopicDemoRefresh(ws, getEffectiveClusters(ws, clusters)[0], now)
    ws = refreshed.workspace
    expect(refreshed.changeCount).toBeGreaterThan(0)
    expect(getTotalUnreadWatchingChanges(ws, now)).toBeGreaterThan(beforeTotalUnread)

    const manual = saveManualTopicSnapshot(ws, getEffectiveClusters(ws, clusters)[0], now)
    ws = manual.workspace
    expect(manual.changeCount).toBe(0)

    if (firstChange) {
      ws = markSingleChangeRead(ws, firstChange.id, now)
      expect(ws.changes.find((c) => c.id === firstChange.id)?.readAt).toBe(now.toISOString())
    }
    ws = markAllTopicChangesRead(ws, targetId, now)
    expect(getUnreadChangeCountForTopic(ws, targetId, now)).toBe(0)
    expect(ws.trackings[targetId]?.lastSeenAt).toBe(now.toISOString())
  })

  it('captures raw material into existing cluster or creates a new local topic', () => {
    let ws = createWorkspaceFromSeeds(clusters, capsules, now)

    const existingRes = captureMaterialToWorkspace(
      ws,
      clusters,
      {
        action: 'save',
        targetMode: 'existing',
        clusterId: clusters[0].id,
        rawInput: 'https://example.com/benchmark/concurrency\n社区实测补充说明：并发吞吐提升明显',
      },
      now,
    )
    ws = existingRes.workspace
    expect(existingRes.createdNewTopic).toBe(false)
    expect(ws.appendedSourcesByCluster[clusters[0].id]).toHaveLength(1)
    expect(ws.appendedSourcesByCluster[clusters[0].id][0].url).toBe(
      'https://example.com/benchmark/concurrency',
    )

    const newTopicRes = captureMaterialToWorkspace(
      ws,
      clusters,
      {
        action: 'debate',
        targetMode: 'new',
        newTopicHeadline: '桌面端本地知识库索引速度测试',
        domainTheme: 'governance',
        rawInput: '整理实测数据与不同本地嵌入方案的内存占用对照',
      },
      new Date(now.getTime() + 60_000),
    )
    ws = newTopicRes.workspace
    expect(newTopicRes.createdNewTopic).toBe(true)
    expect(ws.customClusters).toHaveLength(1)
    expect(ws.customClusters[0].headline).toBe('桌面端本地知识库索引速度测试')
    expect(ws.trackings[newTopicRes.targetClusterId]?.status).toBe('watching')
    expect(getEffectiveClusters(ws, clusters).some((c) => c.id === newTopicRes.targetClusterId)).toBe(
      true,
    )
  })
})
