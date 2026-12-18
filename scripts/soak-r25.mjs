import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import {
  bounded, cleanupProfile, closeApp, launchApp, makeProfile, nativeProbe,
  readDbSample, safeError, saveReport,
} from './r25-drill-runtime.mjs'

export function parseSoakArgs(args) {
  let durationMs = 2 * 60 * 60 * 1000
  let intervalSec = 30
  let hasDuration = false
  let hasInterval = false
  let packaged = false
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i]
    if (flag === '--packaged' && !packaged) { packaged = true; continue }
    if (!['--hours', '--minutes', '--interval-sec'].includes(flag) || !/^[1-9]\d*$/.test(args[i + 1] ?? '')) {
      throw new Error('Expected --hours N or --minutes N, optional --interval-sec N and --packaged; positive integer values only')
    }
    const value = Number(args[++i])
    if (flag === '--interval-sec') {
      assert.ok(!hasInterval && value >= 5 && value <= 300, '--interval-sec must occur once and be 5–300')
      hasInterval = true
      intervalSec = value
    } else {
      assert.ok(!hasDuration, 'Choose exactly one duration option')
      hasDuration = true
      durationMs = value * (flag === '--hours' ? 3600000 : 60000)
      assert.ok(durationMs <= 24 * 3600000, 'Duration must not exceed 24 hours')
    }
  }
  const warmupMs = Math.min(30000, Math.floor(durationMs / 5))
  assert.ok(intervalSec * 1000 <= durationMs - warmupMs, 'Need at least two separate post-warm-up samples')
  return { durationMs, intervalMs: intervalSec * 1000, warmupMs, packaged }
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const i = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2
}

export function soakVerdict(samples, final, exitCode, sentinelExists) {
  assert.ok(samples.length >= 2, 'Insufficient independent steady-state samples')
  const n = Math.min(3, Math.floor(samples.length / 2))
  const initial = median(samples.slice(0, n).map(s => s.mainRssBytes + s.rendererRssBytes))
  const ending = median(samples.slice(-n).map(s => s.mainRssBytes + s.rendererRssBytes))
  assert.ok(initial > 0 && ending > 0, 'Missing measured Electron process RSS')
  const steadyGrowth = ending / initial - 1
  const maxStabilityEvents = Math.max(final.stabilityEvents, ...samples.map(s => s.stabilityEvents))
  const maxHealthSnapshots = Math.max(final.healthSnapshots, ...samples.map(s => s.healthSnapshots))
  const checks = {
    gracefulExit: exitCode === 0,
    sentinelCleared: !sentinelExists,
    rssWithin25Percent: steadyGrowth <= 0.25,
    stabilityWithin500: maxStabilityEvents <= 500,
    snapshotsWithin400: maxHealthSnapshots <= 400,
    sqlite23: final.schemaVersion === 23,
    databaseIntegrity: final.integrity?.length === 1 && final.integrity[0] === 'ok',
  }
  return { checks, steadyGrowth, baselineRssBytes: initial, endRssBytes: ending, medianWindow: n,
    maxStabilityEvents, maxHealthSnapshots, passed: Object.values(checks).every(Boolean) }
}

async function measureRss(run, profile) {
  const reading = await bounded(run.app.evaluate(({ app, BrowserWindow }) => {
    const metrics = app.getAppMetrics()
    return {
      profile: app.getPath('userData'),
      mainPid: process.pid,
      browserPid: metrics.find(x => x.type === 'Browser')?.pid,
      mainRssBytes: process.memoryUsage().rss,
      rendererPids: [...new Set([
        ...metrics.filter(x => x.type === 'Tab' || x.type === 'Renderer').map(x => x.pid),
        ...BrowserWindow.getAllWindows().map(w => w.webContents.getOSProcessId()),
      ])].filter(pid => pid > 0),
    }
  }), 10000, 'Read Electron process metrics')
  // Playwright's Windows launcher can be a wrapper PID, so verify the actual
  // Browser PID as reported by the live app and re-check that app's temp profile.
  assert.equal(resolve(reading.profile).toLowerCase(), profile.toLowerCase(), 'Process metrics came from another profile')
  assert.ok(reading.mainPid === reading.browserPid && reading.mainRssBytes > 0 && reading.rendererPids.length > 0 &&
    !reading.rendererPids.includes(reading.mainPid), 'Expected verified Browser and renderer processes in the isolated app')
  const ids = [reading.mainPid, ...reading.rendererPids]
  const rows = await nativeProbe(['-Metrics', '-ProcessIdsCsv', ids.join(',')], 12000)
  const measurements = new Map(rows.map(row => [row.pid, row.rssBytes]))
  assert.ok(ids.every(pid => Number.isSafeInteger(measurements.get(pid)) && measurements.get(pid) > 0),
    'A sampled Electron process was missing from Windows working-set metrics')
  return {
    mainRssBytes: reading.mainRssBytes,
    mainWindowsWorkingSetBytes: measurements.get(reading.mainPid),
    rendererRssBytes: reading.rendererPids.reduce((n, pid) => n + measurements.get(pid), 0),
    renderers: reading.rendererPids.length,
  }
}

export async function runSoak(options) {
  const { durationMs, intervalMs, warmupMs, packaged } = options
  const report = {
    startedAt: new Date().toISOString(), form: packaged ? 'win-unpacked' : 'dev',
    scope: 'isolated Electron userData; foreground renderer and real SQLite',
    durationMs, intervalMs, warmupMs, memoryMethod: 'main RSS from Electron process.memoryUsage(); renderer working set from Win32_Process', samples: [],
    status: 'FAIL',
  }
  let profile, run, exited
  try {
    profile = makeProfile({ live: true })
    run = await launchApp(profile, packaged)
    const started = performance.now()
    const end = started + durationMs
    let due = started + warmupMs
    for (;;) {
      await delay(Math.max(0, due - performance.now()))
      const sample = {
        elapsedMs: Math.round(performance.now() - started),
        ...(await measureRss(run, profile)),
        ...readDbSample(profile),
      }
      report.samples.push(sample)
      console.log('R25 soak sample +' + Math.round(sample.elapsedMs / 1000) + 's; RSS=' +
        Math.round((sample.mainRssBytes + sample.rendererRssBytes) / 1048576) + ' MiB')
      if (due === end) break
      // No back-filled measurements after a stalled process or skipped interval.
      due = Math.min(end, Math.max(due + intervalMs, performance.now() + 1000))
    }
    report.observedMs = Math.round(performance.now() - started)
    report.exitCode = await closeApp(run)
    exited = true
    report.sentinelRemaining = existsSync(join(profile, '.session-running'))
    report.finalDb = readDbSample(profile, true)
    const terminal = report.samples.at(-1)
    assert.ok(terminal.elapsedMs >= durationMs - 100, 'Final live sample is before the requested run duration')
    Object.assign(report, soakVerdict(report.samples, report.finalDb, report.exitCode, report.sentinelRemaining))
    report.status = report.passed ? 'PASS' : 'FAIL'
  } catch (error) {
    report.error = safeError(error)
  } finally {
    if (run && !exited && run.child.exitCode === null && run.child.signalCode === null) {
      try { await closeApp(run) } catch (error) { report.cleanupError = safeError(error) }
    }
    if (profile && (!run || run.child.exitCode !== null || run.child.signalCode !== null)) {
      try { cleanupProfile(profile) } catch (error) { report.cleanupError = safeError(error) }
    }
    if (report.cleanupError) report.status = 'FAIL'
    report.finishedAt = new Date().toISOString()
    saveReport('soak-report.json', report)
  }
  return report
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === resolve(process.argv[1]).toLowerCase()) {
  try {
    const report = await runSoak(parseSoakArgs(process.argv.slice(2)))
    console.log(report.status + ' R25 soak. See artifacts/r25/soak-report.json.')
    if (report.error) console.error(report.error)
    if (report.status !== 'PASS') process.exitCode = 1
  } catch (error) {
    console.error(safeError(error))
    process.exitCode = 1
  }
}
