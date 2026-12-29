/**
 * Packaged-settings gate; no publishing/installing binaries or contacting the
 * Internet from this launch. Fetch the public metadata separately first:
 * curl -fsSL 'https://api.github.com/repos/Lucy77m/GlassNews/releases?per_page=20' -o releases.json
 * GLASSNEWS_TEST_EXE=/opt/GlassNews/glassnews xvfb-run -a node scripts/archive/verify-linux-updates.mjs releases.json
 * This gate expects the current v0.1.0 Windows-only snapshot as its real sample.
 * Positive Linux and failure paths are expressly simulated metadata, not releases.
 */
import { _electron as electron, expect } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

const executablePath = resolve(process.env.GLASSNEWS_TEST_EXE || '/opt/GlassNews/glassnews')
const publicJson = readFileSync(process.argv[2], 'utf8')
const input = JSON.parse(publicJson)
expect(input.find(release => release.tag_name === 'v0.1.0')?.assets.some(asset => asset.name.endsWith('.exe'))).toBe(true)
const api = 'https://api.github.com/repos/Lucy77m/GlassNews/releases?per_page=20'
const pageUrl = 'https://github.com/Lucy77m/GlassNews/releases'
const name = 'GlassNews-0.2.0-amd64.deb'
const synthetic = JSON.stringify([{
  tag_name: 'v0.2.0', draft: false, prerelease: false,
  assets: [{ name, browser_download_url: pageUrl + '/download/v0.2.0/' + name, size: 12345, state: 'uploaded' }],
}])
const scratch = mkdtempSync(join(tmpdir(), 'gn-updates-'))
const profile = join(scratch, 'profile')
const out = resolve('artifacts/reports')
mkdirSync(out, { recursive: true })
const result = {
  executable: basename(executablePath),
  realReplaySha256: createHash('sha256').update(publicJson).digest('hex'),
  artificialPositiveAndFailure: true,
  checks: [], pageErrors: [],
}
let app
const pass = name => {
  result.checks.push(name)
  console.log('UPDATE_PASS', name)
}
try {
  const env = {
    ...process.env, GLASSNEWS_DISABLE_TRAY: '1',
    XDG_CONFIG_HOME: join(scratch, 'config'), XDG_CACHE_HOME: join(scratch, 'cache'), XDG_DATA_HOME: join(scratch, 'data'),
  }
  delete env.GLASSNEWS_UPDATE_FEED_URL
  delete env.GLASSNEWS_DISABLE_UPDATE_CHANNEL
  delete env.ELECTRON_RUN_AS_NODE
  app = await electron.launch({
    executablePath, env, chromiumSandbox: true, timeout: 90_000,
    args: ['--user-data-dir=' + profile, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
  })
  expect(await app.evaluate(({ app }) => [
    process.platform, app.isPackaged, app.getPath('userData'), app.commandLine.hasSwitch('no-sandbox'),
  ])).toEqual(['linux', true, profile, false])
  await app.evaluate(({ session }, { api, publicJson, synthetic }) => {
    const probe = globalThis.glassNewsUpdateVerification = { mode: 'publicReplay', requests: [] }
    const network = session.fromPartition('glassnews-net')
    network.protocol.handle('https', request => {
      const url = request.url
      if (url !== api) return new Response('', { status: 503 })
      probe.requests.push({ mode: probe.mode, method: request.method, credentials: request.credentials, url })
      if (request.method !== 'GET' || probe.mode === 'error') return new Response('', { status: 503 })
      return new Response(probe.mode === 'publicReplay' ? publicJson : synthetic, {
        headers: { 'content-type': 'application/json' },
      })
    })
  }, { api, publicJson, synthetic })

  const page = await app.firstWindow({ timeout: 90_000 })
  page.setDefaultTimeout(90_000)
  page.on('pageerror', error => result.pageErrors.push(String(error)))
  await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible({ timeout: 90_000 })
  await page.keyboard.press('Control+,')
  const settings = page.getByRole('region', { name: '设置', exact: true })
  await settings.getByRole('tab', { name: '高级与诊断' }).click()
  const section = settings.getByRole('region', { name: '版本与检查更新' })
  const check = section.getByRole('button', { name: '检查更新', exact: true })
  const releasePage = section.getByRole('button', { name: '前往对应发布页' })
  await expect(check).toBeVisible()
  await expect(section.getByText('启动时自动检查更新', { exact: true })).toHaveCount(0)
  await expect(releasePage).toHaveCount(0)
  await pause(16_000) // longer than the normal Windows startup timer
  expect(await app.evaluate(() => globalThis.glassNewsUpdateVerification.requests)).toEqual([])
  pass('No startup metadata poll; Linux Settings has a manual check and no auto-check toggle')

  await check.click()
  await expect(section.getByText(/近期官方发布中没有适用于当前安装方式/)).toBeVisible({ timeout: 50_000 })
  await expect(releasePage).toHaveCount(0)
  pass('The verbatim official Windows-only release metadata does not advertise a Linux update')

  await app.evaluate(() => { globalThis.glassNewsUpdateVerification.mode = 'synthetic' })
  await check.click()
  await expect(section.getByText(/发现 Linux v0\.2\.0/)).toBeVisible({ timeout: 50_000 })
  await expect(releasePage).toBeVisible()
  await expect(section.getByRole('button', { name: '下载更新' })).toHaveCount(0)
  await expect(section.getByRole('button', { name: '重启并安装' })).toHaveCount(0)
  const state = await page.evaluate(() => window.glassNewsDesktop.updaterGetState())
  expect(state).toMatchObject({ status: 'available', latestVersion: '0.2.0', downloadUrl: pageUrl + '/tag/v0.2.0' })
  pass('Simulated canonical Linux .deb metadata creates only a matching release-page action')

  await app.evaluate(() => { globalThis.glassNewsUpdateVerification.mode = 'error' })
  await check.click()
  await expect(section.getByText(/未能确认官方 Linux 版本/)).toBeVisible({ timeout: 50_000 })
  await expect(releasePage).toHaveCount(0)
  result.requests = await app.evaluate(() => globalThis.glassNewsUpdateVerification.requests)
  expect(result.requests.map(r => [r.mode, r.method, r.url]))
    .toEqual(['publicReplay', 'synthetic', 'error'].map(mode => [mode, 'GET', api]))
  pass('Simulated outage is distinct from no release and clears the stale link')
  expect(result.pageErrors).toEqual([])
} catch (error) {
  result.failure = String(error.stack ?? error)
  console.error(result.failure)
  process.exitCode = 1
} finally {
  await app?.close().catch(() => {})
  writeFileSync(join(out, 'linux-updates.json'), JSON.stringify(result, null, 2) + '\n')
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
}
