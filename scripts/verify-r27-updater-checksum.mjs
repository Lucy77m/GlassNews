/**
 * R27 W2.2 · Windows 源码态实窗，先 pnpm build，再单独运行本脚本。
 * 仅回环 HTTP，文件内容是普通文本。只检查下载状态，不执行安装。
 */
import { createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect } from '@playwright/test'

if (process.platform !== 'win32') throw new Error('Requires Windows NSIS updater')

const root = mkdtempSync(join(tmpdir(), 'gn-r27-checksum-'))
const config = join(root, 'dev-app-update.yml')
writeFileSync(config, 'updaterCacheDirName: checksum-test\n')
const body = Buffer.from('GlassNews inert update fixture A')
const changed = Buffer.from('GlassNews inert update fixture B')
const sha512 = createHash('sha512').update(body).digest('base64')
const filename = 'checksum-fixture.exe'
const metadata = [
  'version: 9.9.9', 'files:', '  - url: ' + filename,
  '    sha512: ' + sha512, '    size: ' + body.length,
  'path: ' + filename, 'sha512: ' + sha512,
  "releaseDate: '2026-01-01T00:00:00.000Z'", '',
].join('\n')
let matches = false
let requests = 0
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname
  res.setHeader('Cache-Control', 'no-store')
  if (path === '/latest.yml') return res.end(metadata)
  if (path === '/' + filename) {
    requests++
    return res.end(matches ? body : changed)
  }
  res.writeHead(404).end()
})
await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(0, '127.0.0.1', resolve)
})
const userData = join(root, 'profile')
const env = {
  ...process.env, LOCALAPPDATA: root, GLASSNEWS_DISABLE_TRAY: '1',
  GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:' + server.address().port + '/',
}
delete env.ELECTRON_RUN_AS_NODE
let app
try {
  app = await electron.launch({ args: ['.', '--user-data-dir=' + userData], env })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  const profile = await app.evaluate(({ app }) => app.getPath('userData'))
  expect(profile).toBe(userData)
  // Only supply the missing development cache config. The service binds its own feed.
  await app.evaluate(({ app }, config) => {
    const require = process.getBuiltinModule('node:module').createRequire(app.getAppPath() + '/package.json')
    const updater = require('electron-updater').autoUpdater
    updater.updateConfigPath = config
    globalThis.checksumEvents = []
    updater.on('error', (error) => globalThis.checksumEvents.push(error.code))
    updater.on('update-downloaded', () => globalThis.checksumEvents.push('downloaded'))
  }, config)
  const state = await page.evaluate(() => window.glassNewsDesktop.updaterCheck())
  expect(state.status).toBe('available')
  expect(state.latestVersion).toBe('9.9.9')
  const flags = await app.evaluate(({ app }) => {
    const require = process.getBuiltinModule('node:module').createRequire(app.getAppPath() + '/package.json')
    const { autoDownload, autoInstallOnAppQuit, allowDowngrade } = require('electron-updater').autoUpdater
    return { autoDownload, autoInstallOnAppQuit, allowDowngrade }
  })
  expect(flags).toEqual({ autoDownload: false, autoInstallOnAppQuit: false, allowDowngrade: false })
  expect(requests).toBe(0)
  const download = () => page.evaluate(() => window.glassNewsDesktop.updaterDownload())
  const events = () => app.evaluate(() => globalThis.checksumEvents)
  const rejected = await download()
  expect(rejected.status, rejected.message).toBe('error')
  expect(await events()).toContain('ERR_CHECKSUM_MISMATCH')
  expect(await events()).not.toContain('downloaded')
  expect(requests).toBeGreaterThan(0)
  console.log('PASS · mismatched SHA-512 rejected, no update-downloaded')
  const before = requests
  matches = true
  const accepted = await download()
  expect(accepted.status, accepted.message).toBe('downloaded')
  expect(requests).toBeGreaterThan(before)
  expect(await events()).toContain('downloaded')
  console.log('PASS · same metadata, matching payload downloaded, no installation requested')
} finally {
  try { await app?.close() } finally { server.close() }
}
