import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DESKTOP_SCHEMA_VERSION } from './helpers/schema-version'

const ADAPTER_IDS = ['cls', 'weibo', 'baidu', 'toutiao', 'ithome', 'v2ex', 'hn', 'github']
const DIALOG_HARNESS = resolve('e2e/helpers/electron-dialog-harness.mjs')

function writeOfflineSettings(dir: string): void {
  const enabledAdapters = Object.fromEntries(ADAPTER_IDS.map((id) => [id, false]))
  writeFileSync(
    join(dir, 'settings.json'),
    JSON.stringify({
      // Startup recovery dialogs read app settings before any renderer locale is applied.
      appearance: { language: 'zh-CN' },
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
    }),
    'utf8',
  )
}

function launchArgs(dir: string, entry = '.'): string[] {
  return [entry === '.' ? '.' : resolve(entry), '--user-data-dir=' + dir]
}

async function waitProcessExit(app: ElectronApplication, timeoutMs = 15_000): Promise<void> {
  const child = app.process()
  if (child.exitCode !== null) return
  await Promise.race([
    new Promise<void>((resolveExit) => child.once('exit', () => resolveExit())),
    new Promise<void>((resolveTimeout) => setTimeout(resolveTimeout, timeoutMs)),
  ])
}

test('crash loop restores the current view within 3s and enters safe mode on the third crash', async () => {
  test.setTimeout(120_000)
  const dir = mkdtempSync(join(tmpdir(), 'gn-r24-crash-e2e-'))
  writeOfflineSettings(dir)
  const app = await electron.launch({
    locale: 'zh-CN',
    args: launchArgs(dir),
    env: { ...process.env, GLASSNEWS_DISABLE_TRAY: '1' },
    timeout: 45_000,
  })
  try {
    const page = await app.firstWindow()
    const nav = page.getByRole('navigation', { name: '核心视图' })
    await expect(nav).toBeVisible({ timeout: 30_000 })
    await nav.getByRole('button', { name: /关注与收藏/ }).first().click({ timeout: 15_000 })
    await page.waitForFunction(() => sessionStorage.getItem('gn-view') === 'watchlist', undefined, { timeout: 10_000 })

    for (let index = 0; index < 3; index += 1) {
      const startedAt = Date.now()
      await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((candidate) => candidate.isVisible())
        win?.webContents.forcefullyCrashRenderer()
      })
      const state = (await app.evaluate(async ({ BrowserWindow }) => {
        const wc = BrowserWindow.getAllWindows().find((candidate) => candidate.isVisible())?.webContents
        if (!wc) return null
        const deadline = Date.now() + 4500
        while (Date.now() < deadline) {
          await new Promise((resolveTick) => setTimeout(resolveTick, 40))
          try {
            const result = await wc.executeJavaScript(
              "(() => { if (!document.querySelector('nav')) return null; const s = window.glassNewsDesktop?.stability?.state?.(); if (!s) return null; return { view: sessionStorage.getItem('gn-view'), safe: s.safe } })()",
            )
            if (result?.view) return result as { view: string; safe: boolean }
          } catch {
            // Renderer context is being replaced during reload.
          }
        }
        return null
      })) as { view: string; safe: boolean } | null
      const elapsed = Date.now() - startedAt
      expect(state, `crash ${index + 1} should reload into a usable renderer`).not.toBeNull()
      expect(state?.view).toBe('watchlist')
      expect(state?.safe).toBe(index === 2)
      expect(elapsed, `crash ${index + 1} recovery took ${elapsed}ms`).toBeLessThanOrEqual(3000)
    }

    const banner = await app.evaluate(async ({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows().find((candidate) => candidate.isVisible())?.webContents
      return wc ? await wc.executeJavaScript("document.querySelector('[role=\"alert\"]')?.textContent ?? ''") : ''
    })
    expect(String(banner)).toContain('五分钟内连续崩溃，已进入安全模式')
    expect(await app.evaluate(({ dialog }) => typeof dialog.showMessageBoxSync)).toBe('function')
  } finally {
    await app.close().catch(() => {})
  }
  expect(existsSync(join(dir, '.session-running'))).toBe(false)
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

test('unclean exit prompt appears and a failed view chunk is isolated by the view ErrorBoundary', async () => {
  test.setTimeout(120_000)
  const dir = mkdtempSync(join(tmpdir(), 'gn-r24-sentinel-e2e-'))
  writeOfflineSettings(dir)
  writeFileSync(join(dir, '.session-running'), String(Date.now()), 'utf8')
  const chunkServer = (() => {
    const assets = resolve('out/renderer/assets')
    const chunk = readdirSync(assets).find((name) => /^GitHubView-.*\.js$/.test(name))
    if (!chunk) throw new Error('GitHubView lazy chunk not found in out/renderer/assets')
    return { source: join(assets, chunk), backup: join(assets, chunk + '.r24-e2e-bak') }
  })()
  const app = await electron.launch({
    locale: 'zh-CN',
    args: launchArgs(dir),
    env: { ...process.env, GLASSNEWS_DISABLE_TRAY: '1' },
    timeout: 45_000,
  })
  try {
    const page = await app.firstWindow()
    const nav = page.getByRole('navigation', { name: '核心视图' })
    await expect(nav).toBeVisible({ timeout: 30_000 })
    const alert = page.getByRole('alert').filter({ hasText: '上次异常退出' })
    await expect(alert).toBeVisible({ timeout: 10_000 })
    await expect(alert.getByRole('button', { name: '导出诊断' })).toBeVisible()
    await expect(alert.getByRole('button', { name: '正常重启' })).toBeVisible()
    await alert.getByRole('button', { name: '关闭' }).click()
    await expect(alert).toBeHidden()

    renameSync(chunkServer.source, chunkServer.backup)
    try {
      await nav.getByRole('button', { name: /GitHub 开源/ }).click()
      await expect(page.getByText('当前界面暂时无法显示')).toBeVisible({ timeout: 15_000 })
      await expect(page.getByRole('button', { name: '重试' })).toBeVisible()
      await expect(page.getByRole('button', { name: '复制诊断' })).toBeVisible()
      await page.getByRole('button', { name: '回到实时热点' }).click()
      await expect(nav.getByRole('button', { name: /实时热点/ })).toHaveAttribute('aria-current', 'page')
      await expect(page.getByText('当前界面暂时无法显示')).toBeHidden()
    } finally {
      if (existsSync(chunkServer.backup) && !existsSync(chunkServer.source)) {
        renameSync(chunkServer.backup, chunkServer.source)
      }
    }
  } finally {
    await app.close().catch(() => {})
    if (existsSync(chunkServer.backup) && !existsSync(chunkServer.source)) {
      renameSync(chunkServer.backup, chunkServer.source)
    }
  }
  expect(existsSync(join(dir, '.session-running'))).toBe(false)
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

test('quick_check failure keeps the corrupt database on cancel and restores a confirmed auto backup', async () => {
  test.setTimeout(150_000)
  const sourceDir = mkdtempSync(join(tmpdir(), 'gn-r24-backup-source-'))
  const corruptDir = mkdtempSync(join(tmpdir(), 'gn-r24-corrupt-e2e-'))
  writeOfflineSettings(sourceDir)
  const backupPath = join(sourceDir, 'r24-valid-backup.json')

  const sourceApp = await electron.launch({
    locale: 'zh-CN',
    args: launchArgs(sourceDir),
    env: { ...process.env, GLASSNEWS_DISABLE_TRAY: '1' },
    timeout: 45_000,
  })
  try {
    const sourcePage = await sourceApp.firstWindow()
    await expect(sourcePage.getByRole('navigation', { name: '核心视图' })).toBeVisible({ timeout: 30_000 })
    await sourceApp.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog
    }, backupPath)
    const exported = await sourcePage.evaluate(async () => {
      const result = await window.glassNewsDesktop.backupExportFile()
      return { ok: result.ok, bytes: result.bytes }
    })
    expect(exported.ok).toBe(true)
    expect(existsSync(backupPath)).toBe(true)
  } finally {
    await sourceApp.close().catch(() => {})
  }

  writeOfflineSettings(corruptDir)
  const corruptBytes = 'R24 corrupt sqlite bytes — must be preserved'
  writeFileSync(join(corruptDir, 'glassnews.db'), corruptBytes, 'utf8')
  const dialogLog = join(corruptDir, 'dialogs.jsonl')

  // 1) No auto backup yet: recovery dialog offers cancel/export, cancel quits and leaves bytes untouched.
  const cancelApp = await electron.launch({
    locale: 'zh-CN',
    args: launchArgs(corruptDir, DIALOG_HARNESS),
    env: {
      ...process.env,
      GLASSNEWS_DISABLE_TRAY: '1',
      GLASSNEWS_E2E_DIALOG_LOG: dialogLog,
      GLASSNEWS_E2E_DIALOG_RESPONSES: '0',
    },
    timeout: 30_000,
  })
  await waitProcessExit(cancelApp)
  await cancelApp.close().catch(() => {})
  expect(readFileSync(join(corruptDir, 'glassnews.db'), 'utf8')).toBe(corruptBytes)
  const firstDialog = JSON.parse(readFileSync(dialogLog, 'utf8').trim().split('\n')[0]) as {
    message: string
    buttons: string[]
  }
  expect(firstDialog.message).toContain('数据库检查失败')
  expect(firstDialog.buttons).toEqual(['取消', '导出数据库副本（含本地数据）'])

  // 2) With a real auto backup: confirm restore, preserve the corrupt copy, and continue into the app.
  mkdirSync(join(corruptDir, 'auto-backups'), { recursive: true })
  copyFileSync(backupPath, join(corruptDir, 'auto-backups', 'glassnews-auto-2026-12-18T00-00-00-000Z.json'))
  writeFileSync(dialogLog, '', 'utf8')
  const restoreApp = await electron.launch({
    locale: 'zh-CN',
    args: launchArgs(corruptDir, DIALOG_HARNESS),
    env: {
      ...process.env,
      GLASSNEWS_DISABLE_TRAY: '1',
      GLASSNEWS_E2E_DIALOG_LOG: dialogLog,
      GLASSNEWS_E2E_DIALOG_RESPONSES: '2,1',
    },
    timeout: 45_000,
  })
  try {
    const page = await restoreApp.firstWindow()
    await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible({ timeout: 30_000 })
    expect(await page.evaluate(async () => (await window.glassNewsDesktop.storageGetStats()).schemaVersion)).toBe(DESKTOP_SCHEMA_VERSION)
  } finally {
    await restoreApp.close().catch(() => {})
  }
  const lines = readFileSync(dialogLog, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as { message: string; detail: string; buttons: string[] })
  expect(lines).toHaveLength(2)
  expect(lines[0].buttons).toContain('恢复并保留当前库副本')
  expect(lines[0].detail).toContain('glassnews-auto-')
  expect(lines[1].message).toContain('恢复并保留当前库副本')
  expect(lines[1].buttons).toEqual(['取消', '恢复并保留当前库副本'])
  const preservedDir = readdirSync(join(corruptDir, 'db-snapshots')).find((name) => name.startsWith('before-restore-'))
  expect(preservedDir).toBeTruthy()
  expect(readFileSync(join(corruptDir, 'db-snapshots', preservedDir!, 'glassnews.db'), 'utf8')).toBe(corruptBytes)
  expect(existsSync(join(corruptDir, 'db-snapshots', preservedDir!, 'original.db'))).toBe(true)

  rmSync(sourceDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  rmSync(corruptDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})
