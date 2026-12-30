import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, normalize } from 'node:path'
import { DESKTOP_SCHEMA_VERSION } from './schema-version'

const prefix = 'gn-r30-windows-qa-'
const origin = 'https://glassnews-r30-qa.test'
const adapterIds = [
  'cls', 'thepaper', 'zhihu', 'weibo', 'baidu', 'toutiao', 'bilibili', 'douyin', 'ithome', 'sspai',
  'juejin', 'qbitai', 'aibase', 'wallstreetcn', 'qqnews', 'netease', 'kr36', 'jin10', 'gelonghui',
  'eastmoney', 'ifeng', 'chinanews', 'v2ex', 'geekpark', 'tieba', 'dongqiudi', 'hupu', 'smzdm',
  'googletrends', 'hn', 'github', 'producthunt', 'anthropic',
]
const legacyPlatforms = ['weibo', 'zhihu', 'bilibili', 'cls', 'x', 'reddit', 'hn', 'rss']
export const R30_ARTICLES = ([
  ['orbital', 'OpenAI Lunar Flight Report', 'cls'],
  ['transit', '本地新闻：城市轨道资料更新', 'ithome'],
  ['battery', '本地新闻：电池资料对比', 'juejin'],
] as const).map(([slug, title, platform], index) => ({
  slug, title, platform, id: 'r30-qa-' + slug, topicId: 'r30-qa-topic-' + slug,
  url: origin + '/' + slug, heat: 99 - index * 10, rank: 1 + index * 7,
}))
export const R30_TRANSLATED_TITLE = 'R30 验收翻译：OpenAI 月球飞行报道'
export const R30_JA_SIZES = [{ width: 1440, height: 900 }, { width: 1180, height: 760 }] as const

type Locale = 'zh-CN' | 'ja-JP'
type Scale = 1 | 1.25 | 1.5
type Size = { width: number; height: number }
type Rect = Size & { x: number; y: number }
type DpiSample = {
  nativeRequested: Size; nativeContentBounds: Rect; nativeOuterBounds: Rect; displayWorkArea: Rect
  displayScaleFactor: number; physicalScreenContentBounds: Rect; zoomFactor: number
  rendererViewport: Size; effectiveDpr: number
}
export type R30View = 'realtime' | 'channels' | 'github' | 'watchlist' | 'ai_desk'
export type R30Fixture = {
  app: ElectronApplication; page: Page; profile: string; locale: Locale; scale: Scale
  size: Size; requestedSize: Size; dpiCalibration?: DpiSample & { attempts: DpiSample[] }
}
type FixtureOptions = {
  locale?: Locale; scale?: Scale; size?: Size
  frontPageDefault?: 'overview' | 'article'; priorReading?: boolean
}
type Article = typeof R30_ARTICLES[number]

export function r30OrbitalParagraph(index: number) {
  return 'R30 synthetic orbital paragraph ' + String(index + 1).padStart(2, '0') +
    '. The lunar flight date and the scientific method are distinct pieces of evidence. ' +
    'This invented article is a local Windows reading fixture. It is not a published report.'
}

function articleBlocks(article: Article) {
  return Array.from({ length: article.slug === 'orbital' ? 40 : 5 }, (_, index) => ({
    type: 'paragraph',
    text: article.slug === 'orbital' ? r30OrbitalParagraph(index) : `${article.title}。第 ${index + 1} 段，仅供离线验收。`,
  }))
}

function writeFixtureSettings(profile: string, locale: Locale, options: FixtureOptions) {
  writeFileSync(join(profile, 'settings.json'), JSON.stringify({
    appearance: {
      language: locale, followSystemDark: false, paperTheme: 'studio-white',
      sidebarDefault: 'expanded', rightRailDefault: 'expanded', startupView: 'realtime', uiScale: 100,
    },
    reading: { frontPageDefault: options.frontPageDefault ?? 'article', onboardingDismissed: true, autoWebViewOnFallback: false },
    translation: { engineMigrationVersion: 1, engine: 'free-direct', targetLang: 'zh-CN', displayMode: 'bilingual',
      style: 'editorial', autoTranslateOnOpen: false, autoTranslateListTitles: false },
    sources: {
      rssCatalogVersion: 5, networkMode: 'cn-direct',
      enabledAdapters: Object.fromEntries(adapterIds.map((id) => [id, false])),
      enabledPlatforms: Object.fromEntries(legacyPlatforms.map((id) => [id, false])),
      cnRssPresets: [], globalRssPresets: [], customRssUrls: [], enabledSourcePacks: {},
    },
    updates: { autoCheckOnStartup: false },
  }), 'utf8')
}

// Fixed default-glossary fingerprint from computeGlossaryFingerprint(mergeGlossaryEntries('')).
// Actual renderer hydration and the bilingual control still have to find these local cache entries.
const glossaryFingerprint = '17c6af06860b1952'
export function fixtureTranslationKey(text: string) {
  const input = ['zh-CN', 'editorial', glossaryFingerprint, text].join(String.fromCharCode(0))
  const hash = (seed: number) => {
    let value = seed >>> 0
    for (let i = 0; i < input.length; i++) value = Math.imul(value ^ input.charCodeAt(i), 0x01000193) >>> 0
    return value.toString(16).padStart(8, '0')
  }
  return 'tr_' + hash(0x811c9dc5) + hash(0x9e3779b9)
}

function writeFixtureTranslations(profile: string) {
  const now = new Date().toISOString()
  const [orbital] = R30_ARTICLES
  const pairs = [[orbital.title, R30_TRANSLATED_TITLE], ...articleBlocks(orbital).map(({ text }, index) =>
    [text, `R30 验收离线双语第 ${index + 1} 段。只用于检验本地阅读，不调用翻译服务。`])]
  const entries = Object.fromEntries(pairs.map(([sourceText, translatedText]) => {
    const cacheKey = fixtureTranslationKey(sourceText)
    return [cacheKey, { cacheKey, sourceText, translatedText, detectedLang: 'en', targetLang: 'zh-CN', style: 'editorial',
      engineLabel: 'R30 offline cache fixture', engineTier: 'free', origin: 'sample', createdAt: now, lastAccessedAt: now }]
  }))
  writeFileSync(join(profile, 'translations.json'), JSON.stringify({ version: 1, labelVersion: 2, updatedAt: now, entries }), 'utf8')
}

function seedPublishedData(profile: string, priorReading: boolean) {
  const db = new DatabaseSync(join(profile, 'glassnews.db'))
  try {
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; BEGIN IMMEDIATE')
    const topic = db.prepare("INSERT INTO topics (id,headline,neutral_summary,tags_json,category,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,updated_at) VALUES (?,?,?,'[]','tech',?,0,'','[7,12,18]',?)")
    const source = db.prepare(`INSERT INTO sources
      (id,url,platform,region,title,excerpt,published_at,captured_at,content_hash,raw_payload,sentiment,time_basis,source_label,article_cached,network_tier,source_rank)
      VALUES (?,?,?,'cn',?,?,?,?,?,'{}','neutral','source-published',?,1,'cn-direct',?)`)
    const link = db.prepare('INSERT INTO topic_sources (topic_id,source_id) VALUES (?,?)')
    const discover = db.prepare("INSERT INTO observation_runs (board,observed_at,status,tier) VALUES (?,?,'success','cn-direct')")
    const observation = db.prepare(`INSERT INTO topic_observations
      (topic_id,source_id,board,tier,observed_at,kind,title,url,published_at,rank,rank_delta,eligible,excerpt,time_basis)
      VALUES (?,?,?,'cn-direct',?,'sample',?,?,?,?,0,1,?,'source-published')`)
    const provenance = db.prepare("INSERT INTO source_provenance (source_id,shingle_sig,reprint_group_key,is_reprint,provenance_kind,rumor_signal,computed_at) VALUES (?,?, '',0,'earliest_observed','none',?)")
    const cache = db.prepare(`INSERT INTO article_cache
      (url_hash,url,title,byline,site_name,published_at,blocks_json,plain_text,excerpt,status,content_source,error_message,fetched_at)
      VALUES (?,?,?,'R30 Fixture','Synthetic Local Archive',?,?,?,?,'ok','readability',NULL,?)`)
    const indexArticle = db.prepare(`INSERT INTO search_index_docs
      (doc_id,kind,entity_id,title,body,platform,source_label,url,published_at,updated_at)
      VALUES (?,'article',?,?,?,?,?,?,?,?)`)
    const now = Date.now()
    for (const [index, article] of R30_ARTICLES.entries()) {
      const timestamp = new Date(now - (index + 1) * 1000).toISOString()
      const blocks = articleBlocks(article)
      const excerpt = blocks[0].text
      topic.run(article.topicId, article.title, excerpt, article.heat, timestamp)
      source.run(article.id, article.url, article.platform, article.title, excerpt, timestamp, timestamp, 'local-fixture-' + article.id, 'R30 Fixture ' + article.platform, article.rank)
      link.run(article.topicId, article.id)
      provenance.run(article.id, (index + 1).toString(16).padStart(16, '0'), timestamp)
      discover.run(article.platform, timestamp)
      observation.run(article.topicId, article.id, article.platform, timestamp, article.title, article.url, timestamp, article.rank, excerpt)
      const hash = createHash('sha256').update(article.url).digest('hex').slice(0, 24)
      const body = blocks.map((part) => part.text).join('\n')
      cache.run(hash, article.url, article.title, timestamp, JSON.stringify(blocks), body, excerpt, timestamp)
      indexArticle.run('article:' + hash, hash, article.title, body, article.platform, 'R30 Fixture ' + article.platform, article.url, timestamp, timestamp)
    }
    if (priorReading) {
      const orbital = R30_ARTICLES[0]
      const yesterday = new Date(now)
      yesterday.setDate(yesterday.getDate() - 1)
      yesterday.setHours(18, 30, 0, 0)
      const date = yesterday.toISOString()
      db.prepare('INSERT INTO reading_progress(normalized_url,article_url,scroll_ratio,block_index,scroll_top,updated_at) VALUES (?,?,.42,14,444,?)')
        .run(orbital.url, orbital.url, date)
      db.prepare(`INSERT INTO reading_history
        (normalized_url,url,title,platform,source_label,topic_id,progress_ratio,first_read_at,last_read_at)
        VALUES (?,?,?,?,'R30 Fixture cls',?,.42,?,?)`)
        .run(orbital.url, orbital.url, orbital.title, orbital.platform, orbital.topicId, date, date)
    }
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

function checkedProfile(profile: string, temporary = realpathSync(tmpdir())) {
  const real = realpathSync(profile)
  if (dirname(real) !== temporary || !basename(real).startsWith(prefix)) {
    throw new Error('R30 only accesses a checked, freshly created fixture profile')
  }
  return real
}

async function waitForR30Shell(fixture: R30Fixture) {
  const { page, locale } = fixture
  await expect(page.locator('html')).toHaveAttribute('lang', locale, { timeout: 30_000 })
  await expect(page.getByRole('navigation', { name: locale === 'ja-JP' ? 'コアビュー' : '核心视图' })).toBeVisible()
}

async function launchR30(profile: string, locale: Locale, scale: Scale) {
  const env: Record<string, string> = {
    ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string')),
    GLASSNEWS_DISABLE_TRAY: '1', GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1',
    GLASSNEWS_DISABLE_SHELL_SHORTCUT: '1', PLAYWRIGHT_TEST: '1',
  }
  for (const name of ['ELECTRON_RENDERER_URL', 'ELECTRON_RUN_AS_NODE', 'ELECTRON_USER_DATA_DIR', 'VITEST']) delete env[name]
  return electron.launch({
    args: ['.', '--user-data-dir=' + profile, '--disable-background-networking', '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost', '--force-device-scale-factor=' + scale],
    chromiumSandbox: true, locale, timeout: 45_000, env,
  })
}

/** Quits the fixture's own process and starts it again on the same disposable profile. */
export async function restartR30(fixture: R30Fixture) {
  await fixture.app.close()
  fixture.app = await launchR30(checkedProfile(fixture.profile), fixture.locale, fixture.scale)
  fixture.page = await fixture.app.firstWindow({ timeout: 30_000 })
  fixture.page.setDefaultTimeout(10_000)
  await waitForR30Shell(fixture)
}

export async function withR30Window(options: FixtureOptions, run: (fixture: R30Fixture) => Promise<void>) {
  const temporary = realpathSync(tmpdir())
  const profile = mkdtempSync(join(temporary, prefix))
  const locale = options.locale ?? 'zh-CN'
  const scale = options.scale ?? 1
  const size = options.size ?? { width: 1180, height: 760 }
  let app: ElectronApplication | undefined
  let fixture: R30Fixture | undefined
  try {
    checkedProfile(profile, temporary)
    writeFixtureSettings(profile, locale, options)
    writeFixtureTranslations(profile)
    app = await launchR30(profile, locale, scale)
    const runtime = await app.evaluate(({ app: electronApp }) => ({
      userData: electronApp.getPath('userData'), noSandbox: electronApp.commandLine.hasSwitch('no-sandbox'),
    }))
    expect(normalize(runtime.userData), 'real userData must be the exact disposable fixture').toBe(normalize(profile))
    expect(runtime.noSandbox).toBe(false)
    const page = await app.firstWindow({ timeout: 30_000 })
    page.setDefaultTimeout(10_000)
    fixture = { app, page, profile, locale, scale, size, requestedSize: size }
    await waitForR30Shell(fixture)
    expect(await page.evaluate(async () => {
      const bridge = (window as unknown as { glassNewsDesktop: { storageGetStats: () => Promise<{ schemaVersion: number }> } }).glassNewsDesktop
      return (await bridge.storageGetStats()).schemaVersion
    })).toBe(DESKTOP_SCHEMA_VERSION)
    seedPublishedData(checkedProfile(profile, temporary), options.priorReading === true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitForR30Shell(fixture)
    if (scale === 1) await resizeR30(fixture, size.width, size.height)
    else await calibrateR30Dpi(fixture)
    await expect(r30FixtureRow(fixture)).toBeVisible({ timeout: 15_000 })
    await run(fixture)
  } finally {
    // A restart replaces the process, so close whichever one the fixture holds now.
    const current = fixture?.app ?? app
    try { if (current && current.process().exitCode === null) await current.close() } finally {
      const safe = checkedProfile(profile, temporary)
      rmSync(safe, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
}

export async function resizeR30(fixture: R30Fixture, width: number, height: number) {
  const browserWindow = await fixture.app.browserWindow(fixture.page)
  try {
    await browserWindow.evaluate((win, expected) => {
      if (win.isMaximized()) win.unmaximize()
      win.setContentSize(expected.width, expected.height)
    }, { width, height })
  } finally { await browserWindow.dispose() }
  await fixture.page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height], { timeout: 15_000 })
  await fixture.page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  })
}

async function sampleNativeSize(fixture: R30Fixture, nativeRequested: Size): Promise<DpiSample> {
  const handle = await fixture.app.browserWindow(fixture.page)
  let id: number
  try {
    id = await handle.evaluate((win, expected) => {
      if (win.isMaximized()) win.unmaximize()
      win.setContentSize(expected.width, expected.height)
      return win.id
    }, nativeRequested)
  } finally { await handle.dispose() }
  const drawn = await fixture.page.evaluate(async () => {
    await document.fonts.ready
    let last = ''
    let stable = 0
    for (let i = 0; i < 36 && stable < 4; i++) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      const current = [innerWidth, innerHeight, devicePixelRatio].join(':')
      stable = last === current ? stable + 1 : 0
      last = current
    }
    if (stable < 4) throw Error('The actual high-DPI renderer viewport did not settle')
    return { rendererViewport: { width: innerWidth, height: innerHeight }, effectiveDpr: devicePixelRatio }
  })
  const native = await fixture.app.evaluate(({ BrowserWindow, screen }, id) => {
    const win = BrowserWindow.fromId(id)
    if (!win || !win.isVisible() || win.isMinimized()) throw Error('No visible native fixture window available for DPI')
    const nativeContentBounds = win.getContentBounds()
    const nativeOuterBounds = win.getBounds()
    const display = screen.getDisplayMatching(nativeOuterBounds)
    return {
      nativeContentBounds, nativeOuterBounds, displayWorkArea: display.workArea, displayScaleFactor: display.scaleFactor,
      physicalScreenContentBounds: screen.dipToScreenRect(win, nativeContentBounds), zoomFactor: win.webContents.getZoomFactor(),
    }
  }, id)
  return { nativeRequested, ...native, ...drawn }
}

async function calibrateR30Dpi(fixture: R30Fixture) {
  const requested = fixture.requestedSize
  const initial = await sampleNativeSize(fixture, requested)
  const attempts = [initial]
  const { nativeContentBounds: native, nativeOuterBounds: outer, rendererViewport: css, displayWorkArea: work } = initial
  expect(initial.effectiveDpr, 'DPI calibration uses Chromium process scale, not window zoom').toBe(fixture.scale)
  expect(initial.zoomFactor).toBe(1)
  expect(css.width > 0 && css.height > 0 && native.width > 0 && native.height > 0).toBe(true)

  // On Windows the native window's DIPs can differ from forced Chromium CSS units.
  // Derive an adjustment from the actual reported ratio, bounded by the display's work area.
  const fitWidth = Math.max(1, work.width - Math.max(0, outer.width - native.width))
  const fitHeight = Math.max(1, work.height - Math.max(0, outer.height - native.height))
  const candidate = {
    width: Math.min(fitWidth, Math.round(requested.width * native.width / css.width)),
    height: Math.min(fitHeight, Math.round(requested.height * native.height / css.height)),
  }
  if ((css.width !== requested.width || css.height !== requested.height) &&
    (candidate.width !== native.width || candidate.height !== native.height)) {
    attempts.push(await sampleNativeSize(fixture, candidate))
  }
  const final = attempts[attempts.length - 1]
  expect(final.effectiveDpr).toBe(fixture.scale)
  expect(final.zoomFactor).toBe(1)
  expect(final.rendererViewport.width).toBeGreaterThan(0)
  expect(final.rendererViewport.height).toBeGreaterThan(0)
  fixture.size = final.rendererViewport
  fixture.dpiCalibration = { ...final, attempts }
}

export async function openR30View(fixture: R30Fixture, view: R30View) {
  const button = fixture.page.locator('button').filter({ has: fixture.page.locator('[data-r29-nav-label=' + JSON.stringify(view) + ']') })
  await expect(button).toHaveCount(1)
  await button.click()
  await expect(button).toHaveAttribute('aria-current', 'page')
}

export function r30FixtureRow(fixture: R30Fixture, article = R30_ARTICLES[0]) {
  return fixture.page.locator('[data-pulse-key-row=' + JSON.stringify(article.topicId) + ']')
}

export async function openR30FixtureArticle(fixture: R30Fixture, article = R30_ARTICLES[0]) {
  await r30FixtureRow(fixture, article).click()
  const reader = fixture.page.locator('[data-r30-reading-source=' + JSON.stringify(article.id) + ']')
  await expect(reader.locator('[data-reader-body]')).toBeVisible({ timeout: 12_000 })
  await expect(reader.locator('[data-reader-body]')).toContainText(articleBlocks(article)[0].text)
  return reader
}

export function r30DropDatabaseCounts(fixture: R30Fixture) {
  const database = new DatabaseSync(join(checkedProfile(fixture.profile), 'glassnews.db'), { readOnly: true })
  try {
    database.exec('PRAGMA busy_timeout = 5000')
    const total = (table: 'topics' | 'sources' | 'local_imported_docs') =>
      Number(database.prepare('SELECT count(*) AS count FROM ' + table).get()?.count)
    return { topics: total('topics'), sources: total('sources'), documents: total('local_imported_docs') }
  } finally { database.close() }
}
