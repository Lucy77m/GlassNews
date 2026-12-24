/**
 * Packaged UI gate, not a live GitHub/translation check. Run inside an offline
 * test guest; an isolated userData profile is used and nothing enters app.asar.
 * Only upstream HTTP responses are simulated. The renderer, bridge, provider
 * parser, database, and restarted cache must be the installed application's.
 */
import { _electron as electron, expect as playwrightExpect } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'

const expect = playwrightExpect.configure({ timeout: 35_000 })
const exe = resolve(process.env.GLASSNEWS_TEST_EXE || 'release/linux-unpacked/glassnews')
const out = resolve('artifacts/reports')
mkdirSync(out, { recursive: true })
const root = mkdtempSync(join(tmpdir(), 'gn-linux-github-'))
const profile = join(root, 'isolated-profile')
const report = { mode: 'deterministic-http-fixture', executable: basename(exe), checks: [], errors: [], passed: false }
const repo = 'glassnews-parity/readable'
const trending = 'glassnews-parity/trending'
const english = 'Read locally without sending private notes to a server.'
const chinese = '在本地阅读，不把私密笔记发送给服务器。'
let app, page

function pass(name, data = {}) {
  report.checks.push({ name, ...data })
  console.log('PASS', name, data)
}
function inspect(callback) {
  const db = new DatabaseSync(join(profile, 'glassnews.db'), { readOnly: true })
  try { return callback(db) } finally { db.close() }
}
const snapshots = () => inspect(db => db.prepare(
  'SELECT stars FROM github_repo_snapshots WHERE repo_key=? ORDER BY id',
).all(repo).map(row => Number(row.stars)))
function verifySqlite() {
  inspect(db => {
    expect(db.prepare('PRAGMA integrity_check').get().integrity_check).toBe('ok')
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get().value).toBe('16')
  })
}

async function launch(offline) {
  const env = { ...process.env, GLASSNEWS_DISABLE_TRAY: '1', GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1',
    XDG_CONFIG_HOME: join(root, 'config'), XDG_CACHE_HOME: join(root, 'cache'),
    XDG_DATA_HOME: join(root, 'data'), XDG_STATE_HOME: join(root, 'state') }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.GLASSNEWS_UPDATE_FEED_URL
  mkdirSync(env.XDG_CONFIG_HOME, { recursive: true })
  app = await electron.launch({ executablePath: exe, env, chromiumSandbox: true, timeout: 90_000,
    args: ['--user-data-dir=' + profile, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] })
  createInterface({ input: app.process().stderr, crlfDelay: Infinity }).on('line', line => {
    if (/Error occurred in handler for |A JavaScript error occurred in the main process|Uncaught Exception:|UnhandledPromiseRejection|Error: database is not open/i.test(line))
      report.errors.push(line.replaceAll(root, '<profile>').slice(0, 400))
  })
  await app.evaluate(async ({ app, session }, fixture) => {
    await app.whenReady()
    globalThis.__gnGitHubGate = { calls: [], bumped: false }
    const state = globalThis.__gnGitHubGate
    const { repo, trending, english, chinese, offline } = fixture
    const respond = (body, type) => new Response(body, { headers: { 'content-type': type + '; charset=utf-8' } })
    const handle = async request => {
      const url = new URL(request.url)
      const isGitHub = ['github.com', 'api.github.com', 'raw.githubusercontent.com'].includes(url.hostname)
      const isTranslation = url.hostname === 'edge.microsoft.com' && url.pathname === '/translate/translatetext'
      if (!isGitHub && !isTranslation) return new Response('', { status: 404 })
      state.calls.push({ method: request.method, path: url.pathname, domain: url.hostname, search: url.search,
        auth: request.headers.has('authorization') })
      if (offline) return new Response('', { status: 503 })
      if (isTranslation && request.method === 'POST' && url.searchParams.get('to') === 'zh-Hans') {
        const units = await request.json()
        return Response.json(units.map(text => ({ translations: [{ text: text === english ? chinese : '验收译文' }] })))
      }
      if (request.method !== 'GET') return new Response('', { status: 405 })
      if (url.hostname === 'github.com' && url.pathname === '/trending') {
        const gains = { daily: ['17', 'today'], weekly: ['71', 'this week'], monthly: ['310', 'this month'] }
        const [gain, period] = gains[url.searchParams.get('since')] ?? gains.daily
        return respond(`<main><article class="Box-row"><h2><a href="/${trending}">${trending}</a></h2>
          <p>Local fixture repository</p><a href="/${trending}/stargazers">1,200</a>
          <a href="/${trending}/forks">7</a><span itemprop="programmingLanguage">TypeScript</span>
          <span>${gain} stars ${period}</span></article></main>`, 'text/html')
      }
      if (url.hostname === 'api.github.com' && url.pathname === '/search/repositories' &&
          url.searchParams.get('q')?.includes('"readable"') && url.searchParams.get('q')?.includes('stars:>=100')) {
        return Response.json({ incomplete_results: false, items: [
          { full_name: repo, stargazers_count: 250, forks_count: 15, language: 'TypeScript',
            description: 'A local reading demo', license: { spdx_id: 'MIT' }, default_branch: 'main' },
          { full_name: 'glassnews-parity/below-minimum', stargazers_count: 99, forks_count: 1,
            description: 'Must be filtered out', license: { spdx_id: 'MIT' }, default_branch: 'main' },
        ] })
      }
      if (url.hostname === 'raw.githubusercontent.com' && url.pathname === '/' + repo + '/main/README.md')
        return respond('# Overview\n\n' + english + '\n\n## Usage\n\nKeep your reading history on your own computer.', 'text/plain')
      if (url.hostname === 'github.com' && url.pathname === '/' + repo + '/releases.atom') {
        const versions = state.bumped ? ['2.0.0', '1.0.0'] : ['1.0.0']
        return respond('<feed xmlns="http://www.w3.org/2005/Atom">' + versions.map(version => {
          const link = 'https://github.com/' + repo + '/releases/tag/v' + version
          return `<entry><id>${link}</id><title>Release ${version}</title><link href="${link}"/>
            <updated>2026-12-15T09:00:00Z</updated><content>Release fixture notes.</content></entry>`
        }).join('') + '</feed>', 'application/atom+xml')
      }
      if (url.hostname === 'github.com' && url.pathname === '/' + repo) {
        const payload = { sidebarAbout: { ownerLogin: 'glassnews-parity', repoName: 'readable',
          stargazerCount: state.bumped ? 273 : 250, forksCount: 15, repo: { license: { spdxId: 'MIT' } } },
        codeViewLayoutRoute: { repo: { defaultBranch: 'main' } } }
        return respond(`<script type="application/json" data-target="react-app.embeddedData">${JSON.stringify({ payload })}</script>`, 'text/html')
      }
      return new Response('', { status: 404 })
    }
    const partition = session.fromPartition('glassnews-net')
    partition.protocol.handle('https', handle)
    partition.protocol.handle('http', handle)
  }, { repo, trending, english, chinese, offline })
  page = await app.firstWindow({ timeout: 90_000 })
  page.setDefaultTimeout(35_000)
  page.on('pageerror', error => report.errors.push(error.message))
  expect(await app.evaluate(({ app }) => [process.platform, app.isPackaged, app.getPath('userData'),
    app.commandLine.hasSwitch('no-sandbox')])).toEqual(['linux', true, profile, false])
  expect(await page.evaluate(() => typeof require === 'undefined' && typeof process === 'undefined')).toBe(true)
  await page.getByRole('navigation', { name: '核心视图' }).getByRole('button', { name: /GitHub 开源/ }).click()
}

async function close() {
  const child = app.process()
  await page.getByRole('button', { name: '关闭窗口', exact: true }).click()
  await expect.poll(() => child.exitCode, { timeout: 60_000 }).toBe(0)
  await expect.poll(() => child.stderr.closed || child.stderr.readableEnded).toBe(true)
  app = undefined
  verifySqlite()
}
const list = () => page.getByRole('complementary', { name: 'GitHub 仓库列表' })
const row = (name) => list().locator(`[data-github-repo="${name}"]`)
const reader = () => page.getByRole('article', { name: 'GitHub 仓库精读' })
const readme = () => reader().getByRole('region', { name: 'README 正文' })
const releases = () => reader().getByRole('region', { name: 'Releases 列表' })
const press = (name) => reader().getByRole('button', { name, exact: true }).click()
const calls = () => app.evaluate(() => globalThis.__gnGitHubGate.calls)
async function search() {
  await list().getByRole('textbox', { name: '搜索 GitHub 仓库' }).fill('readable')
  await list().getByRole('spinbutton', { name: '最低 Star' }).fill('100')
  await list().getByRole('button', { name: '提交 GitHub 搜索' }).click()
  await row(repo).click()
  await expect(readme().getByText(english, { exact: true })).toBeVisible()
}

try {
  await launch(false)
  for (const [tab, gain] of [['今日', 17], ['本周', 71], ['本月', 310]]) {
    await list().getByRole('combobox', { name: 'GitHub 榜单筛选' }).selectOption({ label: tab })
    await expect(row(trending).getByText('+' + gain + ' stars', { exact: true })).toBeVisible()
  }
  pass('Trending 时段与 Star 增量', { gains: [17, 71, 310] })

  await search()
  await expect(row('glassnews-parity/below-minimum')).toHaveCount(0)
  await expect(list().locator('[data-github-repo]')).toHaveCount(1)
  await expect(readme().getByRole('heading', { name: 'Usage', exact: true })).toBeVisible()
  expect((await calls()).some(request => request.domain === 'api.github.com' &&
    new URLSearchParams(request.search).get('q')?.includes('stars:>=100') && !request.auth)).toBe(true)
  pass('免登录搜索、最低 Star 筛选、原生 README')

  await press('免费双语')
  await expect(readme().locator('[data-github-translation]').filter({ hasText: chinese })).toBeVisible()
  expect((await calls()).some(request => request.domain === 'edge.microsoft.com' && request.method === 'POST' && !request.auth)).toBe(true)
  pass('应用原生免费直译请求及双语显示（合成译文）')

  await reader().getByRole('button', { name: /^Releases/ }).click()
  await expect(releases().getByRole('button', { name: 'Release 1.0.0' })).toBeVisible()
  await press('本地追踪')
  await expect(reader().getByRole('button', { name: '取消追踪', exact: true })).toBeVisible()
  await reader().getByText('追踪详情', { exact: true }).click()
  await reader().getByLabel('自定义标签').fill('本地标签')
  await reader().getByLabel('本地备注').fill('重启后保留的本地备注')
  await press('保存追踪信息')
  await expect(reader().getByText('已保存追踪信息。', { exact: true })).toBeVisible()
  const releaseRequests = async () => (await calls()).filter(request =>
    request.domain === 'github.com' && request.path === '/' + repo + '/releases.atom').length
  const requestsBefore = await releaseRequests()
  await app.evaluate(() => { globalThis.__gnGitHubGate.bumped = true })
  await press('刷新追踪')
  await expect(reader().getByText('已更新 Star 快照与 Releases。', { exact: true })).toBeVisible()
  expect(snapshots()).toEqual([250, 273])
  await expect(reader().getByText('追踪详情 · 新版本 1', { exact: true })).toBeVisible()
  await expect(releases().getByRole('button', { name: 'Release 2.0.0' })).toBeVisible()
  const releaseRequestsOnRefresh = await releaseRequests() - requestsBefore
  expect(releaseRequestsOnRefresh).toBe(1)
  pass('Releases 立即更新、Star 快照及新版标记', { stars: [250, 273], releaseRequestsOnRefresh })
  await close()
  expect(existsSync(join(profile, 'credentials.enc'))).toBe(false)
  expect(Object.values(JSON.parse(readFileSync(join(profile, 'translations.json'), 'utf8')).entries)
    .some(entry => entry.sourceText === english && entry.translatedText === chinese)).toBe(true)

  await launch(true)
  await expect(row(trending)).toBeVisible()
  await search()
  await press('免费双语')
  await expect(readme().locator('[data-github-translation]').filter({ hasText: chinese })).toBeVisible()
  await list().getByRole('group', { name: 'GitHub 榜单', exact: true }).getByRole('button', { name: /^本地追踪(?: · \d+)?$/ }).click()
  await row(repo).click()
  const details = reader().locator('details')
  if (!await details.evaluate(element => element.open)) {
    await details.getByText('追踪详情 · 新版本 1', { exact: true }).click()
  }
  await expect(reader().getByLabel('本地备注')).toHaveValue('重启后保留的本地备注')
  await expect(reader().getByLabel('自定义标签')).toHaveValue('本地标签')
  await reader().getByRole('button', { name: /^Releases/ }).click()
  await expect(releases().getByRole('button', { name: 'Release 2.0.0' })).toBeVisible()
  const restartCalls = await calls()
  expect(restartCalls.filter(request => request.domain === 'edge.microsoft.com')).toEqual([])
  expect(snapshots()).toEqual([250, 273])
  pass('断网完全退出后重启：榜单、搜索、README、译文、Releases、Star、标签与备注')

  await releases().getByRole('button', { name: '刷新 Releases', exact: true }).click()
  await expect(releases()).toHaveAttribute('data-github-releases-state', 'stale')
  await expect(releases().getByRole('button', { name: 'Release 2.0.0' })).toBeVisible()
  expect(snapshots()).toEqual([250, 273])
  pass('手动刷新失败继续显示旧 Releases')
  await close()
  expect(report.errors).toEqual([])
  report.passed = true
} catch (error) {
  report.failure = String(error).replaceAll(root, '<profile>')
  throw error
} finally {
  if (app) await app.close().catch(() => {})
  writeFileSync(join(out, 'linux-github-fixture.json'), JSON.stringify(report, null, 2) + '\n')
  rmSync(root, { recursive: true, force: true })
}
