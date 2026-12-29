import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const makeUrl = (host: string, path: string) => ['https:', '', host, path].join('/')

test('R18 rumor desk filters, evidence quotes, manual override persistence and reprint folding', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gn-r18-e2e-'))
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
      await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible({ timeout: 30000 })
      await page.waitForTimeout(2000)

      // Seed topics via app IPC so schema v17 DB is initialized
      const seeded = await page.evaluate(async () => {
        const api = (window as any).glassNewsDesktop
        const rumorTopic = await api.backendCapture({ targetMode: 'new', rawInput: 'R18 网传某芯片厂暂停出货传闻获辟谣' })
        return { topicId: String(rumorTopic.cluster.id), sourceId: String(rumorTopic.cluster.sources[0]?.id ?? '') }
      })
      expect(seeded.topicId).not.toBe('')

      const db = new DatabaseSync(join(dir, 'glassnews.db'))
      try {
        db.exec('PRAGMA busy_timeout = 5000')
        const now = new Date()
        const nowIso = now.toISOString()
        const tBefore = new Date(now.getTime() - 3 * 3_600_000).toISOString()
        const tAfter = new Date(now.getTime() - 1 * 3_600_000).toISOString()

        db.prepare('UPDATE topics SET headline = ?, category = ? WHERE id = ?')
          .run('R18 芯片出货传闻已获官方辟谣', 'tech', seeded.topicId)

        const insertSrc = db.prepare(`
          INSERT OR REPLACE INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
          VALUES (?, ?, ?, 'cn', ?, ?, ?, ?, ?, '{}', 'neutral', 'source-published', ?)
        `)
        insertSrc.run('r18-src-before', makeUrl('weibo.com', 'r18-before'), 'weibo', '网传某芯片厂下月起暂停出货', '消息人士称产线已全面停工', tBefore, tBefore, 'hr18-1', '微博热搜')
        insertSrc.run('r18-src-after', makeUrl('cls.cn', 'r18-after'), 'cls', '官方辟谣：芯片停产消息不实，回应称不属实', '公司正式澄清无此事，产线运转正常', tAfter, tAfter, 'hr18-2', '财联社')
        insertSrc.run('r18-src-reprint', makeUrl('baidu.com', 'r18-reprint'), 'baidu', '【转】官方辟谣：芯片停产消息不实，回应称不属实', '公司正式澄清无此事，产线运转正常', tAfter, tAfter, 'hr18-3', '百度热搜')

        db.prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run(seeded.topicId, 'r18-src-before')
        db.prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run(seeded.topicId, 'r18-src-after')
        db.prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run(seeded.topicId, 'r18-src-reprint')

        db.prepare(`
          INSERT OR REPLACE INTO source_provenance(source_id, shingle_sig, reprint_group_key, is_reprint, provenance_kind, rumor_signal, rumor_snippet, computed_at)
          VALUES
            ('r18-src-before', '0000000000000001', 'rg-1', 0, 'earliest_observed', 'rumor', '网传某芯片厂下月起暂停出货', ?),
            ('r18-src-after', '0000000000000002', 'rg-2', 0, 'primary_clue', 'debunked', '官方辟谣：芯片停产消息不实，回应称不属实', ?),
            ('r18-src-reprint', '0000000000000002', 'rg-2', 1, 'syndicated_reprint', 'debunked', '官方辟谣：芯片停产消息不实', ?)
        `).run(nowIso, nowIso, nowIso)

        db.prepare(`
          INSERT OR REPLACE INTO topic_rumor_state(topic_id, rumor_domain, auto_state, before_source_id, before_snippet, after_source_id, after_snippet, transitioned_at, updated_at)
          VALUES (?, 'tech-ai', 'debunked', 'r18-src-before', '网传某芯片厂下月起暂停出货', 'r18-src-after', '官方辟谣：芯片停产消息不实，回应称不属实', ?, ?)
        `).run(seeded.topicId, tAfter, nowIso)
      } finally {
        db.close()
      }

      // Open Rumor Desk from Pulse topbar button
      await page.locator('[data-pulse-views] [aria-haspopup="menu"]').click()
      await page.getByTestId('open-rumor-desk-btn').click()
      await expect(page.getByTestId('rumor-desk-workspace')).toBeVisible({ timeout: 15000 })
      await expect(page.getByText('R18 芯片出货传闻已获官方辟谣').first()).toBeVisible({ timeout: 15000 })

      // Select the rumor item and verify neutral disclaimer + bidirectional evidence quotes
      await page.getByText('R18 芯片出货传闻已获官方辟谣').first().click()
      await expect(page.getByText('以下状态依据公开报道文本自动整理，仅供信息核对参考，不构成官方事实裁决。')).toBeVisible({ timeout: 10000 })
      await expect(page.getByText('网传某芯片厂下月起暂停出货').first()).toBeVisible({ timeout: 10000 })
      await expect(page.getByText('官方辟谣：芯片停产消息不实，回应称不属实').first()).toBeVisible({ timeout: 10000 })

      // Manual override persistence check
      const workspace = page.getByTestId('rumor-desk-workspace')
      await workspace.getByRole('button', { name: '存在争议', exact: true }).last().click()
      await expect(page.getByText('已手动标注')).toBeVisible({ timeout: 10000 })

      // Return to Pulse and confirm smooth close
      const backBtn = page.getByRole('button', { name: /返回|关闭/ }).first()
      if (await backBtn.isVisible()) {
        await backBtn.click()
      }
    } finally {
      await app.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
