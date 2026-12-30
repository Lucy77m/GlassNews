// node scripts/verify-r44-upgrade.mjs --from=v0.1.2|v0.1.0 [--fixture-only]
// 用旧标签里的原始迁移代码建库，写入合成个人资料，再用打包好的新版启动，核对快照、版本、完整性与资料。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, parse } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)))
const from = process.argv.find((arg) => arg.startsWith('--from='))?.slice(7) ?? 'v0.1.2'
const fixtureOnly = process.argv.includes('--fixture-only')
const LEGACY = { 'v0.1.0': { commit: '57e1bcc36114ccfcfae3ef803a47f17d5de4eb89', schema: 13 }, 'v0.1.2': { commit: '', schema: 24 } }
assert.ok(Object.hasOwn(LEGACY, from), 'Usage: --from=v0.1.0|v0.1.2')
const { version: appVersion } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const TARGET_SCHEMA = 25
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 8 << 20, windowsHide: true })

/** 只读标签里的源码对象，不切换工作区。相对导入与 @/ 都在同一标签里解析。 */
async function legacyMigration() {
  const commit = git('rev-parse', `refs/tags/${from}^{commit}`).trim()
  if (LEGACY[from].commit) assert.equal(commit, LEGACY[from].commit, 'Unexpected release tag')
  const files = new Set(git('ls-tree', '-r', '--name-only', commit, 'electron', 'src').trim().split('\n'))
  const prefix = '\0legacy/'
  const find = (path) => [path, path + '.ts', path + '.tsx', path + '/index.ts'].find((name) => files.has(name))
  const bundle = await rolldown({
    input: 'legacy-entry', platform: 'node', logLevel: 'silent',
    plugins: [{
      name: 'legacy-tag',
      resolveId(source, importer) {
        if (source === 'legacy-entry') return prefix + 'electron/backend/database.ts'
        if (source.startsWith('.') || source.startsWith('@/')) {
          const path = source.startsWith('@/') ? 'src/' + source.slice(2)
            : join(dirname(importer.slice(prefix.length)), source).replaceAll('\\', '/')
          const found = find(path)
          assert.ok(found, 'Missing legacy module: ' + path)
          return prefix + found
        }
        return { id: source, external: true }
      },
      load: (id) => id.startsWith(prefix) ? { code: git('show', `${commit}:${id.slice(prefix.length)}`), moduleType: id.endsWith('.json') ? 'json' : 'ts' } : null,
    }],
  })
  try {
    const { output } = await bundle.generate({ format: 'cjs' })
    const module = { exports: {} }
    const load = createRequire(join(root, 'package.json'))
    // 迁移本身不会用到 electron；真的用到就报错，不拿假数据顶替。
    const guarded = (name) => name === 'electron'
      ? new Proxy({}, { get(_target, key) { if (key === '__esModule' || typeof key === 'symbol') return undefined; if (key === 'app') return {}; throw Error('Legacy migration touched electron.' + key) } })
      : load(name)
    new Function('module', 'exports', 'require', output[0].code)(module, module.exports, guarded)
    return module.exports.migrateDatabase
  } finally { await bundle.close() }
}

const base = 'https://glassnews-upgrade.invalid/'
const time = new Date(Date.now() - 3_600_000).toISOString()
const old = from === 'v0.1.0'
const settings = {
  version: 1,
  appearance: { paperTheme: 'newsprint-burgundy', fontScale: 1.18, bodyLeading: 1.85, measureCh: 72, density: 'compact', startupView: 'realtime' },
  reminders: { inAppDueBanner: false, desktopNotifications: false },
  briefing: { enabled: false },
  sources: {
    rssCatalogVersion: 4, networkMode: 'cn-direct', refreshIntervalMin: 0,
    enabledPlatforms: Object.fromEntries(['weibo', 'zhihu', 'bilibili', 'cls', 'x', 'reddit', 'hn', 'rss'].map((id) => [id, false])),
    customRssUrls: [base + 'feed.xml'], disabledCustomRssUrls: [base + 'feed.xml'],
    ...(old ? {} : { mutedKeywords: ['升级静音词'], boostKeywords: ['升级置顶词'] }),
  },
  translation: { engineMigrationVersion: 1, engine: 'free-direct', autoTranslateListTitles: false, autoTranslateOnOpen: false, ...(old ? {} : { customGlossary: 'Glass=玻璃' }) },
  desktop: { closeBehavior: 'quit', launchAtLogin: false, startHiddenInTray: false },
  updates: { autoCheckOnStartup: false, includePrerelease: false },
  shortcuts: { globalCapture: 'Control+Alt+Shift+F24' },
  storage: { retentionDays: 90 },
  ...(old ? {} : {
    reading: { frontPageDefault: 'overview', onboardingDismissed: true, spotlightKeywords: ['升级高亮词'] },
    export: { defaultFormat: 'markdown', filenameTemplate: 'upgrade-{date}' },
    automation: { rules: [{ id: 'gn-up-rule', name: '升级规则', enabled: true,
      conditions: { matchMode: 'any', keywords: ['升级'], excludeKeywords: [], platforms: [], categories: [], lifecycleStates: [] },
      actions: { routeToChannel: false, promotedToSidebar: false, pinBoost: true, mute: false, autoBookmark: false, autoOfflineCache: false, desktopNotify: false, webhookChannelIds: [] },
      createdAt: time, updatedAt: time }], webhooks: [] },
  }),
}
const article = { id: 'gn-up-article', url: base + 'article', title: 'Upgrade drill article', excerpt: 'Local fixture for migration.', note: '升级测试：收藏备注', platform: 'rss' }
const topicId = 'gn-up-topic'
const workspace = {
  version: 1, updatedAt: time, trackings: { [topicId]: { topicId, status: 'watching', pinned: true, createdAt: time } },
  savedArticles: [{ ...article, publishedAt: time, savedAt: time, clusterId: topicId, tags: ['升级'] }],
  snapshots: [], changes: [], capsules: [], customClusters: [], appendedSourcesByCluster: {}, clusterOverrides: {}, demoRefreshStepByCluster: {},
}
const common = [
  ['feeds', { id: 'gn-up-feed', url: base + 'feed.xml', title: 'Upgrade subscription', enabled: 0, last_synced_at: time }],
  ['sources', { id: article.id, url: article.url, platform: 'rss', region: 'global', title: article.title, excerpt: article.excerpt, published_at: time,
    captured_at: time, sentiment: 'neutral', content_hash: 'gn-up-hash', raw_payload: '{}', category: 'hot', source_label: 'Upgrade subscription' }],
  ['topics', { id: topicId, headline: 'Upgrade drill topic', neutral_summary: article.excerpt, tags_json: '["hot"]', heat_index: 1, temperature_gap_score: 0,
    temperature_gap_label: 'low', sparkline_json: '[1,1]', updated_at: time, category: 'hot' }],
  ['topic_sources', { topic_id: topicId, source_id: article.id }],
  ['feed_sources', { feed_id: 'gn-up-feed', source_id: article.id }],
  ['current_board', { platform: 'rss', source_id: article.id, batch: 'upgrade' }],
  ['workspace_state', { id: 1, payload: JSON.stringify(workspace), updated_at: time }],
  ['article_highlights', { id: 'gn-up-highlight', article_url: article.url, normalized_url: article.url, article_title: article.title, platform: 'rss',
    source_label: 'Upgrade subscription', block_index: 0, start_offset: 0, end_offset: 13, quote_text: 'Local fixture', color: 'amber', note: '升级测试：高亮批注', created_at: time, updated_at: time }],
  ['reading_progress', { normalized_url: article.url, article_url: article.url, scroll_ratio: 0.42, block_index: 3, scroll_top: 120, updated_at: time }],
]
const later = [
  ['topic_dossiers', { id: 'gn-up-dossier', title: '升级选题单', angle_note: '角度说明', status: 'researching', tags_json: '["升级"]', draft_markdown: '# 草稿', created_at: time, updated_at: time }],
  ['dossier_items', { id: 'gn-up-item-1', dossier_id: 'gn-up-dossier', item_kind: 'highlight', entity_id: 'gn-up-highlight', title: article.title, url: article.url, excerpt: 'Local fixture', user_note: '材料备注', added_at: time }],
  ['dossier_items', { id: 'gn-up-item-2', dossier_id: 'gn-up-dossier', item_kind: 'note', entity_id: 'gn-up-note', title: '自由笔记', excerpt: '笔记正文', sort_order: 1, added_at: time }],
  // v25 会重建这张表，旧行必须原样保留。
  ['local_imported_docs', { id: 'gn-up-doc', doc_url: 'glassnews://local-doc/gn-up-doc', file_name: '升级.md', format: 'md', title: '升级本地文档', blocks_json: '[{"type":"p","text":"本地正文"}]', plain_text: '本地正文', byte_size: 12, created_at: time, updated_at: time }],
  ['reading_history', { normalized_url: article.url, url: article.url, title: article.title, platform: 'rss', source_label: 'Upgrade subscription', topic_id: topicId, progress_ratio: 0.42, first_read_at: time, last_read_at: time }],
]

const schemaVersion = (db) => Number(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value)
const tablesOf = (db) => db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map((row) => row.name)

async function seed(profile) {
  const migrate = await legacyMigration()
  const db = new DatabaseSync(join(profile, 'glassnews.db'))
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;')
    db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
    migrate(db)
    assert.equal(schemaVersion(db), LEGACY[from].schema, 'The original migration produced an unexpected schema')
    for (const [table, row] of [...common, ...(old ? [] : later)]) {
      const keys = Object.keys(row)
      db.prepare(`INSERT INTO ${table} (${keys}) VALUES (${keys.map(() => '?')})`).run(...Object.values(row))
    }
    assert.equal(db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy, 0)
  } finally { db.close() }
  writeFileSync(join(profile, 'settings.json'), JSON.stringify(settings, null, 2), { flag: 'wx' })
}

/** 只比较写入过的行与列；读回后必须逐字段相同。 */
function inspect(file, expected) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    assert.equal(schemaVersion(db), expected, 'Unexpected SQLite schema version')
    assert.deepEqual(db.prepare('PRAGMA integrity_check').all().map((row) => row.integrity_check), ['ok'])
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
    for (const [table, row] of [...common, ...(old ? [] : later)]) {
      const key = ['id', 'normalized_url'].find((name) => name in row)
      const where = key ? [key] : Object.keys(row)
      const found = db.prepare(`SELECT * FROM ${table} WHERE ${where.map((name) => name + '=?').join(' AND ')}`).get(...where.map((name) => row[name]))
      assert.ok(found, `Missing row in ${table}`)
      for (const [name, value] of Object.entries(row)) {
        if (table === 'workspace_state') {
          if (name !== 'payload') continue
          const saved = JSON.parse(found.payload)
          assert.deepEqual(saved.savedArticles, workspace.savedArticles, 'Bookmarks changed')
          assert.deepEqual(saved.trackings, workspace.trackings, 'Follows changed')
        } else assert.deepEqual(found[name], value, `${table}.${name} changed`)
      }
    }
    return tablesOf(db).length
  } finally { db.close() }
}

function sameSettings(actual) {
  const check = (want, got, path) => {
    for (const [key, value] of Object.entries(want)) {
      const name = path + key
      if (['sources.rssCatalogVersion', 'translation.engineMigrationVersion'].includes(name)) continue
      if (value && typeof value === 'object' && !Array.isArray(value)) check(value, got?.[key] ?? {}, name + '.')
      else if (Array.isArray(value) && value[0] && typeof value[0] === 'object') value.forEach((item, index) => check(item, got?.[key]?.[index] ?? {}, `${name}[${index}].`))
      else assert.deepEqual(got?.[key], value, 'Setting changed: ' + name)
    }
  }
  check(settings, actual, '')
}

function environment(profile) {
  const keep = ['SystemRoot', 'SystemDrive', 'WINDIR', 'ComSpec', 'OS', 'PATH', 'PATHEXT', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'ProgramData', 'PROCESSOR_ARCHITECTURE']
  return {
    ...Object.fromEntries(keep.filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]])),
    USERPROFILE: profile, HOME: profile, HOMEDRIVE: parse(profile).root.slice(0, 2), HOMEPATH: profile.slice(2), APPDATA: profile, LOCALAPPDATA: profile,
    TEMP: profile, TMP: profile, GLASSNEWS_DISABLE_TRAY: '1', GLASSNEWS_DISABLE_SHELL_SHORTCUT: '1', GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1',
  }
}

async function launch(profile, round) {
  const { _electron } = await import('@playwright/test')
  const executablePath = join(root, 'release', 'win-unpacked', 'GlassNews.exe')
  assert.ok(lstatSync(executablePath).isFile(), 'Run pnpm package:win first')
  const app = await _electron.launch({ cwd: root, executablePath, timeout: 45_000, env: environment(profile),
    args: ['--user-data-dir=' + profile, '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] })
  const child = app.process()
  const exit = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })))
  try {
    const identity = await app.evaluate(({ app: electronApp }) => ({ packaged: electronApp.isPackaged, version: electronApp.getVersion(), profile: electronApp.getPath('userData') }))
    assert.deepEqual({ ...identity, profile: identity.profile.toLowerCase() }, { packaged: true, version: appVersion, profile: profile.toLowerCase() })
    const errors = []
    const page = await app.firstWindow({ timeout: 30_000 })
    page.on('pageerror', (error) => errors.push(String(error)))
    page.on('console', (message) => { if (message.type() === 'error' && !/net::ERR_|Failed to load resource/.test(message.text())) errors.push(message.text()) })
    await page.locator('main').first().waitFor({ timeout: 25_000 })
    // 重新载入一次，让监听器覆盖整个启动过程。
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.locator('main').first().waitFor({ timeout: 25_000 })
    await page.waitForFunction((paper) => document.documentElement.dataset.paper === paper, settings.appearance.paperTheme, { timeout: 20_000 })
    const loaded = await page.evaluate(async ([url, dossier]) => {
      const bridge = window.glassNewsDesktop
      const [current, saved, highlights, feeds, topics, pack, docs] = await Promise.all([bridge.getSettings(), bridge.getWorkspace(), bridge.highlightsList({ articleUrl: url }),
        bridge.backendListFeeds(), bridge.backendListClusters({ offset: 0, limit: 10 }), dossier ? bridge.dossier.getPacket(dossier) : null, dossier ? bridge.r23.localDocs.list() : null])
      return { current, saved, highlights, feeds, topics, pack, docs }
    }, [article.url, old ? null : 'gn-up-dossier'])
    sameSettings(loaded.current)
    assert.deepEqual(loaded.saved.savedArticles, workspace.savedArticles)
    assert.deepEqual(loaded.saved.trackings, workspace.trackings)
    assert.equal(loaded.highlights.find((item) => item.id === 'gn-up-highlight')?.note, '升级测试：高亮批注')
    assert.equal(loaded.feeds.find((item) => item.id === 'gn-up-feed')?.enabled, false)
    assert.equal(loaded.topics.find((item) => item.id === topicId)?.headline, 'Upgrade drill topic')
    if (!old) assert.ok(JSON.stringify(loaded.docs).includes('升级本地文档'), 'Local document was not loaded')
    if (!old) assert.equal(JSON.stringify(loaded.pack).includes('笔记正文'), true, 'Dossier was not loaded: ' + JSON.stringify(loaded.pack).slice(0, 400))
    await page.waitForTimeout(1500)
    assert.deepEqual(errors, [], 'Renderer reported errors')
    await app.close()
    assert.deepEqual(await exit, { code: 0, signal: null })
    return { round, ...identity, profile: undefined, rendererErrors: 0, exitCode: 0 }
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      // 只结束本脚本启动的这棵进程树，等它退出后才能清理资料目录。
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      await exit
    }
  }
}

const temporary = realpathSync(tmpdir())
const profile = mkdtempSync(join(temporary, 'gn-r44-upgrade-'))
const file = join(profile, 'glassnews.db')
const report = { result: 'FAILED', from, to: appVersion, sourceSchema: LEGACY[from].schema, targetSchema: TARGET_SCHEMA }
try {
  await seed(profile)
  inspect(file, LEGACY[from].schema)
  if (!fixtureOnly) {
    report.asarSha256 = createHash('sha256').update(readFileSync(join(root, 'release/win-unpacked/resources/app.asar'))).digest('hex')
    report.rounds = [await launch(profile, 1)]
    const listed = () => readdirSync(join(profile, 'db-snapshots')).filter((name) => !/-(wal|shm)$/.test(name))
    const snapshots = listed()
    assert.equal(snapshots.length, 1, 'Expected exactly one snapshot')
    assert.match(snapshots[0], /^pre-v25-\d+-[\da-f-]+\.db$/)
    inspect(join(profile, 'db-snapshots', snapshots[0]), LEGACY[from].schema)
    inspect(file, TARGET_SCHEMA)
    // 第二次启动不能再迁移或多出快照，资料仍在。
    report.rounds.push(await launch(profile, 2))
    assert.deepEqual(listed(), snapshots, 'A second start created another snapshot')
    report.tables = inspect(file, TARGET_SCHEMA)
    sameSettings(JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8')))
    assert.ok(!existsSync(file + '.migration-failed') && !existsSync(file + '.snapshot-restored'))
    Object.assign(report, { snapshot: 'pre-v25', integrity: 'ok', foreignKeyViolations: 0, checkedRows: common.length + (old ? 0 : later.length) })
  }
  report.result = fixtureOnly ? 'FIXTURE_ONLY' : 'PASS'
} catch (error) {
  report.error = String(error?.message ?? error).slice(0, 600)
  console.error(error)
  process.exitCode = 1
} finally {
  const resolved = realpathSync(profile)
  assert.ok(dirname(resolved) === temporary && basename(resolved).startsWith('gn-r44-upgrade-'))
  rmSync(resolved, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 })
  mkdirSync(join(root, 'artifacts/r44/w7'), { recursive: true })
  if (!fixtureOnly) writeFileSync(join(root, `artifacts/r44/w7/upgrade-${from}.json`), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report, null, 2))
}
