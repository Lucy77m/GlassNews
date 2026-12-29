import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, rmSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, parse, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { rolldown } from 'rolldown'

/**
 * Exercise the packaged Windows app's normal v0.1.0 -> v0.1.2 startup.
 *
 * The original v13 migration is executed on a fresh database straight from
 * the public v0.1.0 Git tag, not made by relabeling a newer database. The only
 * legacy data written is this synthetic scenario. No source-profile argument,
 * account, old executable, or network is required for generating the fixture.
 */
const root = realpathSync(fileURLToPath(new URL('../..', import.meta.url)))
const oldCommit = '57e1bcc36114ccfcfae3ef803a47f17d5de4eb89'
const legacyPaths = {
  database: ['electron/backend/database.ts', '78b71ceb266a3f4cf3c04ac9198a660b6f55ecf8'],
  github: ['electron/backend/github-storage.ts', '99f9399028def5d5d6f3cd3b3df2073e4f6304bd'],
  reclassify: ['electron/backend/reclassify-v7.ts', '3e8f18e2769d7c00be98954d9aa7be5e26e5a2a6'],
}
const assets = {
  article: {
    id: 'gn-r28-v010-article', url: 'https://glassnews-upgrade.invalid/article',
    title: 'R28 synthetic v0.1.0 article', excerpt: 'Local fixture for v13 migration.',
    note: '\u5347\u7ea7\u6d4b\u8bd5: saved article note', platform: 'rss',
  },
  topic: { id: 'gn-r28-v010-topic', headline: 'R28 synthetic v0.1.0 topic' },
  feed: {
    id: 'gn-r28-v010-feed', url: 'https://glassnews-upgrade.invalid/feed.xml',
    title: 'R28 synthetic v0.1.0 subscription',
  },
  highlight: {
    id: 'gn-r28-v010-highlight', quote: 'Local fixture',
    note: '\u4fdd\u7559\u539f\u6ce8: highlight note', color: 'amber',
  },
}
// These fields exist in v0.1.0's src/settings/defaults.ts / schema.ts.
// Pick distinctive non-default appearance values to prove renderer hydration.
const oldSettings = {
  version: 1,
  appearance: {
    paperTheme: 'newsprint-burgundy', fontScale: 1.18, bodyLeading: 1.85,
    measureCh: 72, density: 'compact', startupView: 'realtime',
  },
  reminders: { inAppDueBanner: false, desktopNotifications: false },
  briefing: { enabled: false },
  sources: {
    rssCatalogVersion: 4, networkMode: 'cn-direct', refreshIntervalMin: 0,
    enabledPlatforms: Object.fromEntries(['weibo', 'zhihu', 'bilibili', 'cls', 'x', 'reddit', 'hn', 'rss'].map((site) => [site, false])),
    customRssUrls: [assets.feed.url], disabledCustomRssUrls: [assets.feed.url],
  },
  translation: { engineMigrationVersion: 1, engine: 'free-direct', autoTranslateListTitles: false, autoTranslateOnOpen: false },
  desktop: { closeBehavior: 'quit', launchAtLogin: false, startHiddenInTray: false },
  updates: { autoCheckOnStartup: false, includePrerelease: false },
  shortcuts: { globalCapture: 'Control+Alt+Shift+F24' },
  storage: { retentionDays: 90 },
}
const expectedAppearance = {
  paper: oldSettings.appearance.paperTheme, fontScale: String(oldSettings.appearance.fontScale),
  leading: String(oldSettings.appearance.bodyLeading), width: oldSettings.appearance.measureCh + 'ch',
  density: oldSettings.appearance.density,
}

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 512 * 1024, windowsHide: true })
}

async function makeOriginalSchema(db) {
  assert.equal(git('rev-parse', 'refs/tags/v0.1.0^{commit}').trim(), oldCommit, 'Unexpected v0.1.0 tag')
  // Use the repository's already locked build compiler to strip historic
  // TypeScript and link only the historical files which implement migration.
  const ids = { entry: '\0gn-v010-entry.mjs', database: '\0gn-v010-database.ts',
    github: '\0gn-v010-github.ts', reclassify: '\0gn-v010-reclassify.ts' }
  const modules = new Map([[ids.entry, "export { migrateDatabase } from './database'"]])
  for (const [key, [path, blob]] of Object.entries(legacyPaths)) {
    const ref = oldCommit + ':' + path
    assert.equal(git('rev-parse', ref).trim(), blob, 'Unexpected v0.1.0 source object: ' + path)
    modules.set(ids[key], git('show', ref))
  }
  const internalImports = { './database': ids.database, './github-storage': ids.github, './reclassify-v7': ids.reclassify }
  const unusedImports = new Set(['electron', 'node:sqlite', 'node:fs', 'node:path',
    '../../src/lib/culture-subtags', './clustering', './sources/registry'])
  const bundle = await rolldown({
    input: ids.entry,
    platform: 'node',
    plugins: [{
      name: 'glassnews-v010-exact-migration',
      resolveId(source) {
        if (modules.has(source)) return source
        if (Object.hasOwn(internalImports, source)) return internalImports[source]
        if (unusedImports.has(source)) return { id: source, external: true }
        throw new Error('Unexpected legacy import: ' + source)
      },
      load(id) { return modules.get(id) },
    }],
  })
  const exports = {}
  try {
    const { output } = await bundle.generate({ format: 'cjs' })
    assert.equal(output.length, 1)
    assert.equal(output[0].type, 'chunk')
    runInNewContext(output[0].code, {
      exports, module: { exports },
      require(name) {
        assert.ok(unusedImports.has(name), 'Unexpected legacy runtime import: ' + name)
        // These UI/classification dependencies cannot be used when migrating
        // an empty db. Throw if they are used, rather than substituting data.
        return new Proxy(Object.create(null), {
          get() { throw new Error('Unexpected dependency use during legacy migration: ' + name) },
        })
      },
    }, { filename: 'v0.1.0:database-migration.cjs', timeout: 5000, contextCodeGeneration: { strings: false, wasm: false } })
    exports.migrateDatabase(db)
  } finally {
    await bundle.close()
  }
  assert.equal(schemaVersion(db), 13, 'The original migration did not produce v13')
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name='stability_events'").get().n, 0,
    'Expected a legacy v13 database, not an already upgraded schema')
}

function schemaVersion(db) {
  return Number(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value)
}

async function seedLegacyProfile(profile) {
  const { article, topic, feed, highlight } = assets
  // Recent synthetic dates avoid testing the independent retention policy.
  const time = new Date(Date.now() - 3_600_000).toISOString()
  const saved = { ...article, publishedAt: time, savedAt: time, clusterId: topic.id, tags: ['r28-migration'] }
  const tracking = { topicId: topic.id, status: 'watching', pinned: true, createdAt: time }
  const workspace = {
    version: 1, updatedAt: time, trackings: { [topic.id]: tracking }, savedArticles: [saved],
    snapshots: [], changes: [], capsules: [], customClusters: [],
    appendedSourcesByCluster: {}, clusterOverrides: {}, demoRefreshStepByCluster: {},
  }
  const db = new DatabaseSync(join(profile, 'glassnews.db'))
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;')
    db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
    await makeOriginalSchema(db)
    db.prepare('INSERT INTO feeds(id,url,title,enabled,last_synced_at) VALUES(?,?,?,?,?)')
      .run(feed.id, feed.url, feed.title, 0, time)
    db.prepare('INSERT INTO sources(id,url,platform,region,title,excerpt,published_at,captured_at,sentiment,content_hash,raw_payload,category,source_label) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(article.id, article.url, article.platform, 'global', article.title, article.excerpt,
        time, time, 'neutral', 'gn-r28-v010-synthetic-source', '{}', 'hot', feed.title)
    db.prepare('INSERT INTO topics(id,headline,neutral_summary,tags_json,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,updated_at,category) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(topic.id, topic.headline, article.excerpt, '["hot"]', 1, 0, 'low', '[1,1]', time, 'hot')
    db.prepare('INSERT INTO topic_sources(topic_id,source_id) VALUES(?,?)').run(topic.id, article.id)
    db.prepare('INSERT INTO feed_sources(feed_id,source_id) VALUES(?,?)').run(feed.id, article.id)
    db.prepare('INSERT INTO current_board(platform,source_id,batch) VALUES(?,?,?)').run(article.platform, article.id, 'r28-v010')
    db.prepare('INSERT INTO workspace_state(id,payload,updated_at) VALUES(1,?,?)').run(JSON.stringify(workspace), time)
    db.prepare('INSERT INTO article_highlights(id,article_url,normalized_url,article_title,platform,source_label,block_index,start_offset,end_offset,quote_text,color,note,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(highlight.id, article.url, article.url, article.title, article.platform, feed.title, 0, 0,
        highlight.quote.length, highlight.quote, highlight.color, highlight.note, time, time)
    assert.equal(db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy, 0)
  } finally {
    db.close()
  }
  writeFileSync(join(profile, 'settings.json'), JSON.stringify(oldSettings, null, 2), { flag: 'wx' })
  return { saved, tracking }
}

function openAndInspect(path, expectedVersion) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    assert.equal(schemaVersion(db), expectedVersion, 'Unexpected SQLite schema version')
    assert.deepEqual(db.prepare('PRAGMA integrity_check').all().map((row) => row.integrity_check),
      ['ok'], 'Database integrity check failed')
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [], 'Database foreign key check failed')
    const ws = JSON.parse(db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()?.payload ?? 'null')
    assert.ok(ws, 'Workspace is missing')
    const rows = {
      bookmark: ws.savedArticles?.find((item) => item.id === assets.article.id),
      following: ws.trackings?.[assets.topic.id],
      highlight: db.prepare('SELECT id,article_url,normalized_url,article_title,platform,source_label,block_index,start_offset,end_offset,quote_text,prefix_text,suffix_text,color,note,created_at,updated_at FROM article_highlights WHERE id=?').get(assets.highlight.id),
      feed: db.prepare('SELECT id,url,title,enabled,last_synced_at FROM feeds WHERE id=?').get(assets.feed.id),
      source: db.prepare('SELECT id,url,title,excerpt,published_at FROM sources WHERE id=?').get(assets.article.id),
      topic: db.prepare('SELECT id,headline,neutral_summary,updated_at FROM topics WHERE id=?').get(assets.topic.id),
      topicLink: db.prepare('SELECT topic_id,source_id FROM topic_sources WHERE topic_id=? AND source_id=?').get(assets.topic.id, assets.article.id),
      feedLink: db.prepare('SELECT feed_id,source_id FROM feed_sources WHERE feed_id=? AND source_id=?').get(assets.feed.id, assets.article.id),
    }
    for (const [label, value] of Object.entries(rows)) assert.ok(value, 'Missing synthetic asset: ' + label)
    if (expectedVersion === 24) {
      const snapshotEvent = db.prepare("SELECT count(*) AS n FROM stability_events WHERE kind='snapshot-created'").get()
      assert.equal(snapshotEvent.n, 1, 'Expected exactly one recorded migration snapshot')
    }
    return rows
  } finally {
    db.close()
  }
}

function verifySettingsFields(settings) {
  assert.equal(settings?.version, oldSettings.version)
  for (const [key, value] of Object.entries(oldSettings.appearance)) assert.equal(settings.appearance[key], value, key)
  assert.deepEqual(settings.sources.customRssUrls, oldSettings.sources.customRssUrls)
  assert.deepEqual(settings.sources.disabledCustomRssUrls, oldSettings.sources.disabledCustomRssUrls)
  assert.equal(settings.sources.refreshIntervalMin, 0)
  assert.equal(settings.updates.autoCheckOnStartup, false)
}

function environmentFor(profile) {
  // Do not inherit arbitrary product, updater, user credential, or proxy variables.
  // Retain only standard Windows child-process necessities.
  const env = {}
  for (const key of ['SystemRoot', 'SystemDrive', 'WINDIR', 'ComSpec', 'OS', 'PATH', 'PATHEXT',
    'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'ProgramData', 'PROCESSOR_ARCHITECTURE']) {
    if (process.env[key] !== undefined) env[key] = process.env[key]
  }
  return {
    ...env, USERPROFILE: profile, HOME: profile, HOMEDRIVE: parse(profile).root.slice(0, 2), HOMEPATH: profile.slice(2),
    APPDATA: profile, LOCALAPPDATA: profile, TEMP: profile, TMP: profile,
    GLASSNEWS_DISABLE_TRAY: '1', GLASSNEWS_DISABLE_SHELL_SHORTCUT: '1', GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1',
  }
}

async function bounded(promise, ms, label) {
  let timer
  try {
    return await Promise.race([
      promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Timed out: ' + label)), ms) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function verifyPackagedApp(profile, seeded) {
  assert.equal(process.platform, 'win32', 'Packaged upgrade harness requires Windows')
  const exe = join(root, 'release', 'win-unpacked', 'GlassNews.exe')
  const appAsar = join(dirname(exe), 'resources', 'app.asar')
  for (const file of [exe, appAsar]) {
    assert.ok(lstatSync(file).isFile(), 'Missing fresh package file: ' + basename(file))
    assert.equal(realpathSync(file).toLowerCase(), file.toLowerCase(), 'Unexpected package redirect')
  }
  const appAsarSha256 = createHash('sha256').update(readFileSync(appAsar)).digest('hex')
  const { _electron } = await import('@playwright/test')
  const app = await _electron.launch({
    cwd: root, executablePath: exe, timeout: 45_000,
    args: ['--user-data-dir=' + profile, '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
    env: environmentFor(profile),
  })
  const child = app.process()
  const running = () => child.exitCode === null && child.signalCode === null
  const exit = running() ? new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }))
  }) : Promise.resolve({ code: child.exitCode, signal: child.signalCode })
  try {
    const identity = await bounded(app.evaluate(({ app, session }, profilePath) => {
      if (!app.isPackaged || app.getVersion() !== '0.1.2' ||
          app.getPath('userData').toLowerCase() !== profilePath.toLowerCase()) return false
      // Profile settings disable scheduled fetches and updates. Start with DNS
      // blocked and an existing local front page; additionally put all active
      // Chromium sessions in offline mode for the actual renderer checks.
      for (const item of [session.defaultSession, ...['glassnews-net', 'glassnews-direct', 'persist:reader-web']
        .map((partition) => session.fromPartition(partition))]) item.enableNetworkEmulation({ offline: true })
      return true
    }, profile), 15_000, 'package identity and offline mode')
    assert.equal(identity, true, 'Refusing to test outside the isolated 0.1.2 packaged profile')
    // Electron session emulation may not update navigator.onLine for existing targets.
    // Also take the actual Chromium context offline; keep all other network restrictions.
    await bounded(app.context().setOffline(true), 10_000, 'offline Chromium targets')
    const page = await app.firstWindow({ timeout: 30_000 })
    await page.locator('main').first().waitFor({ state: 'visible', timeout: 25_000 })
    await page.waitForFunction(({ paper, fontScale, density }) => {
      const { dataset, style } = document.documentElement
      return !navigator.onLine && dataset.paper === paper && dataset.density === density &&
        style.getPropertyValue('--font-scale') === fontScale
    }, expectedAppearance, { timeout: 20_000 })
    const loaded = await bounded(page.evaluate(async ({ article, feed, topic, highlight }) => {
      const bridge = window.glassNewsDesktop
      const [settings, workspace, highlights, feeds, topics] = await Promise.all([
        bridge.getSettings(), bridge.getWorkspace(), bridge.highlightsList({ articleUrl: article.url }),
        bridge.backendListFeeds(), bridge.backendListClusters({ offset: 0, limit: 10 }),
      ])
      return {
        settings,
        bookmark: workspace?.savedArticles?.find((item) => item.id === article.id),
        tracking: workspace?.trackings?.[topic.id],
        highlight: highlights.find((item) => item.id === highlight.id),
        feed: feeds.find((item) => item.id === feed.id),
        topic: topics.find((item) => item.id === topic.id),
        style: {
          paper: document.documentElement.dataset.paper, density: document.documentElement.dataset.density,
          fontScale: document.documentElement.style.getPropertyValue('--font-scale'),
          leading: document.documentElement.style.getPropertyValue('--leading-body'),
          width: document.documentElement.style.getPropertyValue('--measure-body'),
        },
      }
    }, assets), 15_000, 'read migrated assets through the normal desktop bridge')
    verifySettingsFields(loaded.settings)
    assert.deepEqual(loaded.style, expectedAppearance, 'Legacy appearance was not applied in the rendered document')
    assert.deepEqual(loaded.bookmark, seeded.saved, 'Saved article was not loaded through the desktop bridge')
    assert.deepEqual(loaded.tracking, seeded.tracking, 'Followed topic was not loaded through the desktop bridge')
    assert.equal(loaded.highlight?.quoteText, assets.highlight.quote)
    assert.equal(loaded.highlight?.note, assets.highlight.note)
    assert.deepEqual([loaded.feed?.url, loaded.feed?.title, loaded.feed?.enabled, loaded.feed?.itemCount],
      [assets.feed.url, assets.feed.title, false, 1])
    assert.equal(loaded.topic?.headline, assets.topic.headline)
    await bounded(app.close(), 20_000, 'graceful packaged app shutdown')
    assert.deepEqual(await bounded(exit, 8000, 'packaged process exit'), { code: 0, signal: null })
    return { appVersion: '0.1.2', packaged: true, offlineRenderer: true,
      settingsHydrated: true, visibleRenderer: true, appAsarSha256, exitCode: 0 }
  } finally {
    if (running()) {
      try { await bounded(app.close(), 8000, 'closing the isolated test application') } catch { /* close survivor below */ }
      if (running()) {
        // Only a process launched by this script; never terminate by name.
        child.kill()
        await bounded(exit, 8000, 'isolated test application cleanup')
      }
    }
  }
}

const args = process.argv.slice(2)
assert.ok(args.length === 0 || (args.length === 1 && args[0] === '--fixture-only'), 'Usage: node scripts/archive/verify-v010-upgrade.mjs [--fixture-only]')
const fixtureOnly = args.length === 1
const tmp = realpathSync(tmpdir())
const profile = mkdtempSync(join(tmp, 'gn-r28-upgrade-'))
const dbFile = join(profile, 'glassnews.db')
const reportPath = join(root, 'artifacts', 'r32', 'logs', 'verify-v010-upgrade.json')
const report = {
  result: 'FAILED', oldCommit, sourceSchema: null, targetSchema: null,
  assets: [], snapshot: null, app: null, failedStep: null,
}
let step = 'seed-original-v0.1.0'
try {
  const seeded = await seedLegacyProfile(profile)
  const before = openAndInspect(dbFile, 13)
  assert.deepEqual(before.bookmark, seeded.saved)
  assert.deepEqual(before.following, seeded.tracking)
  assert.equal(before.highlight.quote_text, assets.highlight.quote)
  assert.equal(before.highlight.note, assets.highlight.note)
  assert.equal(before.feed.url, assets.feed.url)
  verifySettingsFields(JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8')))
  report.sourceSchema = 13
  report.assets = ['bookmark', 'highlight', 'note', 'following', 'rss-subscription']
  if (!fixtureOnly) {
    step = 'launch-and-close-packaged-v0.1.2'
    report.app = await verifyPackagedApp(profile, seeded)
    step = 'pre-migration-snapshot'
    const files = readdirSync(join(profile, 'db-snapshots'), { withFileTypes: true })
    const snapshots = files.filter((file) => file.isFile() && /^pre-v24-\d+-[a-f0-9-]+\.db$/.test(file.name))
    assert.equal(snapshots.length, 1, 'Expected exactly one migration snapshot')
    assert.equal(files.length, 1, 'Unexpected partial migration snapshot or extra entry')
    assert.deepEqual(openAndInspect(join(profile, 'db-snapshots', snapshots[0].name), 13), before,
      'Pre-migration snapshot did not preserve the original v13 data')
    report.snapshot = { schema: 13, integrity: 'ok', foreignKeyViolations: 0, assetsIdentical: true }
    step = 'post-migration-sqlite-and-settings'
    assert.deepEqual(openAndInspect(dbFile, 24), before, 'Migrated data changed or original links were lost')
    verifySettingsFields(JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8')))
    assert.ok(!existsSync(dbFile + '.migration-failed') && !existsSync(dbFile + '.snapshot-restored'),
      'Migration recovery markers were left behind')
    report.targetSchema = 24
    report.integrity = 'ok'
    report.foreignKeyViolations = 0
    report.assetsPreserved = true
  }
  report.result = fixtureOnly ? 'FIXTURE_ONLY' : 'PASS'
} catch (error) {
  report.failedStep = step
  console.error(step + ': ' + error.message)
  process.exitCode = 1
} finally {
  try {
    const resolved = realpathSync(profile)
    assert.equal(dirname(resolved), tmp)
    assert.ok(basename(resolved).startsWith('gn-r28-upgrade-') && resolved.startsWith(tmp + sep))
    rmSync(resolved, { recursive: true, maxRetries: 4, retryDelay: 150 })
  } catch (error) {
    report.result = 'FAILED'
    report.failedStep ??= 'isolated-profile-cleanup'
    console.error('Isolated profile cleanup: ' + error.code)
    process.exitCode = 1
  }
  const receipt = JSON.stringify(report, null, 2) + '\n'
  if (!fixtureOnly) {
    mkdirSync(dirname(reportPath), { recursive: true })
    writeFileSync(reportPath, receipt)
  }
  console.log(receipt)
}
