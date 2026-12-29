import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const root = realpathSync(fileURLToPath(new URL('../..', import.meta.url)))
const release = resolve(root, process.env.GLASSNEWS_RELEASE_DIR || 'release')
const unpacked = join(release, 'win-unpacked')
const portable = join(release, 'GlassNews-Portable-0.1.2-x64.exe')
const temp = realpathSync(tmpdir())
const probe = join(root, 'scripts', 'verify-r25-window-shell.ps1')
const devOnly = process.argv.slice(2).includes('--dev-only')
const report = { mode: devOnly ? 'dev-only' : 'three-forms', checks: [] }
let reportError

const forms = [
  {
    name: 'dev',
    id: 'com.glassnews.app.dev',
    exe: join(root, 'node_modules', 'electron', 'dist', 'electron.exe'),
    asset: join(root, 'build', 'icon.ico'),
    appArgs: [root],
  },
  {
    name: 'win-unpacked',
    id: 'com.glassnews.app',
    exe: join(unpacked, 'GlassNews.exe'),
    asset: join(unpacked, 'resources', 'build', 'icon.ico'),
    appArgs: [],
  },
  { name: 'portable', id: 'com.glassnews.app.portable', exe: portable, asset: portable, appArgs: [] },
].slice(0, devOnly ? 1 : undefined)

function normalized(path) {
  return win32.normalize(path.replace(/^"|"$/g, '')).toLowerCase()
}

function repoRelative(path) {
  return relative(root, path).replace(/\\/g, '/')
}

function sanitize(text) {
  return String(text).split(root).join('<repo>').split(temp).join('<temp>')
}

function childEnvironment() {
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (/^(ELECTRON_RUN_AS_NODE|ELECTRON_RENDERER_URL|GLASSNEWS_UPDATE_FEED_URL|PORTABLE_EXECUTABLE_.*)$/i.test(key)) {
      delete env[key]
    }
  }
  return {
    ...env,
    GLASSNEWS_DISABLE_TRAY: '1',
    GLASSNEWS_DISABLE_SHELL_SHORTCUT: '1',
    GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1',
  }
}

function waitFor(promise, milliseconds) {
  let timer
  return Promise.race([
    promise,
    new Promise((resolve) => { timer = setTimeout(resolve, milliseconds) }),
  ]).finally(() => clearTimeout(timer))
}

function runProbe(action, pid, profile, form, seconds) {
  const args = [
    '-NoProfile', '-File', probe, '-Mode', action, '-LauncherId', String(pid),
    '-IsolatedProfile', profile, '-TimeoutSeconds', String(seconds),
  ]
  if (form.name === 'portable') args.push('-Portable')
  return exec('pwsh.exe', args, { cwd: root, windowsHide: true, timeout: (seconds + 15) * 1000 })
}

function verifyDetails(form, details) {
  assert.equal(details.AppId, form.id, 'PKEY_AppUserModel_ID mismatch')
  assert.equal(details.RelaunchDisplayName, 'GlassNews', 'PKEY_AppUserModel_RelaunchDisplayNameResource mismatch')
  const [, iconPath, index] = details.RelaunchIcon.match(/^(.*),(\d+)$/) ?? []
  assert.ok(iconPath && index === '0', 'PKEY_AppUserModel_RelaunchIconResource lacks its index 0')
  assert.ok(normalized(iconPath) === normalized(form.asset), 'RelaunchIconResource is not the expected GlassNews asset')
  const commandPaths = [...details.RelaunchCommand.matchAll(/"([^"]+)"/g)].map((match) => match[1])
  assert.equal(commandPaths.map((path) => '"' + path + '"').join(' '), details.RelaunchCommand, 'Malformed RelaunchCommand')
  const expectedCommand = [form.exe, ...form.appArgs]
  assert.equal(commandPaths.length, expectedCommand.length, 'Wrong number of RelaunchCommand arguments')
  assert.ok(commandPaths.every((value, i) => normalized(value) === normalized(expectedCommand[i])), 'RelaunchCommand points at the wrong launcher')
  assert.equal(details.IconBig, true, 'WM_GETICON (ICON_BIG) returned zero')
  assert.equal(details.IconSmall, true, 'WM_GETICON (ICON_SMALL) returned zero')
  return {
    appUserModelId: details.AppId,
    relaunchIconResource: repoRelative(iconPath.replace(/^"|"$/g, '')) + ',' + index,
    relaunchCommand: commandPaths.map((path) => repoRelative(path) || '.'),
    relaunchDisplayName: details.RelaunchDisplayName,
    wmGetIcon: { big: details.IconBig, small: details.IconSmall },
  }
}

async function inspectForm(form, row) {
  const profile = mkdtempSync(join(temp, 'gn-r25-shell-'))
  const child = spawn(form.exe, [...form.appArgs, '--user-data-dir=' + profile], {
    cwd: root,
    env: childEnvironment(),
    stdio: 'ignore',
    // This is the actual desktop app under test, not a background helper.
    // STARTF_USESHOWWINDOW with SW_HIDE can suppress its first Windows HWND.
    windowsHide: false,
  })
  let closed
  const closedPromise = new Promise((resolve) => {
    child.once('error', (error) => resolve(closed = { error }))
    child.once('exit', (code, signal) => resolve(closed = { code, signal }))
  })
  let failed
  try {
    if (!child.pid) throw (await closedPromise).error ?? new Error('Isolated launcher did not start')
    const detail = await runProbe('Probe', child.pid, profile, form, 70)
    assert.ok(existsSync(join(profile, 'glassnews.db')), 'The launched app did not use its isolated database')
    Object.assign(row, verifyDetails(form, JSON.parse(detail.stdout)))
  } catch (error) {
    failed = error
  } finally {
    let cleanupError
    if (child.pid && !closed) {
      try {
        await runProbe('Close', child.pid, profile, form, 8)
      } catch (error) {
        if (!closed) cleanupError = error
      }
      const normal = await waitFor(closedPromise, 15_000)
      if (!normal && !closed) {
        try {
          const kill = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe')
          // Terminate only the still-running tree launched with this private test profile.
          await exec(kill, ['/PID', String(child.pid), '/T', '/F'], { timeout: 10_000, windowsHide: true })
          await waitFor(closedPromise, 5000)
        } catch (error) {
          if (!closed) cleanupError = error
        }
      }
      if (!normal || normal.code !== 0) {
        cleanupError ??= new Error('Isolated GlassNews did not close normally')
      }
    } else if (!failed) {
      cleanupError = new Error('Isolated GlassNews exited before normal close')
    }
    if ((!child.pid || closed) && !cleanupError && !failed) {
      // Guard the resolved target before deleting a newly created test profile.
      const resolved = realpathSync(profile)
      if (dirname(resolved) === temp && /^gn-r25-shell-[a-zA-Z0-9]+$/.test(basename(resolved))) {
        rmSync(resolved, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 })
      } else {
        cleanupError ??= new Error('Unsafe temporary profile cleanup target; left untouched')
      }
    }
    if (cleanupError) row.cleanupError = sanitize(cleanupError.message)
    failed ??= cleanupError
  }
  if (failed) throw failed
  row.status = 'PASS'
}

try {
  assert.equal(process.platform, 'win32', 'R25 window shell gate requires Windows')
  assert.ok(process.argv.slice(2).every((arg) => arg === '--dev-only'), 'Unknown shell gate argument')
  for (const form of forms) {
    for (const path of [form.exe, form.asset]) {
      assert.ok(existsSync(path), 'Missing shell gate input: ' + repoRelative(path))
    }
  }
  assert.ok(existsSync(resolve(root, 'out', 'main', 'index.js')), 'Run pnpm build first')
  for (const form of forms) {
    const row = { form: form.name, status: 'FAIL' }
    report.checks.push(row)
    await inspectForm(form, row)
    console.log('PASS ' + form.name + ' HWND AppUserModel + WM_GETICON')
  }
} catch (error) {
  reportError = sanitize(error.stderr || error.message)
  report.error = reportError
  process.exitCode = 1
} finally {
  const directory = join(root, 'artifacts', 'r25')
  mkdirSync(directory, { recursive: true })
  const path = join(directory, devOnly ? 'window-shell-dev-report.json' : 'window-shell-report.json')
  writeFileSync(path, JSON.stringify(report, null, 2) + '\n')
}
if (reportError) console.error('FAIL R25 window shell: ' + reportError)
