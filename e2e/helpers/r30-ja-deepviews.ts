import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import type { DossierSummary } from '../../src/contracts/dossier'
import { translate, type I18nKey } from '../../src/i18n'
import {
  openR30FixtureArticle, openR30View, r30OrbitalParagraph, R30_ARTICLES, R30_TRANSLATED_TITLE, type R30Fixture,
} from './r30-windows-fixture'

const ARTICLE = R30_ARTICLES[0]
const REPO = 'glassnews-qa/offline-edition'
const REPO_HEADING = 'offline-edition'
const README_HEADING = '日本語の動作確認用リポジトリ'
const DOSSIER = '月面観測の報道を比較する'
const DOSSIER_TABS = ['materials', 'creator', 'cards', 'citations', 'check'] as const
type RecoveryKind = 'dossier' | 'copilot'
interface PendingFixtureCall {
  calls: number
  release?: () => void
}
interface FixtureFaults {
  github?: PendingFixtureCall
  dossier?: PendingFixtureCall
  copilot?: PendingFixtureCall
  groundedCalls?: number
}

const ja = (key: I18nKey) => translate('ja-JP', key)

async function assertIsolated(fixture: R30Fixture) {
  const observed = await fixture.app.evaluate(({ app }) => app.getPath('userData'))
  const normalize = (path: string) => path.replace(/\\/g, '/').toLowerCase()
  expect(normalize(observed), 'fault fixtures may only be installed on the isolated test profile').toBe(normalize(fixture.profile))
}

/**
 * Replace only the existing GitHub IPC in this isolated Electron process.
 * The renderer, search/filter controls, status handling and settings navigation are real;
 * no request to GitHub, configured account or DNS is part of this fixture.
 */
export async function installR30GitHubFixture(fixture: R30Fixture, exerciseApiFaults = false): Promise<void> {
  await assertIsolated(fixture)
  await fixture.app.evaluate(({ ipcMain }, input) => {
    const host = globalThis as typeof globalThis & { __gnR30Deepview?: FixtureFaults }
    const faults = host.__gnR30Deepview ??= {}
    const api: PendingFixtureCall = { calls: 0 }
    faults.github = api
    const repo = { name: input.repo, description: 'オフラインの検証に使うサンプルです。外部サービスには接続しません。', stars: 123456, forks: 9876, gain: 3210, language: 'TypeScript', license: 'MIT' }
    const live = { state: 'live', data: [repo] }
    const readme = { state: 'live', data: { source: 'https://glassnews-r30-qa.test/readme', blocks: [
      { type: 'heading', level: 2, text: input.heading },
      { type: 'paragraph', text: 'この資料は画面の折り返しと公開リポジトリの読み取りを確認するためのテスト用データです。' },
    ] } }
    ipcMain.removeHandler('backend:github')
    ipcMain.handle('backend:github', (_event, request: { op: string; query?: { board?: string }; cacheOnly?: boolean }) => {
      if (request.op === 'tracks') return []
      if (request.cacheOnly) return { state: 'cache', data: null }
      if (request.op === 'readme') return readme
      if (request.op === 'releases') return { state: 'live', data: [] }
      if (request.op === 'metadata') return { state: 'live', data: repo }
      if (request.op !== 'list') throw new Error('Unexpected operation in the read-only R30 GitHub fixture')
      if (!input.exerciseApiFaults || request.query?.board !== 'all') return live
      api.calls += 1
      if (api.calls === 1) return new Promise((resolve) => {
        api.release = () => resolve({ state: 'error', data: null, problem: 'api-forbidden' })
      })
      if (api.calls === 2) return { state: 'error', data: null, problem: 'api-rate-limit' }
      if (api.calls === 3) return { state: 'stale', data: [repo], problem: 'offline' }
      return live
    })
  }, { repo: REPO, heading: README_HEADING, exerciseApiFaults })
}

async function installReadRecovery(fixture: R30Fixture, kind: RecoveryKind, data: DossierSummary[] | []) {
  await assertIsolated(fixture)
  await fixture.app.evaluate(({ ipcMain }, spec) => {
    const host = globalThis as typeof globalThis & { __gnR30Deepview?: FixtureFaults }
    const faults = host.__gnR30Deepview ??= {}
    const state: PendingFixtureCall = { calls: 0 }
    faults[spec.kind] = state
    const channel = spec.kind === 'dossier' ? 'dossier:list' : 'r20:copilot-sessions'
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (_event, input) => {
      // A tab change also refreshes the sidebar total, independently of the workspace.
      if (spec.kind === 'dossier' && input?.limit === 200) return spec.data
      state.calls += 1
      if (state.calls === 1) return new Promise((_resolve, reject) => {
        state.release = () => reject(new Error('R30 simulated temporary local read error'))
      })
      return spec.data
    })
    if (spec.kind === 'copilot') {
      faults.groundedCalls = 0
      ipcMain.removeHandler('r20:copilot-ask-grounded')
      ipcMain.handle('r20:copilot-ask-grounded', () => {
        faults.groundedCalls = (faults.groundedCalls ?? 0) + 1
        throw new Error('This isolated test never contacts a model service')
      })
    }
  }, { kind, data })
}

async function failDeferred(fixture: R30Fixture, key: 'github' | RecoveryKind) {
  await expect.poll(() => fixture.app.evaluate((_electron, name) => {
    const host = globalThis as typeof globalThis & { __gnR30Deepview?: FixtureFaults }
    return Boolean(host.__gnR30Deepview?.[name]?.release)
  }, key), { message: 'fixture has an actual pending renderer request for ' + key }).toBe(true)
  await fixture.app.evaluate((_electron, name) => {
    const host = globalThis as typeof globalThis & { __gnR30Deepview?: FixtureFaults }
    const state = host.__gnR30Deepview?.[name]
    if (!state?.release) throw new Error('There is no pending fixture call')
    const release = state.release
    delete state.release
    release()
  }, key)
}

async function faultCounts(fixture: R30Fixture) {
  return fixture.app.evaluate(() => {
    const f = (globalThis as typeof globalThis & { __gnR30Deepview?: FixtureFaults }).__gnR30Deepview
    return { github: f?.github?.calls, dossier: f?.dossier?.calls, copilot: f?.copilot?.calls, groundedCalls: f?.groundedCalls }
  })
}

async function afterLayout(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  })
}

type TextGeometry = {
  label: string
  text: string
  lineCount: number
  writingMode: string
  minTextWidth: number
  clippedX: number
  clippedY: number
}

async function measureVisibleText(locator: Locator, label: string, maxLines = 1): Promise<TextGeometry> {
  await expect(locator, label).toBeVisible()
  await locator.scrollIntoViewIfNeeded()
  const capture = () => locator.evaluate((el, metricLabel) => {
    const box = el.getBoundingClientRect()
    let left = Math.max(0, box.left), right = Math.min(innerWidth, box.right)
    let top = Math.max(0, box.top), bottom = Math.min(innerHeight, box.bottom)
    for (let ancestor: Element | null = el.parentElement; ancestor && ancestor !== document.documentElement; ancestor = ancestor.parentElement) {
      if (!(ancestor instanceof HTMLElement)) continue
      const style = getComputedStyle(ancestor)
      const frame = ancestor.getBoundingClientRect()
      if (style.overflowX !== 'visible' && ancestor.clientWidth) {
        left = Math.max(left, frame.left + ancestor.clientLeft)
        right = Math.min(right, frame.left + ancestor.clientLeft + ancestor.clientWidth)
      }
      if (style.overflowY !== 'visible' && ancestor.clientHeight) {
        top = Math.max(top, frame.top + ancestor.clientTop)
        bottom = Math.min(bottom, frame.top + ancestor.clientTop + ancestor.clientHeight)
      }
    }
    const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const lines: number[] = []
    const chunks: string[] = []
    let clippedX = 0, clippedY = 0, minTextWidth = Infinity
    for (let node = text.nextNode(); node; node = text.nextNode()) {
      if (!node.textContent?.trim() || node.parentElement?.closest('[aria-hidden="true"]')) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      const rects = [...range.getClientRects()].filter(rect => rect.width > 0.5 && rect.height > 0.5)
      if (!rects.length) continue
      chunks.push(node.textContent.trim())
      for (const r of rects) {
        if (!lines.some(y => Math.abs(y - r.top) <= 3)) lines.push(r.top)
        clippedX = Math.max(clippedX, left - r.left, r.right - right, 0)
        clippedY = Math.max(clippedY, top - r.top, r.bottom - bottom, 0)
        minTextWidth = Math.min(minTextWidth, r.width)
      }
    }
    return {
      label: metricLabel, text: chunks.join(' '), lineCount: lines.length, writingMode: getComputedStyle(el).writingMode,
      minTextWidth: Number.isFinite(minTextWidth) ? minTextWidth : 0, clippedX, clippedY,
    }
  }, label)
  await expect.poll(async () => {
    const m = await capture()
    return m.text && m.minTextWidth > 0 && m.lineCount > 0 && m.lineCount <= maxLines &&
      m.writingMode === 'horizontal-tb' && m.clippedX <= 1 && m.clippedY <= 1 ? 'fits' : JSON.stringify(m)
  }, { message: label + ': real text ranges must be fully visible and horizontal' }).toBe('fits')
  return capture()
}

async function assertViewWidth(pane: Locator, label: string) {
  await expect(pane, label).toBeVisible()
  await expect.poll(() => pane.evaluate(el => {
    const rect = el.getBoundingClientRect()
    return Math.max(0, -rect.left, rect.right - innerWidth, el.scrollWidth - el.clientWidth,
      document.documentElement.scrollWidth - document.documentElement.clientWidth)
  }), { message: label + ': no horizontal overflow' }).toBeLessThanOrEqual(1)
}

async function closeSettings(page: Page, anchor: Locator) {
  await expect(anchor).toBeVisible()
  await expect(anchor).toHaveAttribute('data-settings-focus-highlight', /^(pulse|steady)$/)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-settings-scroll]')).toHaveCount(0)
}

async function verifyGitHub(fixture: R30Fixture) {
  const { page } = fixture
  await installR30GitHubFixture(fixture, true)
  await openR30View(fixture, 'github')
  const article = page.getByRole('article', { name: ja('github.githubRepositoryIntensiveReading') })
  const row = page.locator('button[data-github-repo="' + REPO + '"]')
  const listNotice = page.locator('[data-github-list-state]')
  const all = page.getByRole('button', { name: ja('github.allTimeList'), exact: true })
  const refresh = page.getByRole('button', { name: ja('github.refreshTheList'), exact: true })
  const pat = page.getByRole('button', { name: ja('github.openPatSettings'), exact: true })
  await expect(row).toBeVisible()
  await all.click()
  await expect(listNotice).toHaveAttribute('data-github-list-state', 'pending')
  await expect(listNotice.getByRole('status')).toContainText(ja('github.readingRepository'))
  await failDeferred(fixture, 'github')
  await expect(listNotice.getByRole('status')).toHaveText(ja('github.apiForbidden'))
  const forbidden = await measureVisibleText(listNotice.getByRole('status'), 'GitHub 403 explanation', 6)
  await pat.click()
  await closeSettings(page, page.locator('[data-settings-anchor="sources-github-pat"]'))
  await refresh.click()
  await expect(listNotice.getByRole('status')).toHaveText(ja('github.apiRateLimit'))
  await refresh.click()
  await expect(listNotice.getByRole('status')).toContainText(ja('github.offline'))
  await expect(listNotice.getByRole('status')).toContainText(ja('github.showingCache'))
  await expect(row).toBeVisible()
  await expect(pat).toHaveCount(0)
  await refresh.click()
  await expect(listNotice).toHaveAttribute('data-github-list-state', 'live')
  await row.click()
  const title = article.getByRole('heading', { name: REPO_HEADING, level: 1, exact: true })
  const readme = article.getByRole('heading', { name: README_HEADING, exact: true })
  await expect(article.locator('[data-github-readme-state="live"]')).toBeVisible()
  await expect(article).toContainText('123,456')
  await assertViewWidth(article, 'GitHub reader pane')
  return [
    forbidden,
    await measureVisibleText(row.locator('strong'), 'GitHub result repository name'),
    await measureVisibleText(title, 'GitHub repo title', 2),
    await measureVisibleText(readme, 'GitHub Japanese README heading', 2),
    await measureVisibleText(article.getByRole('radio', { name: ja('github.readmeIntensiveReading'), exact: true }), 'GitHub Japanese README tab'),
  ]
}

async function seedDossier(fixture: R30Fixture) {
  await assertIsolated(fixture)
  const rows = await fixture.page.evaluate(async (title) => {
    const bridge = (window as unknown as { glassNewsDesktop: { dossier: {
      create: (input: { title: string; targetPlatform: 'wechat' }) => Promise<unknown>
      list: () => Promise<DossierSummary[]>
    } } }).glassNewsDesktop
    await bridge.dossier.create({ title, targetPlatform: 'wechat' })
    return await bridge.dossier.list()
  }, DOSSIER)
  expect(rows.map(row => row.title), 'fresh real local dossier store').toEqual([DOSSIER])
  return rows
}

async function verifyDossier(fixture: R30Fixture) {
  const { page } = fixture
  const rows = await seedDossier(fixture)
  await openR30View(fixture, 'watchlist')
  // Open the group first, so only the dossier segment reads through the injected failure.
  await page.getByRole('tab').filter({ hasText: ja('r41.watch.notes') }).click()
  const segment = page.locator('[data-watch-segments]').getByRole('radio', { name: ja('dossier.tabLabel'), exact: true })
  await expect(segment).toBeVisible()
  await installReadRecovery(fixture, 'dossier', rows)
  await segment.click()
  const rail = page.getByRole('complementary', { name: ja('dossier.title'), exact: true })
  const workspace = page.getByTestId('dossier-workspace')
  await expect(rail.getByRole('status')).toHaveText(ja('common.loading'))
  await failDeferred(fixture, 'dossier')
  await expect(rail.getByRole('alert')).toContainText(ja('dossier.listFailed'))
  await expect(rail.getByText(DOSSIER, { exact: true })).toHaveCount(0)
  const retry = rail.getByRole('button', { name: ja('common.retry'), exact: true })
  const evidence = [await measureVisibleText(retry, 'Dossier retry button')]
  await retry.click()
  await expect(rail.getByRole('alert')).toHaveCount(0)
  await expect(rail.getByText(DOSSIER, { exact: true })).toBeVisible()
  const heading = workspace.getByRole('heading', { name: DOSSIER, exact: true })
  evidence.push(await measureVisibleText(heading, 'Dossier Japanese selected heading', 2))
  await assertViewWidth(workspace, 'Dossier content pane')
  const tabList = workspace.getByRole('tablist', { name: ja('dossier.title'), exact: true })
  await expect(tabList.getByRole('tab')).toHaveCount(5)
  for (const key of DOSSIER_TABS) {
    const tab = tabList.getByTestId('dossier-subtab-' + key)
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    const empty = workspace.getByTestId('dossier-empty-' + key)
    await expect(empty).toBeVisible()
    evidence.push(await measureVisibleText(tab.locator('[data-dossier-tab-label]'), 'Dossier Japanese ' + key + ' subtab'))
  }
  return evidence
}

async function verifyReader(fixture: R30Fixture) {
  await openR30View(fixture, 'realtime')
  await openR30FixtureArticle(fixture)
  const { page } = fixture
  const article = page.getByRole('article', { name: ja('common.localTextReader'), exact: true }).filter({ visible: true })
  const doc = article.locator('[data-reader-body]')
  await expect(doc).toBeVisible()
  // Bilingual paragraphs use a div, not a p. Require all actual article blocks in their original order.
  const blocks = doc.locator('[data-block-index]')
  await expect.poll(() => blocks.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-block-index'))), {
    message: 'reader renders every distinct block of the 40-paragraph cached article',
  }).toEqual(Array.from({ length: 40 }, (_, index) => String(index)))
  const firstParagraph = doc.locator('[data-block-index="0"]')
  await expect(firstParagraph).toContainText(r30OrbitalParagraph(0))
  await expect(doc.locator('[data-block-index="39"]')).toContainText(r30OrbitalParagraph(39))
  const headline = article.getByRole('heading', { level: 1 })
  await expect(headline).toContainText(ARTICLE.title)
  await expect(headline).toContainText(R30_TRANSLATED_TITLE)
  const mode = article.getByRole('radiogroup', { name: ja('reader.modeSwitch'), exact: true }).getByText(ja('reader.pureMode'), { exact: true })
  const more = article.locator('[data-r30-reader-more]')
  await expect(more).toHaveAccessibleName(ja('common.readMore'))
  await assertViewWidth(article, 'local reader content pane')
  const geometry = [
    await measureVisibleText(headline, 'Reader cached synthetic headline', 2),
    await measureVisibleText(firstParagraph, 'Reader real cached paragraph', 7),
    await measureVisibleText(mode, 'Reader Japanese clean-reading mode'),
  ]
  await more.click()
  const action = article.getByRole('menuitem', { name: ja('r20.copilot.title'), exact: true })
  geometry.push(await measureVisibleText(action, 'Reader Japanese contextual Copilot menu action'))
  return { geometry, action }
}

async function verifyCopilot(fixture: R30Fixture, open: Locator) {
  const { page } = fixture
  const historyReads: { stage: string; calls: number }[] = []
  async function expectHistoryReads(stage: string, calls: number) {
    await expect.poll(async () => (await faultCounts(fixture)).copilot, { message: 'Copilot session reads: ' + stage }).toBe(calls)
    historyReads.push({ stage, calls })
  }
  await installReadRecovery(fixture, 'copilot', [])
  await open.click()
  const drawer = page.locator('[data-copilot-drawer]')
  const historyLoading = drawer.getByRole('status').filter({ hasText: ja('r30Copilot.loading') })
  await expect(historyLoading).toBeVisible()
  await failDeferred(fixture, 'copilot')
  const historyFailure = drawer.getByRole('alert').filter({ hasText: ja('r30Copilot.sessionsFailed') })
  await expect(historyFailure).toBeVisible()
  await expectHistoryReads('initial drawer read failed', 1)
  await drawer.getByRole('button', { name: ja('r30Copilot.retry'), exact: true }).click()
  await expect(historyFailure).toHaveCount(0)
  await expect(historyLoading).toHaveCount(0)
  await expectHistoryReads('explicit user retry completed', 2)
  await expect(drawer.getByRole('textbox', { name: ja('r20.copilot.askPlaceholder') })).toHaveValue(ARTICLE.title)
  const cloudQuestion = drawer.locator('[data-copilot-ask-grounded]')
  const localQuestion = drawer.locator('[data-copilot-ask-local]')
  await expect(cloudQuestion).toBeDisabled()
  await expect(localQuestion).toBeEnabled()
  const chips = drawer.locator('[data-copilot-quick-question]')
  await expect(chips).toHaveCount(3)
  await assertViewWidth(drawer, 'Copilot drawer')
  const geometry = [
    await measureVisibleText(drawer.getByRole('heading', { name: ja('r20.copilot.title'), exact: true }), 'Copilot Japanese heading'),
    await measureVisibleText(localQuestion, 'Copilot local question button'),
    await measureVisibleText(cloudQuestion, 'Copilot disabled optional model button'),
  ]
  for (const key of ['facts', 'compare', 'verify']) {
    geometry.push(await measureVisibleText(drawer.locator('[data-copilot-quick-question="' + key + '"]'), 'Copilot Japanese ' + key + ' chip', 2))
  }
  await expectHistoryReads('before the user asks locally', 2)
  await drawer.locator('[data-copilot-quick-question="facts"]').click()
  const conversation = drawer.locator('[data-copilot-conversation]')
  const local = conversation.getByText(ja('r20.copilot.localMode'), { exact: true })
  await expect(local).toBeVisible()
  await expect(conversation.getByText(ja('r20.copilot.citations'), { exact: true })).toBeVisible()
  const citedArticle = conversation.getByRole('button').filter({ hasText: /^\[S\d+\]/ }).filter({ hasText: ARTICLE.title })
  await expect(citedArticle.first()).toBeVisible()
  // A successful local reply reloads its messages and refreshes the history together.
  await expectHistoryReads('local reply refreshed session history', 3)
  await expect(historyLoading).toHaveCount(0)
  const settings = drawer.locator('[data-copilot-model-settings]')
  await expect(settings).toBeVisible()
  await settings.click()
  await closeSettings(page, page.locator('[data-settings-anchor="byok-providers"]'))
  return { geometry, historyReads }
}

export async function verifyR30JaDeepViews(fixture: R30Fixture, info: TestInfo): Promise<void> {
  const { page } = fixture
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja-JP')
  await afterLayout(page)
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  expect([[1440, 900], [1180, 760]]).toContainEqual([viewport.width, viewport.height])
  const github = await test.step('GitHub: Japanese geometry, 403/429/offline, PAT, retry', () => verifyGitHub(fixture))
  const dossier = await test.step('Dossier: local read retry and five Japanese subviews', () => verifyDossier(fixture))
  const reader = await test.step('Reader: cached long article, Japanese controls and contextual menu', () => verifyReader(fixture))
  const copilot = await test.step('Copilot: local history retry, Japanese controls and actual Zero-AI citation', () => verifyCopilot(fixture, reader.action))
  const counts = await faultCounts(fixture)
  expect(counts).toEqual({ github: 4, dossier: 2, copilot: 3, groundedCalls: 0 })
  await info.attach('R30 Japanese deep-view geometry and recovery', {
    body: JSON.stringify({ viewport, github, dossier, reader: reader.geometry, copilot: copilot.geometry,
      copilotHistoryReads: copilot.historyReads, counts,
      scope: 'Real Windows renderer and local store; synthetic failure inputs only at the named IPC test boundaries. No external GitHub or model service.' }, null, 2),
    contentType: 'application/json',
  })
}
