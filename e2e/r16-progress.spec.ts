import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

test('desktop catch-up, evidence, reversible exclusion and acknowledgment survive relaunch', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gn-r16-e2e-'))
  const executablePath = process.env.GLASSNEWS_TEST_EXE
  const launch = () => electron.launch({
    locale: 'zh-CN',
    executablePath, chromiumSandbox: process.platform === 'linux',
    args: [...(executablePath ? [] : ['.']), '--user-data-dir=' + dir],
    env: { ...process.env, GLASSNEWS_DISABLE_TRAY: '1' },
  })
  try {
    for (const seed of [true, false]) {
      const app = await launch()
      try {
        const page = await app.firstWindow()
        await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible()
        if (seed) {
          const topicId = await page.evaluate(async () => {
            const api = (window as any).glassNewsDesktop
            const result = await api.backendCapture({ targetMode: 'new', rawInput: 'R16 回访验收议题' })
            return result.cluster.id as string
          })
          const db = new DatabaseSync(join(dir, 'glassnews.db'))
          try {
            db.exec('PRAGMA busy_timeout = 5000')
            const sourceId = String(db.prepare('SELECT source_id FROM topic_sources WHERE topic_id = ?').get(topicId)?.source_id)
            db.prepare(`INSERT INTO topic_observations
              (topic_id, source_id, board, tier, observed_at, kind, title, prior_title, eligible)
              VALUES (?, ?, 'fixture', 'cn-direct', ?, 'title', '本次标题', '上次标题', 1)
            `).run(topicId, sourceId, new Date().toISOString())
            db.prepare("INSERT INTO observation_runs VALUES ('fixture', ?, 'success', 'cn-direct')").run(new Date().toISOString())
          } finally { db.close() }
        }
        await expect(page.locator('[data-pulse-key-row]').first()).toBeVisible()
        await page.locator('[data-pulse-views] [aria-haspopup="menu"]').click()
        await page.getByRole('menuitemradio', { name: '上次看完之后', exact: true }).click()
        if (!seed) {
          await expect(page.getByRole('region', { name: '本地记录还在积累' })).toContainText('目前没有待回顾的新进展')
          await expect(page.getByRole('button', { name: '已看完本批' })).toBeDisabled()
          await expect(page.getByRole('button', { name: /本次标题/ })).toHaveCount(0)
          await page.getByRole('navigation', { name: '核心视图' }).getByText('关注与收藏', { exact: true }).click()
          await page.locator('[data-watch-segments]').getByRole('radio', { name: '个人追踪轨', exact: true }).click()
          await expect(page.getByRole('textbox', { name: '主线名称' })).toHaveValue('回访验收主线')
          await expect(page.getByRole('textbox', { name: '关键词' })).toHaveValue('回访验收')
          continue
        }
        const event = page.getByRole('button', { name: /本次标题/ })
        await event.click()
        await expect(page.getByText('上次标题', { exact: true })).toBeVisible()
        await expect(page.locator('ins')).toHaveText('本次标题')
        await page.getByRole('button', { name: '从进展中排除' }).click()
        await expect(event).toHaveCount(0)
        await page.getByRole('button', { name: '已排除来源' }).click()
        await event.click()
        await page.getByRole('button', { name: '撤销排除' }).click()
        await expect(event).toHaveCount(0)
        await page.getByRole('button', { name: '已排除来源' }).click()
        await expect(event).toBeVisible()
        await page.getByRole('button', { name: '已看完本批' }).click()
        await expect(event).toHaveCount(0)
        const toolbar = page.locator('[data-pulse-views]')
        await toolbar.getByRole('radio', { name: '热力与趋势', exact: true }).click()
        const month = toolbar.getByRole('radio', { name: '30 天', exact: true })
        await month.click()
        await expect(month).toHaveAttribute('aria-checked', 'true')
        await expect(page.locator('.gn-chart button[aria-pressed]')).toHaveCount(30)
        await expect(page.getByRole('button', { name: /源成功/ }).first()).toBeVisible()
        await page.getByRole('navigation', { name: '核心视图' }).getByText('关注与收藏', { exact: true }).click()
        await page.locator('[data-watch-segments]').getByRole('radio', { name: '个人追踪轨', exact: true }).click()
        await page.getByRole('button', { name: '添加主线' }).click()
        await page.getByRole('textbox', { name: '主线名称' }).fill('回访验收主线')
        await page.getByRole('textbox', { name: '关键词' }).fill('回访验收')
        await expect(page.getByRole('button', { name: '回访验收主线', exact: true })).toBeVisible()
        await expect.poll(async () => {
          const { readFileSync } = await import('node:fs')
          const data = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
          return data.navigation?.personalTracks?.[0]?.keyword
        }).toBe('回访验收')

      } finally { await app.close() }
    }
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
})

