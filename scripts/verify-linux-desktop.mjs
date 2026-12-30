/**
 * Packaged Linux acceptance. Run after pnpm test (generates the v12 fixture)
 * and pnpm package:linux. Point GLASSNEWS_TEST_EXE at a different artifact to
 * test its real launcher. Requires a display (e.g. xvfb-run -a) and Chromium
 * sandbox support. --offline is a separate regression, NOT a live-source pass.
 * --slow-host multiplies waiting budgets by four for CPU-emulated guests.
 * --quick-close runs only an offline shutdown race: close during initial sync.
 * --verify-shortcuts additionally verifies the second-pass keyboard interactions.
 */
import { _electron as electron, expect as testExpect } from '@playwright/test'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { DESKTOP_SCHEMA_VERSION } from '../e2e/helpers/schema-version.ts'

const exe = resolve(process.env.GLASSNEWS_TEST_EXE || 'release/linux-unpacked/glassnews')
const fixture = 'artifacts/e2e/fixture-v12.sqlite'
const expectedVersion = '0.1.2'
const expectedSchema = DESKTOP_SCHEMA_VERSION
const quickClose = process.argv.includes('--quick-close')
const verifyShortcuts = process.argv.includes('--verify-shortcuts')
const offline = quickClose || process.argv.includes('--offline')
const scale = process.argv.includes('--slow-host') ? 4 : 1
const expect = testExpect.configure({ timeout: 5_000 * scale })
const fixtureUrl = 'https://example.org/r11-fixture'
const keyword = 'quartzLinux'
const report = { executable: basename(exe), mode: offline ? 'offline' : 'live', scale,
  checks: [], errors: [], mainErrors: [], screenshots: [] }
const artifact = basename(dirname(exe)) === 'GlassNews' ? 'deb' : report.executable
const reportName = 'linux-' + artifact + '-' + report.mode + (quickClose ? '-quick-close' : '')
const out = resolve('artifacts/reports')
mkdirSync(out, { recursive: true })
const root = mkdtempSync(join(tmpdir(), 'gn-linux-'))
const original = join(root, '隔离 profile')
const backup = join(root, '工作台 导出.json')
let app
let page
let launchNumber = 0

// IPC rejections can be caught by the reader and still indicate a teardown bug.
// Watch the process through exit, not just renderer console events. Match Node/Electron
// errors explicitly: D-Bus, unavailable WebGL and Chromium deprecation logs are not IPC failures.
function monitorMain(child) {
  const launch = ++launchNumber
  const lines = createInterface({ input: child.stderr, crlfDelay: Infinity })
  lines.on('line', line => {
    if (/Error occurred in handler for |A JavaScript error occurred in the main process|Uncaught Exception:|UnhandledPromiseRejection(?:Warning)?:|^Error: database is not open/i.test(line)) {
      report.mainErrors.push({ launch, message: line.replaceAll(root, '<test-profile>').slice(0, 500) })
    }
  })
}

function pass(name, evidence = {}) {
  report.checks.push({ name, ...evidence })
  console.log('PASS ·', name, JSON.stringify(evidence))
}

function monitor(win) {
  win.setDefaultTimeout(15_000 * scale)
  win.on('pageerror', error => report.errors.push(String(error)))
  win.on('console', message => {
    if (message.type() === 'error') report.errors.push(message.text())
  })
}

async function screenshot(label) {
  const file = reportName + '-' + label + '.png'
  try {
    await page.screenshot({ path: join(out, file), timeout: 10_000 * scale })
    report.screenshots.push({ file, captured: true })
  } catch (error) {
    report.screenshots.push({ file, captured: false, error: String(error) })
    console.warn('Missing screenshot:', file, error.message)
  }
}

function inspect(dir) {
  const db = new DatabaseSync(join(dir, 'glassnews.db'), { readOnly: true })
  try {
    expect(db.prepare('PRAGMA integrity_check').get().integrity_check).toBe('ok')
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    const schema = Number(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get().value)
    const news = db.prepare("SELECT id FROM sources WHERE platform!='manual' ORDER BY id").all()
    return { schema, count: news.length, ids: new Set(news.map(row => row.id)) }
  } finally {
    db.close()
  }
}

async function launch({ fresh = false, blockDns = false } = {}) {
  const profile = join(root, fresh ? 'fresh' : 'upgrade')
  const env = {
    ...process.env, GLASSNEWS_DISABLE_TRAY: '1',
    XDG_CONFIG_HOME: join(profile, 'config'), XDG_CACHE_HOME: join(profile, 'cache'),
    XDG_DATA_HOME: join(profile, 'data'), XDG_STATE_HOME: join(profile, 'state'),
  }
  for (const key of ['ELECTRON_RUN_AS_NODE', 'GLASSNEWS_UPDATE_FEED_URL', 'GLASSNEWS_DISABLE_UPDATE_CHANNEL']) delete env[key]
  if (fresh) {
    // No desktop panel or StatusNotifier host. A hidden login must still open a usable window.
    delete env.GLASSNEWS_DISABLE_TRAY
    env.DBUS_SESSION_BUS_ADDRESS = 'unix:path=' + join(profile, 'no-session-bus')
  }
  mkdirSync(env.XDG_CONFIG_HOME, { recursive: true })
  app = await electron.launch({
    executablePath: exe, chromiumSandbox: true, locale: 'zh-CN', env, timeout: 45_000 * scale,
    args: [
      ...(fresh ? ['--hidden'] : ['--user-data-dir=' + original]),
      ...(blockDns ? ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] : []),
    ],
  })
  monitorMain(app.process())
  page = await app.firstWindow({ timeout: 30_000 * scale })
  monitor(page)
  if (quickClose) return // Catch initial sync immediately, before the full suite's capability checks.
  const nav = page.getByRole('navigation', { name: '核心视图' })
  await expect(nav).toBeVisible({ timeout: 25_000 * scale })
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())).toBe(true)
  expect(await app.evaluate(({ app }) => app.commandLine.hasSwitch('no-sandbox'))).toBe(false)
  expect(await page.evaluate(() => typeof require === 'undefined' && typeof process === 'undefined')).toBe(true)
  const caps = await page.evaluate(() => window.glassNewsDesktop.getRuntimeCapabilities())
  expect(caps).toMatchObject({ isPackaged: true, platform: 'linux', trayEnabled: false })
  if (fresh) expect(dirname(caps.userDataDir)).toBe(env.XDG_CONFIG_HOME)
  else expect(caps.userDataDir).toBe(original)
  if (fresh) {
    // Login item checks must never touch the host's real autostart directory.
    const appData = await app.evaluate(({ app }) => app.getPath('appData'))
    expect(appData).toBe(env.XDG_CONFIG_HOME)
    const installed = await app.evaluate(() => process.execPath === '/opt/GlassNews/glassnews')
    expect(caps.canSetLoginItem).toBe(installed)
    const item = join(appData, 'autostart/com.glassnews.app.desktop')
    expect(await page.evaluate(() => window.glassNewsDesktop.setLinuxLogin('hidden'))).toBe(false)
    expect(await page.evaluate(() => window.glassNewsDesktop.setLinuxLogin('visible'))).toBe(installed)
    if (installed) {
      expect(readFileSync(item, 'utf8')).toContain('Exec=/opt/GlassNews/glassnews\n')
      expect(await page.evaluate(() => window.glassNewsDesktop.setLinuxLogin('off'))).toBe(true)
    }
    expect(existsSync(item)).toBe(false)
    pass(installed ? '已安装 .deb 的自启创建、禁用隐藏自启与删除' : '未安装的 Linux 包拒绝写入自启项')
  }
  if (exe.endsWith('.AppImage')) expect(caps).toMatchObject({ isPortable: true, canSetLoginItem: false })
  expect((await page.evaluate(() => window.glassNewsDesktop.storageGetStats())).schemaVersion).toBe(expectedSchema)
  expect(await page.evaluate(() => window.glassNewsDesktop.listCredentials())).toEqual({})
  expect(await page.evaluate(() => window.glassNewsDesktop.updaterGetState())).toMatchObject({
    currentVersion: expectedVersion, configured: true,
    status: caps.isPortable ? 'portable' : 'idle', manualOnly: true, downloadUrl: undefined,
  })
  await app.evaluate(({ dialog }, path) => {
    // Only native pickers/confirmation are automated. File I/O, validation and restore use production IPC.
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path })
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    dialog.showMessageBox = async options => ({
      response: options.buttons?.[1] === '恢复工作台' ? 1 : 0, checkboxChecked: false,
    })
  }, backup)
  return caps.userDataDir
}

async function closeWindow() {
  const child = app.process()
  await page.getByRole('button', { name: '关闭窗口', exact: true }).click()
  await waitForExit(child)
}

async function waitForExit(child) {
  await expect.poll(() => child.exitCode, { timeout: 20_000 * scale }).toBe(0)
  app = undefined
  // A normal exit code can precede the last IPC failure arriving through stderr.
  await expect.poll(() => child.stderr.readableEnded || child.stderr.closed, { timeout: 5_000 * scale }).toBe(true)
  expect(report.mainErrors, 'Electron main-process errors').toEqual([])
  expect(report.errors).toEqual([])
}

async function waitForColdSync() {
  await expect.poll(() => page.evaluate(async () => {
    const adapters = await window.glassNewsDesktop.backendAdapterStatuses('cn-direct')
    return adapters.some(row => row.lastSyncedAt)
  }), { timeout: 90_000 * scale }).toBe(true)
  await expect(page.getByRole('button', { name: '刷新热点', exact: true })).toBeEnabled({ timeout: 90_000 * scale })
}

async function confirmOfflineEmpty() {
  await waitForColdSync()
  await expect(page.getByText('当前离线且暂无本地热点缓存')).toBeVisible()
  await expect(page.getByRole('button', { name: '重新获取热点' })).toBeEnabled()
  expect(await page.evaluate(() => window.glassNewsDesktop.backendListClusters())).toEqual([])
}

async function search() {
  return page.evaluate(async query => {
    const result = await window.glassNewsDesktop.searchQuery({ query, scope: 'topics' })
    return result.hits.map(hit => hit.entityId)
  }, keyword)
}

async function favorite() {
  return page.evaluate(async url =>
    (await window.glassNewsDesktop.getWorkspace())?.savedArticles?.find(item => item.url === url)?.id,
  fixtureUrl)
}

async function captureAndRead() {
  const opened = app.waitForEvent('window', { timeout: 15_000 * scale })
  await page.evaluate(() => window.glassNewsDesktop.openCapture())
  const capture = await opened
  monitor(capture)
  await capture.getByRole('radio', { name: '新建本地热点' }).click()
  await capture.getByLabel('新议题标题').fill(keyword + ' 离线精读验收')
  await capture.getByLabel('输入或粘贴链接与讨论摘录').fill('手动导入验收素材 ' + fixtureUrl)
  // Save hides the capture window; it never navigates. Wait for the actual
  // indexed topic and hidden window below, not a hidden renderer's navigation.
  await capture.getByRole('button', { name: '立即干净精读' }).click({ noWaitAfter: true })
  await expect.poll(search).toHaveLength(1)
  await expect.poll(() => app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().some(win => win.isVisible() && win.webContents.getURL().endsWith('#capture')),
  )).toBe(false)
  await page.bringToFront()
  await page.keyboard.press('Control+k')
  const palette = page.getByRole('dialog', { name: '全站搜索与快速跳转面板' })
  if (verifyShortcuts) {
    await expect(palette.getByRole('combobox')).toBeFocused()
    await page.keyboard.press('Control+f')
    await expect(palette.getByRole('combobox')).toBeFocused()
    await expect(page.getByRole('search', { name: '文内查找' })).toBeHidden()
    await page.keyboard.press('Tab')
    const allScopes = palette.getByRole('button', { name: '全部', exact: true })
    await expect(allScopes).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(palette).toBeVisible()
    await expect(allScopes).toHaveAttribute('aria-pressed', 'true')
    await expect(palette.getByRole('combobox')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(allScopes).toBeFocused()
    await page.keyboard.press('Tab')
    const topics = palette.getByRole('button', { name: '热点', exact: true })
    await expect(topics).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(topics).toHaveAttribute('aria-pressed', 'true')
    pass('Ctrl+K 搜索弹层保留焦点，Tab / Enter 可选检索范围')
  } else {
    await palette.getByRole('button', { name: '热点', exact: true }).click()
  }
  await palette.getByLabel('搜索新闻或命令').fill(keyword)
  await palette.getByRole('option', { name: new RegExp(keyword) }).first().click()
  const reader = page.getByRole('article', { name: '本地正文阅读器' })
  await expect(reader.getByText('R11 离线正文', { exact: true })).toBeVisible({ timeout: 15_000 * scale })
  if (verifyShortcuts) {
    const exitFocus = page.getByRole('button', { name: '退出专注阅读模式', exact: true })
    const findBar = reader.getByRole('search', { name: '文内查找' })
    await page.keyboard.press('Control+Shift+F')
    await expect(exitFocus).toBeVisible()
    await expect(findBar).toBeHidden()
    await page.keyboard.press('Control+f')
    const findInput = findBar.getByLabel('在当前正文内查找', { exact: true })
    await expect(findInput).toBeFocused()
    await findInput.fill('离线')
    await expect(findBar.getByText('1 / 1', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(findBar).toBeHidden()
    await expect(exitFocus).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(exitFocus).toBeHidden()
    pass('专注阅读与文内查找快捷键不冲突，Esc 逐层退出')
  }
  await reader.getByRole('button', { name: '收藏', exact: true }).click()
  await expect.poll(favorite).toBeTruthy()
  await screenshot('reader')
  pass('独立快捕、Ctrl+K、迁移后的缓存正文与收藏')
}

async function closeDuringInitialSync() {
  await launch({ blockDns: true })
  const child = app.process()
  const { pid, path, packaged, sandbox } = await app.evaluate(({ app }) => ({
    pid: process.pid, path: app.getPath('userData'), packaged: app.isPackaged,
    sandbox: !app.commandLine.hasSwitch('no-sandbox'),
  }))
  expect({ path, packaged, sandbox }).toEqual({ path: original, packaged: true, sandbox: true })
  const fds = '/proc/' + pid + '/fd'
  report.shutdown = { initialFds: readdirSync(fds).length }
  // Check the actual UI and click within the same task. Waiting for the next
  // Playwright round trip here could let a fast offline sync complete first.
  await page.waitForFunction(() => {
    const sync = document.querySelector('button[aria-label="刷新热点"]')
    const close = document.querySelector('button[aria-label="关闭窗口"]')
    if (!sync?.querySelector('svg.animate-spin') || !close ||
      !sync.matches(':disabled, [aria-disabled="true"], [data-disabled]')) return false
    close.click()
    return true
  }, undefined, { timeout: 30_000 * scale })
  const started = Date.now()
  report.shutdown.syncingWhenClicked = true
  await waitForExit(child)
  const log = readFileSync(join(original, 'logs/main.log'), 'utf8')
  Object.assign(report.shutdown, {
    observedExitMs: Date.now() - started, exitCode: child.exitCode, stderrDrained: child.stderr.readableEnded,
    fdsReleased: !existsSync(fds), cleanExitLog: log.includes('GlassNews exiting cleanly'),
    errorLogLines: log.split('\n').filter(line => line.includes('[ERROR]')).length,
  })
  expect(report.shutdown).toMatchObject({ fdsReleased: true, cleanExitLog: true, errorLogLines: 0 })
  expect(inspect(original).schema).toBe(expectedSchema)
  pass('首轮同步中关闭：主进程无 IPC 异常，已退出并释放文件，数据库完整', report.shutdown)
}

async function desktopSuite() {
  expect(existsSync(fixture), 'Generate the v12 profile with pnpm test').toBe(true)
  copyFileSync(fixture, join(original, 'glassnews.db'))
  expect(inspect(original)).toMatchObject({ schema: 12, count: 0 })
  await launch({ blockDns: offline })
  pass('Linux 打包态、沙箱启动、隔离目录与 SQLite v12 → v' + expectedSchema)
  if (offline) await confirmOfflineEmpty()
  else {
    await waitForColdSync()
    await expect(page.getByRole('complementary', { name: '实时热点列表' }).locator('[data-virtual-row]').first()).toBeVisible()
  }
  const initial = inspect(original)
  if (offline) expect(initial.count).toBe(0)
  else expect(initial.count).toBeGreaterThan(0)
  pass(offline ? '离线空态与重试入口' : '默认公开源冷启动（快捕前）', { news: initial.count })
  await screenshot('home')
  await captureAndRead()
  const [topicId] = await search()
  const savedId = await favorite()
  const exported = await page.evaluate(() => window.glassNewsDesktop.backupExportFile())
  expect(exported.ok, exported.error).toBe(true)
  const text = readFileSync(backup, 'utf8')
  const payload = JSON.parse(text)
  expect(payload.schemaVersion).toBe(4)
  expect(payload.data.workspace.savedArticles.some(item => item.id === savedId)).toBe(true)
  expect(text).not.toContain('R11 离线正文')
  await closeWindow()
  pass('备份 v4 不含缓存正文，关闭主窗口后隐藏快捕窗不阻塞退出')

  await launch({ blockDns: true })
  expect(await favorite()).toBe(savedId)
  expect(await search()).toContain(topicId)
  const cached = await page.evaluate(url => window.glassNewsDesktop.backendReadArticle({ url }), fixtureUrl)
  expect(cached.plainText).toBe('R11 离线正文')
  await closeWindow()
  const next = inspect(original)
  expect(next.schema).toBe(expectedSchema)
  for (const id of initial.ids) expect(next.ids.has(id)).toBe(true)
  pass('重启保留原有新闻、收藏、索引与离线正文，完整性与外键检查通过', { retained: initial.count })

  const target = await launch({ fresh: true, blockDns: true })
  await confirmOfflineEmpty()
  expect(await favorite()).toBeUndefined()
  expect(await search()).toEqual([])
  await page.keyboard.press('Control+,')
  await page.getByRole('tab', { name: '数据与维护' }).click()
  await page.getByRole('button', { name: '从全量备份恢复' }).click()
  await Promise.all([
    page.waitForEvent('domcontentloaded', { timeout: 30_000 * scale }),
    page.getByRole('button', { name: '确认选择备份文件恢复' }).click(),
  ])
  await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible()
  await expect.poll(favorite).toBe(savedId)
  await expect.poll(search).toContain(topicId)
  await closeWindow()
  expect(inspect(target).schema).toBe(expectedSchema)
  pass('全新 XDG 目录：无托盘可见启动、断网空态、还原、自动重载、收藏和索引，正常退出')
}

try {
  expect(process.platform).toBe('linux')
  expect(existsSync(exe), 'Build a Linux package or set GLASSNEWS_TEST_EXE').toBe(true)
  mkdirSync(original)
  if (quickClose) await closeDuringInitialSync()
  else await desktopSuite()
} catch (error) {
  report.failure = String(error.stack ?? error)
  if (/process_singleton_posix.*socket\(\) failed: Operation not permitted/.test(report.failure)) {
    report.blocker = 'Electron 单实例锁无法创建本地套接字，请在允许 Unix 域套接字的 Linux 会话中复测。'
  } else if (/Missing X server|Unable to open X display|cannot open display/i.test(report.failure)) {
    report.blocker = '缺少显示服务，请在图形会话或 xvfb-run 下运行。'
  } else if (/No usable sandbox|SUID sandbox helper|Failed to move to new namespace/i.test(report.failure)) {
    report.blocker = '当前系统无法启用 Chromium 沙箱，请检查安装包与系统命名空间策略。'
  }
  if (report.blocker) console.error(report.blocker)
  console.error(report.failure)
  process.exitCode = 1
  if (page && !page.isClosed()) await screenshot('failure')
} finally {
  await app?.close().catch(() => {})
  writeFileSync(join(out, reportName + '.json'), JSON.stringify(report, null, 2) + '\n')
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
}
