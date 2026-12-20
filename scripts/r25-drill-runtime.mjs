import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { _electron } from '@playwright/test'

export const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)))
export const tempRoot = realpathSync(tmpdir())
export const exec = promisify(execFile)
const probe = join(root, 'scripts', 'verify-r25-hardware-drill.ps1')

export function bounded(promise, milliseconds, label) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label + ' exceeded ' + milliseconds + ' ms')), milliseconds)
    }),
  ]).finally(() => clearTimeout(timer))
}

export async function until(read, timeoutMs, label, intervalMs = 200) {
  const end = performance.now() + timeoutMs
  do {
    const value = await read()
    if (value) return value
    await delay(intervalMs)
  } while (performance.now() < end)
  throw new Error(label + ' not observed within ' + timeoutMs + ' ms')
}

export function safeError(error) {
  // Include useful failure details without local absolute paths or arbitrary network URLs.
  return String(error instanceof Error ? error.message : error)
    .replaceAll(root, '<repo>').replaceAll(tempRoot, '<temp>')
    .replaceAll(root.replace(/\\/g, '/'), '<repo>').replaceAll(tempRoot.replace(/\\/g, '/'), '<temp>')
    .replace(/[A-Za-z]:[\\/][^\r\n"'<>|]*/g, '<local path>')
    .replace(/https?:\/\/[^\s"'<>]+/g, '<URL>').slice(0, 700)
}

export function saveReport(name, report) {
  assert.match(name, /^(?:soak-report|hardware-drill-report)\.json$/)
  const dir = join(root, 'artifacts', 'r25')
  mkdirSync(dir, { recursive: true })
  assert.equal(realpathSync(dir), dir, 'Report directory must not redirect outside the repository')
  writeFileSync(join(dir, name), JSON.stringify(report, null, 2) + '\n')
}

export function withReadOnlyDatabase(profile, read) {
  const path = join(profile, 'glassnews.db')
  const db = new DatabaseSync(path, { readOnly: true, timeout: 2000 })
  try { return read(db, path) } finally { db.close() }
}

export function readDbSample(profile, fullCheck = false) {
  return withReadOnlyDatabase(profile, (db, path) => {
    const rows = (table) => Number(db.prepare('SELECT count(*) n FROM ' + table).get().n)
    const bytes = (file) => statSync(file, { throwIfNoEntry: false })?.size ?? 0
    return {
      dbBytes: bytes(path), walBytes: bytes(path + '-wal'), shmBytes: bytes(path + '-shm'),
      stabilityEvents: rows('stability_events'), healthSnapshots: rows('health_snapshots'),
      ...(fullCheck ? {
        schemaVersion: Number(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get().value),
        integrity: db.prepare('PRAGMA integrity_check').all().map(row => row.integrity_check),
      } : {}),
    }
  })
}

export function isolatedSettings({ live = false, autoBackup = false } = {}) {
  return {
    appearance: { language: 'en-US' },
    desktop: { closeBehavior: 'quit', launchOnLogin: false },
    // This transient, uncommon shortcut never replaces the user's configured shortcut.
    shortcuts: { globalCapture: 'Control+Alt+Shift+F24' },
    sources: { refreshIntervalMin: live ? 30 : 0 },
    backup: { autoBackup: { enabled: autoBackup, cadence: 'daily', keepCount: 3 } },
  }
}

export function setProfileSettings(profile, options) {
  requireTestProfile(profile)
  writeFileSync(join(profile, 'settings.json'), JSON.stringify(isolatedSettings(options)))
}

export function makeProfile(options) {
  const profile = mkdtempSync(join(tempRoot, 'gn-r25-drill-'))
  setProfileSettings(profile, options)
  return profile
}

function requireTestProfile(profile) {
  assert.equal(profile, realpathSync(profile), 'Unexpected redirected test profile')
  assert.equal(dirname(profile), tempRoot, 'Expected a newly created direct temporary child')
  assert.match(basename(profile), /^gn-r25-drill-[a-zA-Z0-9]+$/)
}

export function cleanupProfile(profile) {
  requireTestProfile(profile)
  rmSync(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 })
}

function launchOptions(profile, packaged = false) {
  requireTestProfile(profile)
  assert.equal(process.platform, 'win32', 'R25 drill and soak are Windows gates')
  const release = resolve(root, process.env.GLASSNEWS_RELEASE_DIR || 'release')
  const exe = packaged
    ? join(release, 'win-unpacked', 'GlassNews.exe')
    : join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
  assert.ok(existsSync(exe), packaged ? 'Missing win-unpacked/GlassNews.exe under GLASSNEWS_RELEASE_DIR (default: release)' : 'Install repository dependencies first')
  assert.ok(packaged || existsSync(join(root, 'out', 'main', 'index.js')), 'Run pnpm build first')
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (/^(ELECTRON_RUN_AS_NODE|ELECTRON_RENDERER_URL|GLASSNEWS_UPDATE_FEED_URL|PORTABLE_EXECUTABLE_.*|NODE_ENV|NODE_OPTIONS|VITEST|PLAYWRIGHT_TEST)$/i.test(key)) delete env[key]
  }
  Object.assign(env, {
    GLASSNEWS_DISABLE_TRAY: '1',
    GLASSNEWS_DISABLE_SHELL_SHORTCUT: '1',
    GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1',
  })
  return { exe, args: [...(packaged ? [] : [root]), '--user-data-dir=' + profile], cwd: root, env }
}

function handleChild(child) {
  let result
  const exited = new Promise(resolve => {
    const finish = (state) => { result ??= state; resolve(result) }
    child.once('exit', (code, signal) => finish({ code, signal }))
    child.once('error', (error) => finish({ error }))
    if (child.exitCode !== null || child.signalCode !== null) finish({ code: child.exitCode, signal: child.signalCode })
  })
  async function terminateOwnedTree() {
    if (result || !child.pid) return
    const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe')
    await exec(taskkill, ['/PID', String(child.pid), '/T', '/F'], { timeout: 10000, windowsHide: true })
    await bounded(exited, 8000, 'Isolated process tree cleanup')
  }
  return {
    child, exited, terminateOwnedTree,
    get result() { return result },
    waitForExit: (label) => bounded(exited, 20000, label),
  }
}

export async function launchApp(profile, packaged = false) {
  const { exe, ...options } = launchOptions(profile, packaged)
  const app = await _electron.launch({ ...options, executablePath: exe, timeout: 50000 })
  const run = handleChild(app.process())
  try {
    const page = await app.firstWindow({ timeout: 35000 })
    await page.locator('main').first().waitFor({ timeout: 25000 })
    const actual = await bounded(app.evaluate(({ app }) => app.getPath('userData')), 10000, 'Verify Electron profile')
    assert.equal(resolve(actual).toLowerCase(), profile.toLowerCase(), 'Refusing to use a non-isolated Electron profile')
    assert.ok(existsSync(join(profile, '.session-running')), 'Isolated app session sentinel not created')
    return { ...run, app, page }
  } catch (error) {
    try { await closeApp({ ...run, app }) } catch { /* Keep the original readiness error. */ }
    throw error
  }
}

export function launchNativeRecovery(profile) {
  const { exe, args, cwd, env } = launchOptions(profile)
  return handleChild(spawn(exe, args, { cwd, env, stdio: 'ignore', windowsHide: false }))
}

export async function closeApp(run) {
  try {
    // app.close() invokes app.quit() through Chromium/Electron and awaits disconnection.
    if (run.child.exitCode === null && run.child.signalCode === null) await bounded(run.app.close(), 20000, 'Graceful Electron quit')
    const result = await run.waitForExit('Isolated Electron exit')
    assert.deepEqual(result, { code: 0, signal: null }, 'Isolated Electron did not exit normally')
    return result.code
  } catch (error) {
    await run.terminateOwnedTree()
    throw error
  }
}

export async function nativeProbe(args, timeout = 45000) {
  try {
    const { stdout } = await exec('pwsh.exe', ['-NoProfile', '-File', probe, ...args], {
      cwd: root, windowsHide: true, timeout,
    })
    return JSON.parse(stdout)
  } catch (error) {
    throw new Error(String(error.stderr || error.message).trim(), { cause: error })
  }
}
