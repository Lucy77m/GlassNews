import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { clusters } from '@/data/mock/clusters'
import { capsules } from '@/data/mock/capsules'
import { resumeCapsule, snoozeCapsule } from '@/lib/review-queue'
import { applyCapsuleVerification } from '@/lib/workspace-filters'
import {
  createWorkspaceFromSeeds,
  getEffectiveClusters,
  getUnreadChangeCountForTopic,
} from '@/lib/workspace-store'
import {
  capturePredictionToWorkspace,
  captureSourceToWorkspace,
  markTopicChangesRead,
  refreshTopicDemo,
  toggleTopicPinned,
  toggleTopicTracking,
} from '@/mobile/lib/mobile-actions'

const ROOT_DIR = resolve(__dirname, '..')
const MOBILE_DIR = join(ROOT_DIR, 'src', 'mobile')

function collectMobileFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      results.push(...collectMobileFiles(full))
    } else if (/\.(ts|tsx|css)$/.test(entry)) {
      results.push(full)
    }
  }
  return results
}

describe('Mobile standalone boundary & P0 workbench actions', () => {
  it('resolves the dev entry script inside the Vite mobile root (no 404)', () => {
    const html = readFileSync(join(ROOT_DIR, 'mobile', 'index.html'), 'utf8')
    const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1])
    const entryScripts = scripts.filter((src) => !src.startsWith('/@'))
    expect(entryScripts).toContain('./main.tsx')
    // A relative path escaping the root (../src/...) resolves to /src/... under
    // root=mobile and falls back to index.html (text/html), breaking module load.
    expect(entryScripts.some((src) => src.startsWith('../'))).toBe(false)
    const shim = readFileSync(join(ROOT_DIR, 'mobile', 'main.tsx'), 'utf8')
    expect(shim).toContain("../src/mobile/main.tsx")
  })

  it('never imports liquid-glass or references window.glassNewsDesktop in src/mobile', () => {
    const files = collectMobileFiles(MOBILE_DIR)
    expect(files.length).toBeGreaterThan(0)

    const violations: string[] = []
    for (const file of files) {
      const content = readFileSync(file, 'utf8')
      if (content.includes('liquid-glass')) {
        violations.push(`${relative(ROOT_DIR, file)} -> liquid-glass`)
      }
      if (content.includes('glassNewsDesktop')) {
        violations.push(`${relative(ROOT_DIR, file)} -> glassNewsDesktop`)
      }
    }
    expect(violations).toEqual([])
  })

  it('supports tracking, pinning, demo refresh diffing, and mark-as-read', () => {
    const now = new Date('2026-12-13T04:00:00.000Z')
    let ws = createWorkspaceFromSeeds(clusters, capsules, now)
    const targetCluster = getEffectiveClusters(ws, clusters)[0]

    ws = toggleTopicTracking(ws, targetCluster.id, now)
    expect(ws.trackings[targetCluster.id]?.status).toBe('paused')
    ws = toggleTopicTracking(ws, targetCluster.id, now)
    expect(ws.trackings[targetCluster.id]?.status).toBe('watching')

    ws = toggleTopicPinned(ws, clusters[2].id, now)
    expect(ws.trackings[clusters[2].id]?.pinned).toBe(true)

    const unreadBeforeRead = getUnreadChangeCountForTopic(ws, targetCluster.id)
    expect(unreadBeforeRead).toBeGreaterThan(0)
    ws = markTopicChangesRead(ws, targetCluster.id, now)
    expect(getUnreadChangeCountForTopic(ws, targetCluster.id)).toBe(0)

    const refreshed = refreshTopicDemo(ws, targetCluster, new Date('2026-12-13T04:05:00.000Z'))
    expect(refreshed.demoRefreshStepByCluster[targetCluster.id]).toBe(1)
    expect(getUnreadChangeCountForTopic(refreshed, targetCluster.id)).toBeGreaterThan(0)
  })

  it('captures sources into existing or new topics and captures + verifies predictions', () => {
    const now = new Date('2026-12-13T04:00:00.000Z')
    let ws = createWorkspaceFromSeeds(clusters, capsules, now)

    const addedToExisting = captureSourceToWorkspace(
      ws,
      clusters,
      {
        clusterId: clusters[0].id,
        title: '实测补充：单卡延迟曲线更新',
        excerpt: '社区提交了补充压测数据。',
        url: 'https://example.com/mobile-source-1',
      },
      now,
    )
    ws = addedToExisting.workspace
    expect(ws.appendedSourcesByCluster[clusters[0].id]).toHaveLength(1)
    expect(getEffectiveClusters(ws, clusters)[0].sources.at(-1)?.title).toContain('单卡延迟曲线')

    const addedNewTopic = captureSourceToWorkspace(
      ws,
      clusters,
      {
        clusterId: '__new__',
        newTopicHeadline: '移动端本地模型推理功耗讨论',
        domainTheme: 'ai',
        title: '续航实测报告',
        excerpt: '对比持续输出时的温控策略。',
      },
      new Date('2026-12-13T04:02:00.000Z'),
    )
    ws = addedNewTopic.workspace
    expect(ws.customClusters).toHaveLength(1)
    expect(ws.trackings[addedNewTopic.targetClusterId]?.status).toBe('watching')

    const predRes = capturePredictionToWorkspace(
      ws,
      {
        clusterId: clusters[0].id,
        clusterHeadline: clusters[0].headline,
        claim: '72 小时内将发布配套复现脚本',
        checkCriteria: '查看官方仓库 release 记录',
        duePreset: '72h',
      },
      now,
    )
    ws = predRes.workspace
    expect(ws.capsules[0].id).toBe(predRes.capsule.id)
    expect(ws.capsules[0].status).toBe('pending')

    const snoozed = snoozeCapsule(ws.capsules[0], 2, now)
    expect(snoozed.snoozedUntil).toBeDefined()
    const resumed = resumeCapsule(snoozed)
    expect(resumed.snoozedUntil).toBeUndefined()

    const verified = applyCapsuleVerification(ws.capsules, predRes.capsule.id, {
      status: 'verified_true',
      verificationNote: '已发布完整复现脚本',
      evidenceUrls: ['https://example.com/release'],
    })
    expect(verified[0].status).toBe('verified_true')
    expect(verified[0].evidenceUrls).toEqual(['https://example.com/release'])
  })
})
