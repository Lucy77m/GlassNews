import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, normalize } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DESKTOP_SCHEMA_VERSION } from './schema-version'

const PROFILE_PREFIX = 'gn-r29-qa-'
const ADAPTERS = [
  'cls', 'thepaper', 'zhihu', 'weibo', 'baidu', 'toutiao', 'bilibili', 'douyin', 'ithome', 'sspai',
  'juejin', 'qbitai', 'aibase', 'wallstreetcn', 'qqnews', 'netease', 'kr36', 'jin10', 'gelonghui',
  'eastmoney', 'ifeng', 'chinanews', 'v2ex', 'geekpark', 'tieba', 'dongqiudi', 'hupu', 'smzdm',
  'googletrends', 'hn', 'github', 'producthunt', 'anthropic',
]
const PLATFORMS = ['weibo', 'zhihu', 'bilibili', 'cls', 'x', 'reddit', 'hn', 'rss']

export const FIXTURE_TITLES = ['R29 合成正文章节甲', 'R29 合成正文章节乙', 'R29 合成正文章节丙'] as const
export type Locale = 'zh-CN' | 'ja-JP'
type FixtureOptions = {
  locale?: Locale
  unclean?: boolean
  topics?: number
  frontPageDefault?: 'overview' | 'article'
}

function seedTopics(dir: string, count: number): void {
  // Use the real migrated schema, not a simplified mock. Synthetic URLs never need fetching.
  const db = new DatabaseSync(join(dir, 'glassnews.db'))
  try {
    db.exec('PRAGMA busy_timeout = 5000; BEGIN IMMEDIATE')
    const now = new Date()
    const topic = db.prepare(
      'INSERT INTO topics (id,headline,neutral_summary,tags_json,category,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,updated_at) VALUES (?,?,?,\'[]\',\'tech\',?,0,\'\',\'[7,12,18]\',?)',
    )
    const source = db.prepare(
      'INSERT INTO sources (id,url,platform,region,title,excerpt,published_at,captured_at,content_hash,raw_payload,sentiment,time_basis,source_label,article_cached) VALUES (?,?,?,\'cn\',?,?,?,?,?,\'{}\',\'neutral\',\'source-published\',?,?)',
    )
    const link = db.prepare('INSERT INTO topic_sources (topic_id,source_id) VALUES (?,?)')
    const provenance = db.prepare(
      'INSERT INTO source_provenance (source_id,shingle_sig,reprint_group_key,is_reprint,provenance_kind,rumor_signal,computed_at) VALUES (?,?,\'\',0,?,\'none\',?)',
    )
    const cache = db.prepare(
      'INSERT INTO article_cache (url_hash,url,title,byline,site_name,published_at,blocks_json,plain_text,excerpt,status,content_source,error_message,fetched_at) VALUES (?,?,?,\'合成作者\',\'验收夹具\',?,?,?,?,\'ok\',\'readability\',NULL,?)',
    )
    function addSource(topicId: string, id: string, title: string, timestamp: string, index: number) {
      const url = 'https://glassnews-r29-qa.test/' + id
      const hasBody = index < FIXTURE_TITLES.length
      const excerpt = title + '。此内容仅用于离线回归测试。'
      source.run(id, url, 'cls', title, excerpt, timestamp, timestamp, 'local-fixture-' + id, '验收夹具', Number(hasBody))
      link.run(topicId, id)
      provenance.run(id, (index + 1).toString(16).padStart(16, '0'), 'earliest_observed', timestamp)
      if (hasBody) {
        const blocks = [
          { type: 'paragraph', text: title + '。本段用于验证真实精读页面，不依赖网络。' },
          { type: 'paragraph', text: '本合成夹具的第二段，用来确认无系统语音时界面不假装正在朗读。' },
        ]
        const hash = createHash('sha256').update(url).digest('hex').slice(0, 24)
        cache.run(hash, url, title, timestamp, JSON.stringify(blocks), blocks.map((block) => block.text).join('\n'), excerpt, timestamp)
      }
    }
    for (let index = 0; index < count; index += 1) {
      const id = 'r29-qa-topic-' + index
      const title = FIXTURE_TITLES[index] ?? 'R29 验收分页样本 ' + String(index + 1)
      const timestamp = new Date(now.valueOf() - (index + 1) * 1000).toISOString()
      topic.run(id, title, title + '。仅供离线验收。', Math.max(5, 99 - index), timestamp)
      addSource(id, 'r29-qa-src-' + index, title, timestamp, index)
    }
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

export async function withR29Window(
  options: FixtureOptions,
  run: (app: ElectronApplication, page: Page) => Promise<void>,
): Promise<void> {
  const temporary = realpathSync(tmpdir())
  const dir = mkdtempSync(join(temporary, PROFILE_PREFIX))
  const locale = options.locale ?? 'zh-CN'
  let app: ElectronApplication | undefined
  try {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({
      appearance: { language: locale, followSystemDark: false, paperTheme: 'studio-white', sidebarDefault: 'expanded', rightRailDefault: 'expanded' },
      reading: { frontPageDefault: options.frontPageDefault ?? 'overview', tts: { engine: 'system' } },
      sources: {
        rssCatalogVersion: 5,
        networkMode: 'cn-direct',
        enabledAdapters: Object.fromEntries(ADAPTERS.map((id) => [id, false])),
        enabledPlatforms: Object.fromEntries(PLATFORMS.map((id) => [id, false])),
        cnRssPresets: [], globalRssPresets: [], customRssUrls: [], enabledSourcePacks: {},
      },
      updates: { autoCheckOnStartup: false },
    }), 'utf8')
    if (options.unclean) writeFileSync(join(dir, '.session-running'), String(Date.now()), 'utf8')

    // Exercise the built local source only. No packaged app/client profile or dev server.
    const env = {
      ...process.env, GLASSNEWS_DISABLE_TRAY: '1', GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1',
      GLASSNEWS_DISABLE_SHELL_SHORTCUT: '1', PLAYWRIGHT_TEST: '1',
    }
    delete (env as NodeJS.ProcessEnv).ELECTRON_RENDERER_URL
    delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE
    app = await electron.launch({
      args: ['.', '--user-data-dir=' + dir, '--force-device-scale-factor=1'],
      chromiumSandbox: process.platform === 'linux',
      locale,
      timeout: 45_000,
      env,
    })
    const actual = await app.evaluate(({ app: runtime }) => runtime.getPath('userData'))
    expect(normalize(actual), 'real Electron userData must be the fresh fixture').toBe(normalize(dir))
    const page = await app.firstWindow({ timeout: 30_000 })
    const waitForApp = async () => {
      await expect(page.locator('html')).toHaveAttribute('lang', locale, { timeout: 30_000 })
      await expect(page.getByRole('navigation', { name: locale === 'ja-JP' ? 'コアビュー' : '核心视图' })).toBeVisible()
    }
    await waitForApp()
    if (options.topics) {
      expect(await page.evaluate(async () => {
        const bridge = (window as unknown as { glassNewsDesktop: { storageGetStats: () => Promise<{ schemaVersion: number }> } }).glassNewsDesktop
        return (await bridge.storageGetStats()).schemaVersion
      })).toBe(DESKTOP_SCHEMA_VERSION)
      seedTopics(dir, options.topics)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await waitForApp()
      await expect(page.getByRole('button', { name: /R29 合成正文章节甲/ }).first()).toBeVisible({ timeout: 15_000 })
    }
    await run(app, page)
  } finally {
    try {
      if (app && app.process().exitCode === null) await app.close()
    } finally {
      const actual = realpathSync(dir)
      if (dirname(actual) !== temporary || !basename(actual).startsWith(PROFILE_PREFIX)) {
        throw new Error('Unexpected R29 fixture location; refusing recursive cleanup')
      }
      rmSync(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
}

export async function resizeR29(app: ElectronApplication, page: Page, width: number, height: number): Promise<void> {
  const window = await app.browserWindow(page)
  try {
    await window.evaluate((win, size) => {
      if (win.isMaximized()) win.unmaximize()
      win.setContentSize(size.width, size.height)
    }, { width, height })
  } finally {
    await window.dispose()
  }
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height], { timeout: 15_000 })
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  })
}
