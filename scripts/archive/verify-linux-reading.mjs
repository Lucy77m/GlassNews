/**
 * Black-box Linux reader gate. No seeded database, IPC write or mocked clock.
 * Defaults to the real network. --replay FILE replays ONE public IT之家 RSS
 * response in the backend HTTP partition. It is explicitly not a live result.
 * For replay use a network-isolated VM; Chromium DNS rules alone aren't a firewall.
 * See docs/archive/linux-reading.md for the capture command and evidence boundaries.
 */
import { _electron as electron, expect as playwrightExpect } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: {
  replay: { type: 'string' }, media: { type: 'string' }, 'missing-media': { type: 'boolean' },
  'slow-host': { type: 'boolean' }, screenshots: { type: 'boolean' },
} })
const xml = values.replay === undefined ? null : readFileSync(values.replay, 'utf8')
if (xml !== null && !/<channel>\s*<title>IT之家<\/title>/.test(xml)) throw new Error('Expected public IT之家 RSS XML')
const media = values.media === undefined ? [] : JSON.parse(readFileSync(values.media, 'utf8'))
if (values.media !== undefined && (!xml || !Array.isArray(media) || !media.length || media.length > 12 ||
  media.some(m => !m || !/^https:\/\/img\.ithome\.com\//.test(m.url) ||
    !/^image\/(jpeg|png|webp|gif|avif)$/.test(m.type) || typeof m.body !== 'string' ||
    !m.body.length || Buffer.byteLength(m.body, 'base64') > 2 * 1024 * 1024)))
  throw new Error('--media requires --replay and 1–12 captured IT之家 images (≤2 MiB each)')
if (values['missing-media'] && !xml) throw new Error('--missing-media requires a captured RSS replay')
const mode = xml ? 'replay' : 'live'
const executablePath = resolve(process.env.GLASSNEWS_TEST_EXE || 'release/linux-unpacked/glassnews')
const scale = values['slow-host'] ? 4 : 1
const timeout = 15_000 * scale
const expect = playwrightExpect.configure({ timeout })
const out = resolve('artifacts/reports')
mkdirSync(out, { recursive: true })
const stem = join(out, 'linux-reading-' + basename(executablePath) + '-' + mode)
const hash = text => createHash('sha256').update(text).digest('hex')
const report = { mode, startedAt: new Date().toISOString(), executable: basename(executablePath),
  feedSha256: xml ? hash(xml) : undefined, checks: [], errors: [], passed: false }
const root = mkdtempSync(join(tmpdir(), 'glassnews-reading-'))
const profile = join(root, '独立阅读测试')
let app, page
function pass(name, evidence = {}) {
  report.checks.push({ name, ...evidence })
  console.log('PASS', mode, name, JSON.stringify(evidence))
}
function inspect(fn) {
  const db = new DatabaseSync(join(profile, 'glassnews.db'), { readOnly: true })
  try {
    db.exec('PRAGMA busy_timeout=3000')
    return fn(db)
  } finally { db.close() }
}
function cache(url) {
  return inspect(db => db.prepare(`SELECT url_hash, plain_text, status, blocks_json, content_source, fetched_at,
      offline_pinned, pin_owner, offline_media_json FROM article_cache WHERE url=?`).get(url))
}
async function screenshot(label) {
  if (values.screenshots) await page.screenshot({ path: stem + '-' + label + '.png' })
}

async function launch(offline) {
  const env = { ...process.env, GLASSNEWS_DISABLE_TRAY: '1', GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1',
    XDG_CONFIG_HOME: join(root, 'config'), XDG_CACHE_HOME: join(root, 'cache'),
    XDG_DATA_HOME: join(root, 'data'), XDG_STATE_HOME: join(root, 'state') }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.GLASSNEWS_UPDATE_FEED_URL
  mkdirSync(env.XDG_CONFIG_HOME, { recursive: true })
  app = await electron.launch({ executablePath, env, chromiumSandbox: true, timeout: 45_000 * scale,
    args: ['--user-data-dir=' + profile,
      ...((offline || xml) ? ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] : [])] })
  createInterface({ input: app.process().stderr, crlfDelay: Infinity }).on('line', line => {
    if (/Error occurred in handler for |A JavaScript error occurred in the main process|Uncaught Exception:|UnhandledPromiseRejection|Error: database is not open/i.test(line))
      report.errors.push(line.replaceAll(root, '<profile>').slice(0, 500))
  })
  if (xml || offline) {
    await app.evaluate(async ({ app, session }, payload) => {
      await app.whenReady()
      const backend = session.fromPartition('glassnews-net')
      for (const scheme of ['http', 'https']) {
        backend.protocol.handle(scheme, request => {
          if (payload && request.method === 'GET' && request.url === 'https://www.ithome.com/rss/')
            return new Response(payload.xml, { headers: { 'Content-Type': 'text/xml; charset=utf-8' } })
          const image = payload?.media.find(item => item.url === request.url)
          if (image && request.method === 'GET')
            return new Response(Buffer.from(image.body, 'base64'), { headers: { 'Content-Type': image.type } })
          return new Response('', { status: 404 })
        })
      }
    }, offline ? null : { xml, media })
  }
  page = await app.firstWindow({ timeout: 35_000 * scale })
  page.setDefaultTimeout(timeout)
  page.on('pageerror', e => report.errors.push(e.message))
  await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible()
  expect(await app.evaluate(({ app }) => [process.platform, app.isPackaged, app.getPath('userData'),
    app.commandLine.hasSwitch('no-sandbox')])).toEqual(['linux', true, profile, false])
  expect(await page.evaluate(() => typeof require === 'undefined' && typeof process === 'undefined')).toBe(true)
}

async function close() {
  const child = app.process()
  await page.getByRole('button', { name: '关闭窗口', exact: true }).click()
  await expect.poll(() => child.exitCode, { timeout: 25_000 * scale }).toBe(0)
  await expect.poll(() => child.stderr.closed || child.stderr.readableEnded).toBe(true)
  app = undefined
  inspect(db => {
    expect(db.prepare('PRAGMA integrity_check').get().integrity_check).toBe('ok')
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    expect(Number(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get().value)).toBe(16)
  })
}

async function refresh() {
  const sync = page.getByRole('button', { name: '立即刷新全网实时热点' })
  const state = () => inspect(db => db.prepare(
    "SELECT last_synced_at, last_success_at, item_count, last_error FROM source_adapters_state WHERE adapter_id='ithome'",
  ).get())
  const syncTimeout = { timeout: 90_000 * scale }
  await expect.poll(() => state()?.last_synced_at, syncTimeout).toBeTruthy()
  await expect(sync).toBeEnabled(syncTimeout)
  const before = state()
  report.coldFeedCount = before.item_count
  await sync.click()
  await expect.poll(() => state()?.last_synced_at, syncTimeout).not.toBe(before.last_synced_at)
  await expect(sync).toBeEnabled(syncTimeout)
  const after = state()
  expect(after.last_error, 'IT之家 refresh did not succeed').toBeFalsy()
  expect(after.last_success_at).toBeTruthy()
  expect(after.item_count).toBeGreaterThan(0)
  await expect(page.getByRole('complementary', { name: '实时热点列表' }).locator('[data-list-title]').first()).toBeVisible()
  const rows = inspect(db => db.prepare(`SELECT id, url, title FROM sources WHERE platform='ithome'
    AND length(excerpt)>=220 ORDER BY source_rank`).all())
  const selected = rows.find(row => /^https:\/\/www\.ithome\.com\//.test(row.url) && /\p{Script=Han}{4}/u.test(row.title))
  expect(selected, 'No substantial public article with a searchable title').toBeTruthy()
  const viewport = await page.evaluate(() => [innerWidth, innerHeight])
  const workArea = await page.evaluate(() => [screen.availWidth, screen.availHeight])
  expect(viewport[0]).toBeLessThanOrEqual(workArea[0])
  expect(viewport[1]).toBeLessThanOrEqual(workArea[1])
  pass('手动刷新、热点列表、IT之家条目入库', { viewport, workArea, count: after.item_count, titleSha256: hash(selected.title) })
  await screenshot('hot')
  return selected
}

const reader = () => page.getByRole('article', { name: '本地正文阅读器' })
async function choose(scope, query, docId) {
  await page.keyboard.press('Control+k')
  const dialog = page.getByRole('dialog', { name: '全站搜索与快速跳转面板' })
  await dialog.getByRole('button', { name: scope, exact: true }).click()
  await dialog.getByLabel('搜索新闻或命令').fill(query)
  await dialog.locator('[role="option"][id="command-search-' + escapeAttribute(docId) + '"]').click()
  if (scope !== '正文') await expect(dialog).not.toBeVisible()
  return dialog
}
function escapeAttribute(value) { return value.replace(/["\\]/g, ch => '\\' + ch) }

async function checkBody(row) {
  await expect(reader().locator('h1')).toHaveText(row.title)
  await expect(reader()).toHaveAttribute('data-content-source', 'api-direct')
  const doc = cache(row.url)
  expect(doc).toMatchObject({ status: 'ok', content_source: 'fast_path' })
  expect(doc.plain_text.length).toBeGreaterThanOrEqual(160)
  const paragraph = JSON.parse(doc.blocks_json).find(b => b.type === 'paragraph' && b.text.length >= 20)
  expect(paragraph).toBeTruthy()
  await expect(reader().locator('[data-reader-body]')).toContainText(paragraph.text.slice(0, 20))
  return doc
}

async function assertSnapshotLabel() {
  const badge = page.locator('.gn-saved-meta-bar .gn-offline-badge-ready')
  await expect(badge).toHaveText('本地快照')
  await expect(badge).toHaveAttribute('title', /部分内容可能未缓存/)
}

async function save(url) {
  await reader().getByRole('button', { name: '收藏', exact: true }).click()
  await expect(reader().getByRole('button', { name: '取消收藏', exact: true })).toBeVisible()
  await expect.poll(() => cache(url)?.pin_owner, { timeout: 90_000 * scale }).toBe('user')
  expect(cache(url).offline_pinned).toBe(1)
  await expect.poll(() => inspect(db => {
    const payload = db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()?.payload
    return payload && JSON.parse(payload).savedArticles?.find(entry => entry.url === url)?.offlineStatus
  })).toBe('ready')
}

async function checkMissingMedia(originalUrl) {
  // New process with no HTTP replay. Read a distinct source's RSS text offline.
  const rows = inspect(db => db.prepare(`SELECT id, url, title FROM sources WHERE platform='ithome' AND url<>?
    AND length(excerpt)>=220 AND raw_payload LIKE '%img.ithome.com%' ORDER BY source_rank`).all(originalUrl))
  const row = rows.find(item => /^https:\/\/www\.ithome\.com\//.test(item.url) && /\p{Script=Han}{4}/u.test(item.title))
  expect(row, 'Need another article with uncached images').toBeTruthy()
  const keyword = row.title.match(/\p{Script=Han}{4,8}/u)[0]
  await choose('信源', keyword, 'source:' + row.id)
  await checkBody(row)
  await save(row.url)
  await choose('收藏', keyword, 'saved:' + row.url)
  const partial = await checkBody(row)
  expect(JSON.parse(partial.offline_media_json)).toEqual([])
  await assertSnapshotLabel()
  await expect(reader().getByRole('button', { name: /加载失败，重试/ }).first()).toBeVisible()
  await screenshot('missing-media')
  pass('另一篇报道断网收藏，正文可读，缺图有重试且不承诺全部离线')
}

try {
  await launch(false)
  const row = await refresh()
  const keyword = row.title.match(/\p{Script=Han}{4,8}/u)[0]
  await choose('信源', keyword, 'source:' + row.id)
  const doc = await checkBody(row)
  const bodySha256 = hash(doc.plain_text)
  pass('Ctrl+K 信源结果进入纯净正文，屏幕段落与缓存一致', { chars: doc.plain_text.length, bodySha256 })
  if (media.length) await expect(reader().locator('[data-reader-body] figure img')).toHaveCount(media.length)
  await screenshot('reader')
  await save(row.url)
  await close()
  pass('收藏落盘并锁存离线正文、干净退出、SQLite 完整性')
  await launch(true)
  await choose('收藏', keyword, 'saved:' + row.url)
  const offline = await checkBody(row)
  await assertSnapshotLabel()
  expect([hash(offline.plain_text), offline.fetched_at, offline.offline_pinned]).toEqual([bodySha256, doc.fetched_at, 1])
  pass('阻断网络后重启，按收藏搜索重读，正文哈希和抓取时间未变')
  if (media.length) {
    const stored = JSON.parse(offline.offline_media_json)
    expect(stored).toHaveLength(media.length)
    let bytes = 0
    for (const image of media) {
      const cached = stored.find(entry => entry.url === image.url)
      expect(cached?.sha256).toBe(hash(image.url))
      expect(cached.ext).toMatch(/^(png|jpe?g|gif|webp|avif)$/)
      const data = readFileSync(join(profile, 'offline-media', cached.sha256 + '.' + cached.ext))
      expect(hash(data)).toBe(hash(Buffer.from(image.body, 'base64')))
      bytes += data.length
    }
    await expect.poll(() => reader().locator('[data-reader-body] figure img').evaluateAll(images =>
      images.filter(img => img.complete && img.naturalWidth && img.src.startsWith('data:image/')).length,
    )).toBe(media.length)
    pass('离线图片文件逐一校验，阅读器全部解码显示', { count: media.length, bytes })
  }
  await screenshot('offline')
  // Jump away first. Closing the dialog over the same reader must never count as a successful search jump.
  await page.getByRole('navigation', { name: '核心视图' }).getByRole('button', { name: /GitHub/ }).click()
  await expect(reader()).not.toBeVisible()
  const textKey = doc.plain_text.match(/\p{Script=Han}{6,10}/gu)?.find(key => !row.title.includes(key))
  expect(textKey).toBeTruthy()
  const dialog = await choose('正文', textKey, 'article:' + doc.url_hash)
  const detail = dialog.getByRole('article', { name: '本地正文缓存' })
  await expect(detail.locator('h1')).toHaveText(row.title)
  await expect(detail.locator('[data-cached-body]')).toHaveText(doc.plain_text)
  await expect(detail.locator('mark')).toHaveText(textKey)
  await expect(detail.locator('img, iframe, script')).toHaveCount(0)
  expect(cache(row.url).fetched_at).toBe(doc.fetched_at)
  await screenshot('search')
  await page.keyboard.press('Escape')
  await expect(detail).not.toBeVisible()
  const field = dialog.getByLabel('搜索新闻或命令')
  await expect(field).toHaveValue(textKey)
  await expect(field).toBeFocused()
  await expect(dialog.locator('[id="command-search-article:' + doc.url_hash + '"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await expect(page.getByRole('navigation', { name: '核心视图' }).getByRole('button', { name: /GitHub/ }))
    .toHaveAttribute('aria-current', 'page')
  pass('从非阅读视图按正文内容搜索并跳回同一篇文章')
  if (values['missing-media']) await checkMissingMedia(row.url)
  await close()
  expect(report.errors).toEqual([])
  report.passed = true
} catch (error) {
  report.failure = String(error.stack ?? error).slice(0, 1500)
  console.error(report.failure)
  if (page && !page.isClosed()) await screenshot('failure').catch(() => {})
  process.exitCode = 1
} finally {
  if (app) await app.close().catch(() => {})
  report.finishedAt = new Date().toISOString()
  writeFileSync(stem + '.json', JSON.stringify(report, null, 2) + '\n')
  rmSync(root, { recursive: true, force: true })
}
