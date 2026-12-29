import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('R19 creator dossier workbench: 4th watchlist tab, glass budget <= 8, create dossier & self-check', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gn-r19-e2e-'))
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
      await page.waitForTimeout(1500)

      // Navigate to Watchlist ("关注与收藏")
      await page.getByRole('navigation', { name: '核心视图' }).getByRole('button', { name: /关注与收藏|Watchlist/ }).click()
      await page.waitForTimeout(600)

      // 高亮与选题单 → 选题单
      await page.getByRole('tab', { name: /高亮与选题单|Highlights and dossiers/ }).click()
      await page.locator('[data-watch-segments]').getByRole('radio', { name: /^(选题单|Dossiers)$/ }).click()
      await expect(page.getByRole('complementary', { name: /创作与研究选题单|Creator & Research Dossiers/ })).toBeVisible({ timeout: 15000 })

      // Verify glass host count <= 8
      const glassHostCount = await page.locator('[data-glass-host]').count()
      expect(glassHostCount).toBeLessThanOrEqual(8)

      // Create a dossier via IPC and reload list in UI
      const created = await page.evaluate(async () => {
        const api = (window as any).glassNewsDesktop
        return await api.dossier.create({
          title: 'R19 E2E 实测选题单',
          angleNote: '验证零 AI 创作工作台与发前自检',
          targetPlatform: 'wechat',
          status: 'drafting',
          tags: ['R19', '实测'],
        })
      })
      expect(created?.id).toBeTruthy()

      // Switch tab away and back to trigger fresh load of dossier list
      await page.getByRole('tab', { name: /收藏与历史|Saved/ }).click()
      await page.waitForTimeout(300)
      await page.getByRole('tab', { name: /高亮与选题单|Highlights and dossiers/ }).click()
      await page.locator('[data-watch-segments]').getByRole('radio', { name: /^(选题单|Dossiers)$/ }).click()
      await expect(page.getByText('R19 E2E 实测选题单').first()).toBeVisible({ timeout: 10000 })
      await page.getByText('R19 E2E 实测选题单').first().click()

      // Switch through studio subtabs
      await page.getByTestId('dossier-subtab-citations').click()
      await page.getByTestId('dossier-subtab-check').click()
      await page.getByTestId('dossier-subtab-cards').click()
      await page.getByTestId('dossier-subtab-creator').click()

      const finalGlassHosts = await page.locator('[data-glass-host]').count()
      expect(finalGlassHosts).toBeLessThanOrEqual(8)
    } finally {
      await app.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
