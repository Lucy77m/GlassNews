import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

test('front page overview shows headlines, verifiable change evidence and returns to overview', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gn-r17-e2e-'))
  const executablePath = process.env.GLASSNEWS_TEST_EXE
  try {
    const app = await electron.launch({
      locale: 'zh-CN',
      executablePath, chromiumSandbox: process.platform === 'linux',
      args: [...(executablePath ? [] : ['.']), '--user-data-dir=' + dir],
      env: { ...process.env, GLASSNEWS_DISABLE_TRAY: '1' },
    })
    try {
      const page = await app.firstWindow()
      await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible({ timeout: 30000 })
      await page.waitForTimeout(2500)
      const seeded = await page.evaluate(async () => {
        const api = (window as any).glassNewsDesktop
        const headline = await api.backendCapture({ targetMode: 'new', rawInput: 'R17 头版验收要闻' })
        const change = await api.backendCapture({ targetMode: 'new', rawInput: 'R17 订单量事件' })
        return {
          headlineTopic: String(headline.cluster.id),
          headlineSource: String(headline.cluster.sources[0]?.id ?? ''),
          changeTopic: String(change.cluster.id),
          changeSource: String(change.cluster.sources[0]?.id ?? ''),
        }
      })
      expect(seeded.headlineSource).not.toBe('')
      expect(seeded.changeSource).not.toBe('')
      const db = new DatabaseSync(join(dir, 'glassnews.db'))
      try {
        db.exec('PRAGMA busy_timeout = 5000')
        const now = new Date()
        const nowIso = now.toISOString()
        const hourAgo = new Date(now.getTime() - 3_600_000).toISOString()
        const beforeWindow = new Date(now.getTime() - 30 * 3_600_000).toISOString()
        const history = new Date(now.getTime() - 3 * 86_400_000).toISOString()
        db.exec('PRAGMA busy_timeout = 5000')
        db.prepare('UPDATE topics SET headline = ? WHERE id = ?').run('R17 头版验收要闻标题', seeded.headlineTopic)
        // 已读记录让 B 成为“用户关注”事件，优先进入变化位（不触碰应用正在写的 workspace_state）。
        db.prepare("INSERT OR REPLACE INTO read_items (item_key, kind, read_at) VALUES (?, 'topic', ?)")
          .run(`topic:${seeded.changeTopic}`, nowIso)
        const extraSource = db.prepare(`INSERT INTO sources
          (id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
          VALUES (?, ?, ?, 'cn', 'R17', 'R17', ?, ?, ?, '{}', 'neutral', 'unknown', ?)`)
        const fixtures = [
          { id: seeded.headlineSource, platform: 'manual', label: '要闻来源甲' },
          { id: 'r17-cls', platform: 'cls', label: '财联社' },
          { id: 'r17-weibo', platform: 'weibo', label: '微博热搜' },
        ]
        for (const [index, source] of fixtures.entries()) {
          const exists = db.prepare('SELECT 1 FROM sources WHERE id = ?').get(source.id)
          if (!exists) extraSource.run(source.id, `https://example.com/${source.id}`, source.platform, nowIso, nowIso, `hash-${source.id}`, source.label)
          db.prepare('INSERT OR IGNORE INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run(seeded.headlineTopic, source.id)
          db.prepare(`INSERT INTO topic_observations
            (topic_id, source_id, board, tier, observed_at, kind, title, prior_title, url, published_at, rank, rank_delta, eligible, excerpt, time_basis)
            VALUES (?, ?, ?, 'cn-direct', ?, ?, ?, NULL, ?, NULL, 1, 12, 1, ?, 'unknown')`)
            .run(seeded.headlineTopic, source.id, source.id === seeded.headlineSource ? 'fixture-manual' : `fixture-${index}`,
              nowIso, index === 0 ? 'discovered' : 'sample', `R17 头版验收要闻标题 版本${index}`,
              `https://example.com/r17-headline-${index}`, `公开导语 ${index}`)
        }
        db.prepare("INSERT OR REPLACE INTO observation_runs (board, observed_at, status, tier) VALUES (?, ?, 'success', 'cn-direct')").run('fixture-history', history)
        db.prepare("INSERT OR REPLACE INTO observation_runs (board, observed_at, status, tier) VALUES (?, ?, 'success', 'cn-direct')").run('fixture', nowIso)
        const insertObs = db.prepare(`INSERT INTO topic_observations
          (topic_id, source_id, board, tier, observed_at, kind, title, prior_title, url, published_at, rank, rank_delta, eligible, excerpt, time_basis)
          VALUES (?, ?, 'fixture', 'cn-direct', ?, ?, ?, ?, ?, NULL, ?, NULL, 1, ?, 'unknown')`)
        const insertRevision = db.prepare(`INSERT INTO report_revisions
          (topic_id, source_id, board, observed_seq, observed_at, title, excerpt, url, published_at, time_basis, content_key, recorded_at)
          VALUES (?, ?, 'fixture', 0, ?, ?, '季度数据', ?, NULL, 'unknown', ?, ?)`)
        insertRevision.run(seeded.changeTopic, seeded.changeSource, beforeWindow, '订单量 120 万台', 'https://example.com/r17-change', 'k-old', beforeWindow)
        insertObs.run(seeded.changeTopic, seeded.changeSource, beforeWindow, 'sample', '订单量 120 万台', null, 'https://example.com/r17-change', 20, '季度数据')
        insertRevision.run(seeded.changeTopic, seeded.changeSource, hourAgo, '订单量 150 万台', 'https://example.com/r17-change', 'k-new', hourAgo)
        insertObs.run(seeded.changeTopic, seeded.changeSource, hourAgo, 'title', '订单量 150 万台', '订单量 120 万台', 'https://example.com/r17-change', 20, '季度数据')
      } finally { db.close() }

      await page.getByRole('button', { name: '刷新头版', exact: true }).click()
      await expect(page.getByRole('button', { name: 'R17 头版验收要闻标题', exact: true })).toBeVisible({ timeout: 15000 })
      await expect(page.getByRole('heading', { name: '重要变化', exact: true })).toBeVisible()
      await expect(page.getByText(/1200000 units/)).toBeVisible()

      await page.getByRole('button', { name: '查看证据', exact: true }).first().click()
      await expect(page.getByRole('heading', { name: '报道差异', exact: true })).toBeVisible()
      await expect(page.getByText('原报道 ·', { exact: false }).first()).toBeVisible()
      await expect(page.getByText('最新报道 ·', { exact: false }).first()).toBeVisible()
      await expect(page.getByText('订单量 120 万台').first()).toBeVisible()
      await page.getByRole('button', { name: '返回头版概览', exact: true }).click()
      await expect(page.getByRole('button', { name: 'R17 头版验收要闻标题', exact: true })).toBeVisible()

      await page.getByRole('button', { name: 'R17 头版验收要闻标题', exact: true }).click()
      await expect(page.getByRole('button', { name: '返回头版概览', exact: true })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'R17 头版验收要闻标题', exact: true, level: 1 })).toBeVisible({ timeout: 15000 })
      await page.getByRole('button', { name: '返回头版概览', exact: true }).click()
      await expect(page.getByRole('heading', { name: '今天要闻', exact: true })).toBeVisible()
    } finally {
      await app.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
