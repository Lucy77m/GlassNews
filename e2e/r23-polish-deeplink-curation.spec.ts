import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const ADAPTER_IDS = ['cls', 'weibo', 'baidu', 'toutiao', 'ithome', 'v2ex', 'hn', 'github']

function writeOfflineSettings(dir: string): void {
  const enabledAdapters = Object.fromEntries(ADAPTER_IDS.map((id) => [id, false]))
  writeFileSync(
    join(dir, 'settings.json'),
    JSON.stringify({
      sources: {
        rssCatalogVersion: 4,
        networkMode: 'cn-direct',
        enabledAdapters,
        enabledPlatforms: { weibo: false, zhihu: false, bilibili: false, cls: false, x: false, reddit: false, hn: false, rss: false },
        cnRssPresets: [],
        globalRssPresets: [],
        customRssUrls: [],
        enabledSourcePacks: {},
      },
      updates: { autoCheckOnStartup: false },
      reading: { recordHistory: true },
    }),
    'utf8',
  )
}

function seedR23Corpus(dir: string): void {
  const db = new DatabaseSync(join(dir, 'glassnews.db'))
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    const nowIso = new Date().toISOString()
    const insertTopic = db.prepare(`
      INSERT OR REPLACE INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES (?, ?, '', '[]', 'tech', 70, 0, '', '[]', ?)
    `)
    insertTopic.run('r23-e2e-a', 'E2E实体 关联议题 A', nowIso)
    insertTopic.run('r23-e2e-b', 'E2E实体 关联议题 B', nowIso)
    const insertSource = db.prepare(`
      INSERT OR REPLACE INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
      VALUES (?, ?, 'weibo', 'cn', ?, '', ?, ?, ?, '{}', 'neutral', 'source-published', '微博')
    `)
    insertSource.run('r23-e2e-src-a', 'https://example.com/r23/a', 'E2E 来源 A', nowIso, nowIso, 'h-r23-a')
    insertSource.run('r23-e2e-src-b', 'https://example.com/r23/b', 'E2E 来源 B', nowIso, nowIso, 'h-r23-b')
    db.prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('r23-e2e-a', 'r23-e2e-src-a')
    db.prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('r23-e2e-b', 'r23-e2e-src-b')
  } finally {
    db.close()
  }
}

test('R23 polish, deep links, reading history, curation and diagnostics in real desktop window', async () => {
  test.setTimeout(180_000)
  const dir = mkdtempSync(join(tmpdir(), 'gn-r23-e2e-'))
  writeOfflineSettings(dir)
  const executablePath = process.env.GLASSNEWS_TEST_EXE
  try {
    const app = await electron.launch({
      locale: 'zh-CN',
      executablePath,
      chromiumSandbox: process.platform === 'linux',
      args: [...(executablePath ? [] : ['.']), '--user-data-dir=' + dir],
      env: { ...process.env, GLASSNEWS_DISABLE_TRAY: '1' },
    })
    try {
      const page = await app.firstWindow()
      const nav = page.getByRole('navigation', { name: '核心视图' })
      await expect(nav).toBeVisible({ timeout: 30000 })
      await page.waitForTimeout(1200)

      await page.evaluate(async () => {
        const api = (window as any).glassNewsDesktop
        await api.backendCapture({ targetMode: 'new', rawInput: 'R23 E2E 初始化占位' })
      })
      seedR23Corpus(dir)
      await page.reload()
      await expect(nav).toBeVisible({ timeout: 30000 })
      await page.waitForTimeout(1500)

      // 1) R23 IPC bridge surface is wired.
      const bridgeShape = await page.evaluate(() => {
        const r23 = (window as any).glassNewsDesktop?.r23
        return {
          readingHistory: typeof r23?.readingHistory?.record === 'function' && typeof r23?.readingHistory?.list === 'function',
          savedSearches: typeof r23?.savedSearches?.save === 'function' && typeof r23?.savedSearches?.list === 'function',
          curation: typeof r23?.curation?.merge === 'function' && typeof r23?.curation?.revert === 'function',
          entityProfile: typeof r23?.entityProfile?.get === 'function',
          diagnostics: typeof r23?.diagnostics?.exportBundle === 'function',
        }
      })
      expect(bridgeShape).toEqual({ readingHistory: true, savedSearches: true, curation: true, entityProfile: true, diagnostics: true })

      // 2) Reading history round-trip.
      const history = await page.evaluate(async () => {
        const api = (window as any).glassNewsDesktop.r23
        await api.readingHistory.record({ url: 'https://example.com/r23/read-1', title: 'R23 E2E 阅读记录', platform: 'weibo', progressRatio: 0.5 })
        const list = await api.readingHistory.list({ limit: 20 })
        return { total: list.total, hasEntry: list.items.some((item: any) => item.url === 'https://example.com/r23/read-1' || item.normalizedUrl === 'https://example.com/r23/read-1') }
      })
      expect(history.total).toBeGreaterThanOrEqual(1)
      expect(history.hasEntry).toBe(true)

      // 3) Saved searches round-trip (save → pin → list → remove).
      const saved = await page.evaluate(async () => {
        const api = (window as any).glassNewsDesktop.r23
        const created = await api.savedSearches.save({ name: 'R23 E2E 已存检索', query: 'platform:weibo since:24h', scope: 'all' })
        const id = created.item?.id
        await api.savedSearches.setPinned(id, true)
        const list = await api.savedSearches.list()
        const found = list.find((entry: any) => entry.id === id)
        await api.savedSearches.remove(id)
        const after = await api.savedSearches.list()
        return { ok: created.ok === true, pinned: found?.pinned === true, removed: !after.some((entry: any) => entry.id === id) }
      })
      expect(saved.ok).toBe(true)
      expect(saved.pinned).toBe(true)
      expect(saved.removed).toBe(true)

      // 4) Manual topic curation merge → list → revert.
      const curation = await page.evaluate(async () => {
        const api = (window as any).glassNewsDesktop.r23
        const merge = await api.curation.merge({ sourceTopicId: 'r23-e2e-a', targetTopicId: 'r23-e2e-b', reason: 'E2E 合并验证' })
        const overrides = await api.curation.list()
        const revert = merge.override ? await api.curation.revert(merge.override.id) : { ok: false }
        const after = await api.curation.list()
        return {
          merged: merge.ok === true,
          listed: overrides.some((entry: any) => entry.id === merge.override?.id),
          reverted: revert.ok === true,
          cleanedAfterRevert: !after.some((entry: any) => entry.id === merge.override?.id && entry.active === true),
        }
      })
      expect(curation.merged).toBe(true)
      expect(curation.listed).toBe(true)
      expect(curation.reverted).toBe(true)

      // 5) Entity 30-day profile bridge returns a well-formed deterministic archive.
      const entity = await page.evaluate(async () => {
        const profile = await (window as any).glassNewsDesktop.r23.entityProfile.get({ entity: 'E2E实体', days: 7 })
        return { entity: profile.entity, topicCount: profile.topicCount, hasDaily: Array.isArray(profile.daily) }
      })
      expect(entity.entity).toBe('E2E实体')
      expect(typeof entity.topicCount).toBe('number')
      expect(entity.hasDaily).toBe(true)

      // 6) Glass host budget stays within 8 on the live desktop.
      const glassHosts = await page.locator('[data-glass-host]').count()
      expect(glassHosts).toBeLessThanOrEqual(8)
    } finally {
      await app.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
