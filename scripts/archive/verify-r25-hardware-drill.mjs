import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import {
  bounded, cleanupProfile, closeApp, exec, launchApp, launchNativeRecovery, makeProfile, nativeProbe,
  readDbSample, root, safeError, saveReport, setProfileSettings, until, withReadOnlyDatabase,
} from '../r25-drill-runtime.mjs'

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const asset = 'R25 synthetic read-and-restore dossier'
const articleUrl = 'https://example.com/glassnews-r25-drill/story'
const imageUrl = 'https://example.com/glassnews-r25-drill/image.png'
const imageBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0fQAAAAASUVORK5CYII='

async function createDossier(page, title) {
  return bounded(page.evaluate(title => window.glassNewsDesktop.dossier.create({ title }), title), 12000, 'Dossier write')
}

function countDossier(profile, title) {
  return withReadOnlyDatabase(profile, db =>
    db.prepare('SELECT count(*) n FROM topic_dossiers WHERE title=?').get(title).n)
}

async function withApp(profile, action) {
  const run = await launchApp(profile)
  try { return await action(run) } finally { await closeApp(run) }
}

function seedCache(profile) {
  const db = new DatabaseSync(join(profile, 'glassnews.db'), { timeout: 2000 })
  try {
    const text = 'This is a deterministic synthetic article for the local R25 media-cache drill.'
    const blocks = [{ type: 'paragraph', text }, { type: 'image', originalUrl: imageUrl }]
    db.prepare(
      "INSERT INTO article_cache(url_hash,url,title,blocks_json,plain_text,status,fetched_at) VALUES(?,?,?,?,?,'ok',?)",
    ).run(hash(articleUrl).slice(0, 24), articleUrl, 'R25 controlled cache fixture', JSON.stringify(blocks), text, new Date().toISOString())
  } finally { db.close() }
}

async function induceAssetFault(run, profile, title) {
  return bounded(run.app.evaluate(async ({ app, BrowserWindow }, { profile, title }) => {
    const { resolve } = process.getBuiltinModule('node:path')
    if (resolve(app.getPath('userData')).toLowerCase() !== profile.toLowerCase()) throw Error('Unsafe fault profile')
    const file = resolve(profile, 'glassnews.db').toLowerCase()
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
    const original = DatabaseSync.prototype.prepare
    const faults = []
    let limitRestored = true
    // Trip real SQLITE_FULL via the exact test INSERT on the live SQLite handle. Neither production
    // source nor other connections gain an injection API. Reset the cap even when SQLite throws.
    DatabaseSync.prototype.prepare = function (sql) {
      const stmt = original.call(this, sql)
      if (!/^\s*INSERT INTO topic_dossiers\b/.test(sql) ||
          resolve(this.location('main') ?? '').toLowerCase() !== file) return stmt
      const db = this
      const run = stmt.run
      stmt.run = function (...values) {
        if (values[1] !== title) return run.apply(this, values)
        const oldCap = Number(original.call(db, 'PRAGMA max_page_count').get().max_page_count)
        const pages = Number(original.call(db, 'PRAGMA page_count').get().page_count)
        const free = Number(original.call(db, 'PRAGMA freelist_count').get().freelist_count)
        const pageSize = Number(original.call(db, 'PRAGMA page_size').get().page_size)
        const bytes = (free + 4) * pageSize
        if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 8 * 1024 * 1024) throw Error('Unsafe fault fixture allocation')
        db.exec('PRAGMA max_page_count=' + pages)
        try {
          // This INSERT is atomic. It cannot allocate the additional pages required.
          original.call(db, 'INSERT INTO schema_meta VALUES (?,zeroblob(?))').run('r25-drill-full', bytes)
          throw Error('The isolated page cap did not produce SQLITE_FULL')
        } catch (error) {
          faults.push(Number(error.errcode) & 255)
          throw error
        } finally {
          db.exec('PRAGMA max_page_count=' + oldCap)
          limitRestored &&= Number(original.call(db, 'PRAGMA max_page_count').get().max_page_count) === oldCap
        }
      }
      return stmt
    }
    let result
    try {
      const code = '(async () => { try { await window.glassNewsDesktop.dossier.create({ title: ' +
        JSON.stringify(title) + ' }); return { rejected: false }; } catch (error) { return { rejected: true, message: String(error.message) }; } })()'
      result = await BrowserWindow.getAllWindows().find(win => win.isVisible()).webContents.executeJavaScript(code)
    } finally { DatabaseSync.prototype.prepare = original }
    return { ...result, faults, limitRestored }
  }, { profile, title }), 16000, 'Controlled SQLITE_FULL injection')
}

async function cacheMedia(run, profile) {
  return bounded(run.app.evaluate(async ({ app, BrowserWindow, session }, data) => {
    if (app.getPath('userData').toLowerCase() !== data.profile.toLowerCase()) throw Error('Unsafe cache fixture profile')
    const part = session.fromPartition('glassnews-net')
    const descriptor = Object.getOwnPropertyDescriptor(part, 'fetch')
    const original = part.fetch
    let fixtureRequests = 0
    part.fetch = (input, ...args) => {
      if (String(input) !== data.imageUrl) return original.call(part, input, ...args)
      fixtureRequests += 1
      return Promise.resolve(new Response(Buffer.from(data.imageBase64, 'base64'), {
        status: 200, headers: { 'content-type': 'image/png' },
      }))
    }
    try {
      const code = 'window.glassNewsDesktop.offlineCacheArticle({ url: ' + JSON.stringify(data.articleUrl) + ' })'
      const result = await BrowserWindow.getAllWindows().find(win => win.isVisible()).webContents.executeJavaScript(code)
      return { ok: result.ok, mediaCount: result.mediaCount, fixtureRequests }
    } finally {
      if (descriptor) Object.defineProperty(part, 'fetch', descriptor)
      else delete part.fetch
    }
  }, { profile, articleUrl, imageUrl, imageBase64 }), 16000, 'Offline image cache comparison')
}

async function storageDrill(row) {
  const profile = makeProfile()
  try {
    await withApp(profile, async (run) => {
      row.evidence = { method: 'controlled-fault-injection', boundary: 'private SQLite page cap; no physical disk fill' }
      const evidence = row.evidence
      seedCache(profile)
      const failureTitle = 'R25 controlled fault: do not persist'
      const failed = await induceAssetFault(run, profile, failureTitle)
      evidence.engineCodes = failed.faults
      evidence.rejection = safeError(failed.message ?? '')
      assert.deepEqual(failed.faults, [13, 13], 'Expected SQLITE_FULL on original write and its retry')
      assert.equal(failed.limitRestored, true, 'Unexpected SQLite page cap left behind')
      assert.ok(failed.rejected && /disk is full|SQLITE_FULL/i.test(failed.message), 'User-asset error was not propagated')
      assert.equal(countDossier(profile, failureTitle), 0, 'Failed dossier was written')
      const alert = run.page.getByRole('alert').filter({ hasText: 'SQLITE_FULL' })
      await alert.waitFor({ timeout: 10000 })
      evidence.faultBanner = true

      // With the SQLite cap already restored, a valid image is still not written while
      // the application's fault flag is set. Compare the identical fixture after recovery.
      const image = join(profile, 'offline-media', hash(imageUrl) + '.png')
      const blocked = await cacheMedia(run, profile)
      evidence.faultedCache = blocked
      assert.deepEqual(blocked, { ok: true, mediaCount: 0, fixtureRequests: 1 })
      assert.equal(existsSync(image), false, 'Faulted media cache unexpectedly wrote an image')

      await alert.getByRole('button', { name: 'Retry', exact: true }).click({ timeout: 10000 })
      await alert.waitFor({ state: 'hidden', timeout: 10000 })
      const fault = await run.page.evaluate(() => window.glassNewsDesktop.stability.state().fault)
      assert.equal(fault, '', 'Writable profile did not clear the storage fault')
      const revived = await createDossier(run.page, asset)
      assert.ok(revived.id && countDossier(profile, asset) === 1, 'Asset writes failed to recover')
      const saved = await cacheMedia(run, profile)
      evidence.recoveredCache = saved
      assert.deepEqual(saved, { ok: true, mediaCount: 1, fixtureRequests: 1 })
      assert.equal(hash(readFileSync(image)), hash(Buffer.from(imageBase64, 'base64')), 'Recovered cache bytes do not match fixture')
      evidence.faultCleared = true
      evidence.assetWriteRestored = true
    })
  } finally { cleanupProfile(profile) }
}

function autoBackupIn(profile) {
  const folder = join(profile, 'auto-backups')
  if (!existsSync(folder)) return undefined
  const names = readdirSync(folder).filter(x => /^glassnews-auto-[\dTZ-]+\.json$/.test(x))
  if (!names.length) return undefined
  assert.equal(names.length, 1, 'Expected one isolated scheduled backup')
  return join(folder, names[0])
}

function closedDbHashes(profile) {
  return Object.fromEntries(['', '-wal', '-shm', '-journal'].map(suffix => {
    const path = join(profile, 'glassnews.db' + suffix)
    return [suffix || 'db', existsSync(path) ? hash(readFileSync(path)) : null]
  }))
}

async function nativeAction(run, profile, action) {
  const result = await nativeProbe(['-DialogAction', action, '-LauncherId', String(run.child.pid), '-IsolatedProfile', profile])
  assert.deepEqual(result, { action, observed: true }, 'Missing owned native dialog/window action: ' + action)
  return result.action
}

async function recoveryDrill(row) {
  const profile = makeProfile()
  let child
  const evidence = row.evidence = { nativeActions: [] }
  try {
    // Seed one synthetic user asset, then enable production automatic backup for the next
    // startup. No exported payload is forged and no file chooser or real profile is used.
    const id = await withApp(profile, async ({ page }) => (await createDossier(page, asset)).id)
    assert.ok(id && countDossier(profile, asset) === 1, 'Failed to seed the new isolated database')
    setProfileSettings(profile, { autoBackup: true })
    const backup = await withApp(profile, () => until(() => autoBackupIn(profile), 68000, 'Scheduled Backup v4 file'))
    const payload = JSON.parse(readFileSync(backup, 'utf8'))
    assert.equal(payload.schemaVersion, 4, 'Generated automatic backup is not schema v4')
    assert.ok(payload.data.dossiers?.topicDossiers?.some(row => row.id === id && row.title === asset),
      'Generated backup did not actually contain the seeded asset')
    evidence.backupSchema = 4

    // Corrupt only the header of the closed temporary database.
    const dbPath = join(profile, 'glassnews.db')
    const bytes = readFileSync(dbPath)
    assert.ok(bytes.subarray(0, 16).equals(Buffer.from('SQLite format 3\0')), 'Expected a healthy SQLite header before the exercise')
    bytes.fill(0x58, 0, 16)
    writeFileSync(dbPath, bytes)
    const corrupted = closedDbHashes(profile)

    child = launchNativeRecovery(profile)
    evidence.nativeActions.push(await nativeAction(child, profile, 'Cancel'))
    assert.equal((await child.waitForExit('Cancel recovery')).code, 0)
    assert.deepEqual(closedDbHashes(profile), corrupted, 'Cancel changed the corrupt database or sidecars')
    evidence.cancelUnchanged = true
    evidence.corruptDatabaseSha256 = corrupted.db

    child = launchNativeRecovery(profile)
    evidence.nativeActions.push(await nativeAction(child, profile, 'Restore'))
    evidence.nativeActions.push(await nativeAction(child, profile, 'Confirm'))
    await until(() => existsSync(join(profile, '.session-running')), 28000, 'Startup after restore')
    evidence.nativeActions.push(await nativeAction(child, profile, 'Close'))
    assert.equal((await child.waitForExit('Close restored GlassNews')).code, 0)
    assert.equal(existsSync(join(profile, '.session-running')), false, 'Restored session did not close cleanly')

    const snapshots = join(profile, 'db-snapshots')
    const saved = readdirSync(snapshots).filter(name => name.startsWith('before-restore-'))
    assert.equal(saved.length, 1, 'Expected one before-restore preserved database')
    evidence.preservedDatabaseSha256 = hash(readFileSync(join(snapshots, saved[0], 'glassnews.db')))
    assert.equal(evidence.preservedDatabaseSha256, corrupted.db, 'Preserved database differs from the corrupted original')
    for (const [suffix, digest] of Object.entries(corrupted)) {
      if (suffix !== 'db' && digest !== null) {
        assert.equal(hash(readFileSync(join(snapshots, saved[0], 'glassnews.db' + suffix))), digest,
          'Preserved sidecar differs from the corrupted original')
      }
    }
    const final = readDbSample(profile, true)
    assert.equal(final.schemaVersion, 23)
    assert.deepEqual(final.integrity, ['ok'])
    assert.equal(countDossier(profile, asset), 1, 'Backup asset not restored')
    const retained = withReadOnlyDatabase(profile, db =>
      db.prepare('SELECT count(*) n FROM topic_dossiers WHERE id=? AND title=?').get(id, asset).n)
    assert.equal(retained, 1, 'Restored row identity differs from the backup')
    evidence.restoredSchema = final.schemaVersion
    evidence.integrity = final.integrity
    evidence.assetRestored = true
  } finally {
    if (child && child.child.exitCode === null && child.child.signalCode === null) await child.terminateOwnedTree()
    cleanupProfile(profile)
  }
}

async function runSoak(minutes, row) {
  let failure
  try {
    const { stdout } = await exec(process.execPath, ['scripts/soak-r25.mjs', '--minutes', String(minutes)], {
      cwd: root, windowsHide: true, timeout: minutes * 60000 + 180000, maxBuffer: 512 * 1024,
    })
    process.stdout.write(stdout)
  } catch (error) { failure = safeError(error.stderr || error.stdout || error) }
  const file = join(root, 'artifacts', 'r25', 'soak-report.json')
  if (existsSync(file)) {
    const soak = JSON.parse(readFileSync(file, 'utf8'))
    if (soak.durationMs === minutes * 60000 && Date.parse(soak.startedAt) >= row.startedAtMs) {
      row.evidence = {
        report: 'artifacts/r25/soak-report.json', samples: soak.samples.length, observedMs: soak.observedMs,
        checks: soak.checks, steadyGrowth: soak.steadyGrowth, error: soak.error,
      }
    }
  }
  assert.ok(!failure && row.evidence?.checks && Object.values(row.evidence.checks).every(Boolean),
    failure || 'This soak run did not produce a passing report')
}

const skip = (name, reason) => ({ name, status: 'NOT_RUN', reason })

async function automaticMode(report) {
  const steps = [
    ['isolated-storage-fault', storageDrill],
    ['native-corrupt-database-recovery', recoveryDrill],
    ['three-minute-real-soak', row => runSoak(3, row)],
  ]
  for (const [name, check] of steps) {
    if (report.steps.some(row => row.status === 'FAIL')) report.steps.push(skip(name, 'Previous automatic drill failed. Desktop tests are serial.'))
    else await reportStep(report, name, check)
  }
  for (const name of ['physical-sleep-15-minutes', 'physical-network-loss-return', 'two-hour-soak']) {
    report.steps.push(skip(name, 'Use -Interactive; no physical action was performed.'))
  }
}

async function reportStep(report, name, check) {
  const startedAtMs = Date.now()
  const row = { name, status: 'FAIL', startedAtMs }
  report.steps.push(row)
  try {
    await check(row)
    if (row.status !== 'NOT_RUN') row.status = 'PASS'
  } catch (error) { row.error = safeError(error) }
  row.elapsedMs = Date.now() - startedAtMs
  console.log(row.status + ' ' + name + (row.error ? ': ' + row.error : row.reason ? ': ' + row.reason : ''))
}

function timeline(profile, since) {
  const sinceIso = new Date(since).toISOString()
  const data = withReadOnlyDatabase(profile, db => ({
    catchupAt: db.prepare("SELECT created_at FROM stability_events WHERE kind='resume-catchup' AND created_at>=? ORDER BY created_at")
      .all(sinceIso).map(x => x.created_at),
    lastSourceSuccessAt: db.prepare('SELECT MAX(last_success_at) time FROM (SELECT last_success_at FROM feeds UNION ALL SELECT last_success_at FROM source_adapters_state)')
      .get().time ?? null,
  }))
  const log = join(profile, 'logs', 'main.log')
  // Keep only time and outcome, never article content, settings, network headers or absolute paths.
  const matches = existsSync(log) ? [...readFileSync(log, 'utf8')
    .matchAll(/^\[([^\]]+)\] \[(INFO|WARN)\] background sync (completed|failed)\b/gm)] : []
  data.backgroundSync = matches.filter(match => match[1] >= sinceIso).map(match => ({ at: match[1], state: match[3] }))
  return data
}

async function observePhysicalSignals(run) {
  await bounded(run.app.evaluate(({ powerMonitor, net }) => {
    const log = [{ kind: 'online', at: Date.now(), online: net.isOnline() }]
    const push = (event) => { if (log.length >= 128) log.shift(); log.push(event) }
    powerMonitor.on('suspend', () => push({ kind: 'suspend', at: Date.now() }))
    powerMonitor.on('resume', () => push({ kind: 'resume', at: Date.now() }))
    let last = net.isOnline()
    const timer = setInterval(() => {
      const current = net.isOnline()
      if (current !== last) {
        last = current
        push({ kind: 'online', at: Date.now(), online: current })
      }
    }, 500)
    timer.unref()
    globalThis.r25PhysicalSignals = () => ({ log: [...log], online: net.isOnline() })
  }), 12000, 'Attach isolated power and network observers')
}

async function signals(run) {
  return bounded(run.app.evaluate(() => globalThis.r25PhysicalSignals()), 10000, 'Read isolated physical event log')
}

async function userStep(rl, text, maximumMs) {
  try {
    const answer = (await rl.question(text + ' [Enter when done, s to skip] ', { signal: AbortSignal.timeout(maximumMs) })).trim()
    return answer.toLowerCase() !== 's'
  } catch (error) {
    if (error.name !== 'AbortError') throw error
    return false
  }
}

function missed(row, reason) {
  row.status = 'NOT_RUN'
  row.reason = reason
}

async function requireSingleCatchup(profile, at, maxDelayMs, row) {
  // Measure after the end of the allowed jitter window, even when the operator
  // presses Enter promptly. Check the event ledger for duplicate refresh starts.
  await delay(Math.max(0, at + maxDelayMs + 2000 - Date.now()))
  const observed = timeline(profile, at)
  row.evidence = { ...row.evidence, ...observed }
  assert.equal(observed.catchupAt.length, 1, 'Expected one, not zero or multiple, catch-up refresh starts')
  const delayMs = Date.parse(observed.catchupAt[0]) - at
  row.evidence.catchupDelayMs = delayMs
  assert.ok(delayMs >= 1200 && delayMs <= maxDelayMs, 'Catch-up fell outside the staggered time window')
}

async function interactiveMode(report) {
  assert.ok(process.stdin.isTTY, 'Interactive mode requires a local PowerShell terminal and physical operator')
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  console.log('GlassNews R25: this creates a clean temporary test library. Do not open your regular library or paste keys.')
  const profile = makeProfile({ live: true })
  try {
    await withApp(profile, async run => {
      await observePhysicalSignals(run)
      await reportStep(report, 'physical-sleep-15-minutes', async row => {
        const start = Date.now()
        const completed = await userStep(
          rl, 'Put Windows to sleep by closing the lid or using Sleep; leave it asleep for at least 15 minutes, then wake it.',
          65 * 60000,
        )
        if (!completed) return missed(row, 'Sleep step was skipped or timed out.')
        const trace = (await signals(run)).log.filter(event => event.at >= start)
        const suspended = trace.find(event => event.kind === 'suspend')
        const resumed = suspended && trace.find(event => event.kind === 'resume' && event.at >= suspended.at)
        row.evidence = { power: trace.filter(event => event.kind !== 'online') }
        assert.ok(suspended && resumed, 'Windows did not report both suspend and resume')
        row.evidence.suspendedMs = resumed.at - suspended.at
        assert.ok(row.evidence.suspendedMs >= 15 * 60000, 'Observed sleep was less than 15 minutes')
        await requireSingleCatchup(profile, resumed.at, 10000, row)
      })

      await reportStep(report, 'physical-network-loss-return', async row => {
        const audio = run.page.locator('[data-broadsheet-audio-bar]')
        const playing = audio.getByRole('button', { name: 'Pause', exact: true })
        const paused = audio.getByRole('button', { name: 'Resume', exact: true })
        const prepared = await userStep(
          rl, 'While online, start reading aloud a long article in the isolated GlassNews window, then press Enter while Pause is showing.',
          5 * 60000,
        )
        if (!prepared || !await playing.isVisible()) return missed(row, 'No active listening session was observed before disconnect.')
        const start = Date.now()
        assert.equal((await signals(run)).online, true, 'Windows was not online before disconnect')
        const baseline = timeline(profile, start)
        const disconnected = await userStep(
          rl, 'Turn off Wi-Fi or enable Airplane mode yourself. Stay offline for at least 10 seconds before pressing Enter.',
          5 * 60000,
        )
        if (!disconnected) return missed(row, 'Physical disconnect was skipped or timed out; reconnect Windows yourself.')
        const off = await signals(run)
        const lost = off.log.find(x => x.kind === 'online' && !x.online && x.at >= start)
        const observedOfflinePause = await paused.isVisible()
        const offlineSuccess = timeline(profile, start)
        row.evidence = { networkInApp: off.log.filter(event => event.kind === 'online' && event.at >= start),
          observedOfflinePause, offlineReported: !off.online,
          sourceTimestampBefore: baseline.lastSourceSuccessAt,
          sourceTimestampWhileOffline: offlineSuccess.lastSourceSuccessAt,
          networkLostAt: lost?.at,
        }
        // Always tell the physical operator to restore their own connection, also on failed evidence.
        const reconnected = await userStep(
          rl, 'Restore Wi-Fi / disable Airplane mode yourself. Press Enter once Windows has reconnected.',
          5 * 60000,
        )
        if (!reconnected) return missed(row, 'Physical reconnection was skipped or timed out; verify Windows is connected.')
        const on = await signals(run)
        const gained = lost && on.log.find(x => x.kind === 'online' && x.online && x.at > lost.at)
        row.evidence.networkInApp = on.log.filter(event => event.kind === 'online' && event.at >= start)
        assert.ok(lost && gained && !off.online && on.online && gained.at - lost.at >= 10000,
          'Did not observe a real offline interval of at least 10 seconds followed by recovery')
        assert.equal(offlineSuccess.lastSourceSuccessAt, baseline.lastSourceSuccessAt,
          'A source success timestamp advanced during the isolation check')
        assert.ok(observedOfflinePause, 'The visible audio player did not show Resume while offline')
        await requireSingleCatchup(profile, gained.at, 15000, row)
      })
    })
    // The physical-bridge Electron has closed normally before the two-hour soak starts.
    await reportStep(report, 'two-hour-soak', async row => {
      if (!await userStep(rl, 'Run a separate two-hour GlassNews soak now? Keep the computer awake throughout.', 5 * 60000)) {
        return missed(row, 'Operator did not start the two-hour run.')
      }
      await runSoak(120, row)
    })
  } finally {
    rl.close()
    cleanupProfile(profile)
  }
}

function writeChecklist(report) {
  const path = join(root, 'docs', 'design', 'r25', 'hardware-drill-checklist.md')
  const begin = '<!-- R25-INTERACTIVE-BEGIN -->'
  const end = '<!-- R25-INTERACTIVE-END -->'
  const previous = existsSync(path) ? readFileSync(path, 'utf8') : ''
  const start = previous.indexOf(begin)
  const finish = previous.indexOf(end)
  assert.equal(start < 0, finish < 0, 'Unpaired interactive checklist markers')
  assert.ok(start < 0 || finish > start, 'Invalid interactive checklist marker order')
  const block = [
    begin, '### Latest observed interactive drill', '',
    'Run at ' + report.startedAt + '. See the evidence in `artifacts/r25/hardware-drill-report.json`.', '',
    '| Check | Result | Observation |',
    '| --- | --- | --- |',
    ...report.steps.map(row => '| ' + row.name + ' | ' + row.status + ' | ' +
      (row.error || row.reason || 'Measured in an isolated profile; see report.').replace(/\|/g, '/').replace(/[\r\n]/g, ' ') + ' |'),
    '', end,
  ].join('\n').replace(/\\\x60/g, '\x60')
  const updated = start < 0 ? (previous.trimEnd() + '\n\n' + block + '\n') :
    previous.slice(0, start) + block + previous.slice(finish + end.length)
  writeFileSync(path, updated)
}

const interactive = process.argv.includes('--interactive')
const report = { mode: interactive ? 'interactive-physical' : 'automatic-isolated', startedAt: new Date().toISOString(), steps: [] }
try {
  assert.equal(process.platform, 'win32', 'R25 hardware drill requires Windows')
  assert.deepEqual(process.argv.slice(2), interactive ? ['--interactive'] : [], 'Unexpected drill argument')
  if (interactive) await interactiveMode(report)
  else await automaticMode(report)
} catch (error) {
  report.error = safeError(error)
  console.error(report.error)
}
report.status = report.error || report.steps.some(step => step.status === 'FAIL') ? 'FAIL'
  : report.steps.some(step => step.status === 'PASS') ? 'PASS' : 'NOT_RUN'
report.finishedAt = new Date().toISOString()
saveReport('hardware-drill-report.json', report)
if (interactive && report.steps.length) writeChecklist(report)
console.log(report.status + ' R25 hardware drill. See artifacts/r25/hardware-drill-report.json.')
if (report.status === 'FAIL') process.exitCode = 1
