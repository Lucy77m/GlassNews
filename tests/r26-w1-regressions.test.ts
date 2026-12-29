import { DatabaseSync } from 'node:sqlite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { migrateDatabase } from '../electron/backend/database'
import { buildSourceQualityReport } from '../electron/backend/source-quality'
import { clustering as desktopXlingual, compareLanguages, XLINGUAL_LEXICON_SIZE } from '../electron/backend/clustering-xlingual'
import { CandidateIndex as DesktopCandidateIndex, computeTopicSimilarity } from '../electron/backend/clustering'
import { CandidateIndex as CoreCandidateIndex } from '../src/core/clustering'
import { SourceHealthCheckupPanel, useSourceHealth } from '@/components/settings/sections/sources/SourceHealthCheckupPanel'
import type { BackendSyncStatus, SourceAdapterStatus } from '@/contracts/backend'
import { cloneDefaultSettings } from '@/settings/defaults'
import { updateSettings, useDesktopSettings } from '@/settings/store'
import type { DesktopSettingsV1 } from '@/settings/schema'

const NOW = '2026-12-18T12:00:00.000Z'

function memoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  return db
}

function insertSource(db: DatabaseSync, id: string, platform: string, sourceLabel: string): void {
  db.prepare(`
    INSERT INTO sources (id, url, platform, region, title, excerpt, published_at, captured_at, sentiment, content_hash, raw_payload, source_label)
    VALUES (?, ?, ?, 'cn', 'fixture title', 'fixture excerpt', ?, ?, 'neutral', ?, '{}', ?)
  `).run(id, `https://example.test/${id}`, platform, NOW, NOW, `hash-${id}`, sourceLabel)
}

// The reader's yes in the confirm dialog; saying no is covered by tests/r30/source-health-checkup.test.ts.
vi.mock('@/lib/confirm-store', async (original) => ({ ...await original<object>(), requestConfirm: async () => true }))

describe('R26 W1 source-quality error_kind regression', () => {
  it('reads consecutive failures and error_kind from source_adapters_state and feeds', () => {
    const db = memoryDb()
    try {
      insertSource(db, 's-weibo', 'weibo', '微博')
      insertSource(db, 's-rss', 'rss', 'Example Feed')
      db.prepare(`
        INSERT INTO source_adapters_state (adapter_id, enabled, network_tier, consecutive_failures, error_kind)
        VALUES ('weibo', 1, 'cn-direct', 3, 'timeout')
      `).run()
      db.prepare(`
        INSERT INTO feeds (id, url, title, enabled, consecutive_failures, error_kind)
        VALUES ('feed-1', 'https://example.test/feed.xml', 'Example Feed', 1, 5, 'http_429')
      `).run()

      const report = buildSourceQualityReport(db, {}, { days: 30 }, new Date(NOW))
      const weibo = report.sources.find((item) => item.platform === 'weibo')
      const feed = report.sources.find((item) => item.platform === 'rss')
      expect(weibo?.consecutiveFailures).toBe(3)
      expect(weibo?.lastErrorKind).toBe('timeout')
      expect(feed?.consecutiveFailures).toBe(5)
      expect(feed?.lastErrorKind).toBe('http_429')
    } finally {
      db.close()
    }
  })
})

describe('R26 W1 SourceHealthCheckupPanel disableFailures regression', () => {
  function probeHealth(sources: DesktopSettingsV1['sources'], syncStatuses: BackendSyncStatus[]) {
    let api: ReturnType<typeof useSourceHealth> | undefined
    const toasts: string[] = []
    function Probe() {
      api = useSourceHealth({
        sources,
        adapterStatuses: [] as SourceAdapterStatus[],
        syncStatuses,
        onToast: (message: string) => { toasts.push(message) },
      })
      return null
    }
    renderToStaticMarkup(createElement(Probe))
    return { api: api!, toasts }
  }

  function readSettings(): DesktopSettingsV1 {
    let captured: DesktopSettingsV1 | undefined
    function Probe() {
      captured = useDesktopSettings().settings
      return null
    }
    renderToStaticMarkup(createElement(Probe))
    return captured!
  }

  it('mutes failed global presets only in global network mode without throwing on undefined global', async () => {
    const defaults = cloneDefaultSettings()
    const globalUrl = 'https://example.test/global-feed.xml'
    const globalSources = {
      ...defaults.sources,
      networkMode: 'global' as const,
      globalRssPresets: [{ id: 'fixture-global', label: 'Fixture Global', url: globalUrl, category: 'hot' as const, enabled: true }],
    }
    updateSettings((previous) => ({ ...previous, sources: globalSources }))
    const globalProbe = probeHealth(globalSources, [{ feedId: 'g1', url: globalUrl, consecutiveFailures: 3 }])
    expect(globalProbe.api.failedCount).toBe(1)
    await expect(globalProbe.api.disableFailures()).resolves.toBeUndefined()
    const afterGlobal = readSettings()
    expect(afterGlobal.sources.globalRssPresets.find((preset) => preset.url === globalUrl)?.enabled).toBe(false)

    const cnUrl = 'https://example.test/cn-feed.xml'
    const cnSources = {
      ...defaults.sources,
      networkMode: 'cn-direct' as const,
      cnRssPresets: [{ id: 'fixture-cn', label: 'Fixture CN', url: cnUrl, category: 'hot' as const, enabled: true }],
      globalRssPresets: [{ id: 'fixture-global', label: 'Fixture Global', url: globalUrl, category: 'hot' as const, enabled: true }],
    }
    updateSettings((previous) => ({ ...previous, sources: cnSources }))
    const cnProbe = probeHealth(cnSources, [{ feedId: 'c1', url: cnUrl, consecutiveFailures: 4 }])
    expect(cnProbe.api.failedCount).toBe(1)
    await expect(cnProbe.api.disableFailures()).resolves.toBeUndefined()
    const afterCn = readSettings()
    expect(afterCn.sources.cnRssPresets.find((preset) => preset.url === cnUrl)?.enabled).toBe(false)
    expect(afterCn.sources.globalRssPresets.find((preset) => preset.url === globalUrl)?.enabled).toBe(true)
  })

  it('renders the existing checkup panel without introducing glass hosts', () => {
    const defaults = cloneDefaultSettings()
    const sources = { ...defaults.sources, networkMode: 'cn-direct' as const }
    const { api } = probeHealth(sources, [])
    const markup = renderToStaticMarkup(createElement(SourceHealthCheckupPanel, {
      health: api.health,
      probing: false,
      canProbe: false,
      failedCount: api.failedCount,
      onDisableFailures: api.disableFailures,
      onProbe: async () => {},
    }))
    expect(markup).toContain('gn-source-health-panel')
    expect(markup).not.toContain('data-glass-host')
  })
})

describe('R26 W1 desktop clustering assembly', () => {
  it('injects the compressed desktop lexicon into the shared core engine', () => {
    expect(desktopXlingual.xlingual).toBe(true)
    expect(XLINGUAL_LEXICON_SIZE).toBeGreaterThanOrEqual(3000)
    expect(CoreCandidateIndex).toBe(DesktopCandidateIndex)
    const score = computeTopicSimilarity(
      { title: 'OpenAI releases GPT-5.2 model with stronger reasoning', excerpt: '', publishedAt: NOW },
      { headline: 'OpenAI 发布 GPT-5.2 模型 推理能力更强', neutralSummary: '', updatedAt: NOW, sourceUrls: [] },
    )
    expect(score).toBeGreaterThanOrEqual(0.24)
    expect(compareLanguages({ title: '软件交付推迟' }, { title: '软件已开始交付' })).toBeNull()
  })
})
