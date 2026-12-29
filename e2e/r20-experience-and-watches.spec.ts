import { _electron as electron, expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DESKTOP_SCHEMA_VERSION } from './helpers/schema-version'

const hashUrl = (url: string) => createHash('sha256').update(url).digest('hex').slice(0, 24)
const makeUrl = (host: string, path: string) => ['https:', '', host, path].join('/')

const ADAPTER_IDS = [
  'cls', 'thepaper', 'zhihu', 'weibo', 'baidu', 'toutiao', 'bilibili', 'douyin', 'ithome', 'sspai',
  'juejin', 'qbitai', 'aibase', 'wallstreetcn', 'qqnews', 'netease', 'kr36', 'jin10', 'gelonghui',
  'eastmoney', 'ifeng', 'chinanews', 'v2ex', 'geekpark', 'tieba', 'dongqiudi', 'hupu', 'smzdm',
  'googletrends', 'hn', 'github', 'producthunt', 'anthropic',
]

/** 关闭全部默认信源与启动自动探测网络，保证 E2E 只面对确定性本地夹具。 */
function writeOfflineSettings(dir: string): void {
  const enabledAdapters = Object.fromEntries(ADAPTER_IDS.map((id) => [id, false]))
  writeFileSync(
    join(dir, 'settings.json'),
    JSON.stringify({
      sources: {
        rssCatalogVersion: 4,
        networkMode: 'cn-direct',
        enabledAdapters,
        enabledPlatforms: { weibo: false, zhihu: false, bilibili: false, cls: false, x: false, reddit: false, hn: false, rss: false },
        cnRssPresets: [],
        globalRssPresets: [],
        customRssUrls: [],
        enabledSourcePacks: {},
      },
      updates: { autoCheckOnStartup: false },
    }),
    'utf8',
  )
}

function seedR20Corpus(dir: string): void {
  const db = new DatabaseSync(join(dir, 'glassnews.db'))
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    const now = new Date()
    const nowIso = now.toISOString()

    const insertTopic = db.prepare(`
      INSERT OR REPLACE INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES (?, ?, ?, '[]', 'tech', ?, 0, '', ?, ?)
    `)
    const insertSource = db.prepare(`
      INSERT OR REPLACE INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label, article_cached)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 'neutral', 'source-published', ?, ?)
    `)
    const insertLink = db.prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)')
    const insertCache = db.prepare(`
      INSERT OR REPLACE INTO article_cache(url_hash, url, title, byline, site_name, published_at, blocks_json, plain_text, excerpt, status, content_source, error_message, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ok', 'readability', NULL, ?)
    `)

    const seedArticle = (topicId: string, sourceId: string, title: string, url: string, heat: number, body: string) => {
      insertTopic.run(topicId, title, `${title} 的本地摘要`, heat, JSON.stringify([heat - 8, heat - 4, heat]), nowIso)
      insertSource.run(sourceId, url, 'cls', 'cn', title, `${title} 摘要`, nowIso, nowIso, `h-${sourceId}`, '财联社', 1)
      insertLink.run(topicId, sourceId)
      const blocks = [
        { type: 'heading', level: 2, text: `${title} 正文要点` },
        { type: 'paragraph', text: body },
        { type: 'paragraph', text: `${body}。据公开报道整理，供本地精读与听读验证使用。` },
      ]
      const plain = blocks.map((block) => block.text).join('\n')
      insertCache.run(hashUrl(url), url, title, 'E2E 记者', '财联社', nowIso, JSON.stringify(blocks), plain, `${title} 摘要`, nowIso)
    }

    seedArticle(
      'r20-e2e-a', 'r20-e2e-src-a', 'R20 E2E 精读文章甲',
      makeUrl('example.com', 'r20-e2e-a'), 99,
      '国产 GPU 良率在本周提升至 72%，多家供应链厂商确认产线稼动率同步回升。',
    )
    seedArticle(
      'r20-e2e-b', 'r20-e2e-src-b', 'R20 E2E 精读文章乙',
      makeUrl('example.com', 'r20-e2e-b'), 98,
      '第二篇精读文章用于验证多标签切换、拖拽分栏与听读播控条。',
    )

    // Coverage topic: 4 independent dimensions + 1 folded reprint; missing tech_dev.
    insertTopic.run('r20-e2e-cov', 'R20 E2E 覆盖盲点议题', '五维信源覆盖验证议题', 97, JSON.stringify([88, 90, 97]), nowIso)
    const covSources: Array<[string, string, string, string, string, string, number]> = [
      ['r20-e2e-cov-cls', makeUrl('www.cls.cn', 'r20-e2e-cov'), 'cls', 'cn', '财联社', 'earliest_observed', 0],
      ['r20-e2e-cov-reuters', makeUrl('www.reuters.com', 'r20-e2e-cov'), 'rss', 'global', 'Reuters', 'earliest_observed', 0],
      ['r20-e2e-cov-weibo', makeUrl('weibo.com', 'r20-e2e-cov'), 'weibo', 'cn', '微博热搜', 'earliest_observed', 0],
      ['r20-e2e-cov-gov', makeUrl('www.gov.cn', 'r20-e2e-cov'), 'rss', 'cn', '官方公告', 'primary_clue', 0],
      ['r20-e2e-cov-reprint', makeUrl('weibo.com', 'r20-e2e-cov-reprint'), 'weibo', 'cn', '微博热搜', 'syndicated_reprint', 1],
    ]
    const insertProv = db.prepare(`
      INSERT OR REPLACE INTO source_provenance(source_id, shingle_sig, reprint_group_key, is_reprint, provenance_kind, rumor_signal, computed_at)
      VALUES (?, ?, ?, ?, ?, 'none', ?)
    `)
    covSources.forEach(([id, url, platform, region, label, provenanceKind, isReprint], index) => {
      insertSource.run(id, url, platform, region, `R20 E2E 覆盖来源 ${id}`, '覆盖盲点验证摘要', nowIso, nowIso, `h-${id}`, label, 0)
      insertLink.run('r20-e2e-cov', id)
      insertProv.run(id, String(index + 1).padStart(16, '0'), isReprint ? 'rg-e2e-cov' : '', isReprint, provenanceKind, nowIso)
    })
  } finally {
    db.close()
  }
}

test('R20 experience: tabs, split drag/reset, audio bar, copilot local evidence, blindspot strip and watch modals', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gn-r20-e2e-'))
  writeOfflineSettings(dir)
  const executablePath = process.env.GLASSNEWS_TEST_EXE
  try {
    const app = await electron.launch({
      locale: 'zh-CN',
      executablePath,
      chromiumSandbox: process.platform === 'linux',
      args: [...(executablePath ? [] : ['.']), '--user-data-dir=' + dir],
      env: { ...process.env, GLASSNEWS_DISABLE_TRAY: '1' },
    })
    try {
      const page = await app.firstWindow()
      await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible({ timeout: 30000 })
      await page.waitForTimeout(1500)

      // Ensure the current schema is initialized, then seed deterministic R20 fixtures and reload renderer.
      await page.evaluate(async () => {
        const api = (window as any).glassNewsDesktop
        await api.backendCapture({ targetMode: 'new', rawInput: 'R20 E2E 初始化占位' })
      })
      seedR20Corpus(dir)
      await page.reload()
      await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible({ timeout: 30000 })
      await page.waitForTimeout(1800)

      // 1) Multi-tab: open article A, open B in a new tab via the row menu, switch tabs, Ctrl+W closes active tab.
      await page.getByRole('button', { name: /R20 E2E 精读文章甲/ }).first().click()
      await expect(page.getByRole('heading', { name: 'R20 E2E 精读文章甲', exact: true, level: 1 })).toBeVisible({ timeout: 15000 })
      // R31 W3: opening in a new tab moved from a row button into the row's own menu.
      const rowB = page.locator('[data-virtual-row] article').filter({ hasText: 'R20 E2E 精读文章乙' })
      await rowB.hover()
      await rowB.getByRole('button', { name: /^更多操作/ }).click()
      await page.locator('[data-editorial-action="open-tab"]').click()
      await expect(page.getByRole('tablist', { name: '多标签精读舱' })).toBeVisible({ timeout: 10000 })
      await expect(page.getByRole('tab')).toHaveCount(2)
      await expect(page.getByRole('heading', { name: 'R20 E2E 精读文章乙', exact: true, level: 1 })).toBeVisible({ timeout: 15000 })
      await page.getByRole('tab', { name: 'R20 E2E 精读文章甲', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'R20 E2E 精读文章甲', exact: true, level: 1 })).toBeVisible({ timeout: 10000 })
      await page.keyboard.press('Control+W')
      await expect(page.getByRole('tablist', { name: '多标签精读舱' })).toHaveCount(0, { timeout: 10000 })
      await expect(page.getByRole('heading', { name: 'R20 E2E 精读文章乙', exact: true, level: 1 })).toBeVisible({ timeout: 10000 })

      // 2) Split workspace: 1180x760 default rail = 336px (35%), drag widens it, double-click resets to 35%.
      await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0]
        if (win) win.setBounds({ width: 1180, height: 760 })
      })
      await page.waitForTimeout(600)
      const rail = page.locator('[data-workspace-rail]').first()
      const initialBox = await rail.boundingBox()
      expect(initialBox).toBeTruthy()
      expect(Math.abs((initialBox?.width ?? 0) - 336)).toBeLessThanOrEqual(1)
      const handle = page.locator('[data-split-handle]').first()
      const handleBox = await handle.boundingBox()
      expect(handleBox).toBeTruthy()
      const startX = (handleBox?.x ?? 0) + (handleBox?.width ?? 0) / 2
      const startY = (handleBox?.y ?? 0) + (handleBox?.height ?? 0) / 2
      await page.mouse.move(startX, startY)
      await page.mouse.down()
      await page.mouse.move(startX + 48, startY, { steps: 6 })
      await page.mouse.up()
      await page.waitForTimeout(400)
      const draggedBox = await rail.boundingBox()
      expect(Math.abs((draggedBox?.width ?? 0) - 384)).toBeLessThanOrEqual(2)
      await handle.dblclick()
      await page.waitForTimeout(400)
      const resetBox = await rail.boundingBox()
      expect(Math.abs((resetBox?.width ?? 0) - 336)).toBeLessThanOrEqual(1)

      // 3) Broadsheet audio bar: start article listening, assert bar visible, stop hides it.
      await page.getByRole('button', { name: '阅读更多' }).first().click()
      await page.getByRole('menuitem', { name: '听读正文' }).click()
      const audioBar = page.locator('[data-broadsheet-audio-bar]')
      await expect(audioBar).toBeVisible({ timeout: 10000 })
      await audioBar.getByRole('button', { name: '停止听读' }).click()
      await expect(audioBar).toHaveCount(0, { timeout: 10000 })

      // 4) Copilot drawer: zero-AI local evidence with [S1] citation from local SQLite.
      await page.getByRole('button', { name: '阅读更多' }).first().click()
      await page.getByRole('menuitem', { name: '本地情报副驾驶' }).click()
      const drawer = page.getByRole('complementary', { name: '本地情报副驾驶' })
      await expect(drawer).toBeVisible({ timeout: 10000 })
      await drawer.getByLabel('输入问题或粘贴需要查证的文本…').fill('国产GPU良率突破')
      await drawer.getByRole('button', { name: '本地证据问答' }).click()
      await expect(drawer.getByText(/本地资料库汇总到/)).toBeVisible({ timeout: 15000 })
      await expect(drawer.getByText('[S1]', { exact: false }).first()).toBeVisible()
      await expect(drawer.getByText('可回溯引用')).toBeVisible()
      await drawer.getByRole('button', { name: '关闭副驾驶' }).click()
      await expect(drawer).toHaveCount(0)

      // 5) Coverage blindspot strip on coverage topic (4 independent + 1 folded reprint, tech_dev missing).
      await page.getByRole('button', { name: /R20 E2E 覆盖盲点议题/ }).first().click()
      await page.locator('[data-coverage-blindspot-strip]').getByRole('button').click()
      await expect(page.getByRole('dialog', { name: '信源覆盖与盲点' })).toBeVisible()
      await expect(page.getByText('4 个独立来源').first()).toBeVisible({ timeout: 15000 })
      await expect(page.getByText('已折叠 1 条转载').first()).toBeVisible({ timeout: 10000 })
      await expect(page.getByText('科技 / 开发社区 · 0').first()).toBeVisible({ timeout: 10000 })
      await expect(page.getByLabel('信源覆盖与盲点').first()).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog', { name: '信源覆盖与盲点' })).toHaveCount(0)

      // 6) Settings: visual web watch wizard (SSRF guard + recipe import + save) and search watch creation persist.
      await page.keyboard.press('Control+,')
      await page.getByRole('tab', { name: '信源管理' }).click()
      await page.getByRole('button', { name: /第三方同步与监测源/ }).click()
      const webSection = page.getByRole('region', { name: '可视化网页监测（无脚本）' })
      await webSection.scrollIntoViewIfNeeded()
      await webSection.getByRole('button', { name: '新建网页监测' }).click()
      const dialog = page.getByRole('dialog', { name: '可视化网页监测向导' })
      await expect(dialog).toBeVisible({ timeout: 10000 })
      await dialog.getByLabel('公开页面地址').fill('http://127.0.0.1:9/x')
      await dialog.getByRole('button', { name: '加载安全预览' }).click()
      await expect(dialog.getByRole('alert')).toContainText('本机安全', { timeout: 10000 })

      await dialog.getByLabel('公开页面地址').fill('https://example.com/r20-list')
      await dialog.getByLabel('配方 JSON').fill(JSON.stringify({
        version: 1,
        pageUrl: 'https://example.com/r20-list',
        itemSelector: 'article.news-item',
        titleSelector: 'h2',
        linkSelector: 'a[href]',
        summarySelector: 'p',
        dateSelector: 'time',
        confidence: 0.9,
        matchedCount: 3,
        totalCandidates: 3,
      }))
      await dialog.getByRole('button', { name: '校验并导入配方' }).click()
      await dialog.getByLabel('监测名称').fill('R20 E2E 网页监测')
      const saveWatchBtn = dialog.getByRole('button', { name: '保存监测源' })
      await expect(saveWatchBtn).toBeEnabled({ timeout: 10000 })
      await saveWatchBtn.click()
      await expect(dialog.getByText('R20 E2E 网页监测').first()).toBeVisible({ timeout: 10000 })
      await dialog.getByRole('button', { name: '取消' }).first().click()
      await expect(dialog).toHaveCount(0)

      const searchPanel = page.getByRole('region', { name: '主题搜索追踪（第三数据源）' })
      await searchPanel.scrollIntoViewIfNeeded()
      await searchPanel.getByLabel('追踪名称').fill('R20 E2E 搜索追踪')
      await searchPanel.getByLabel('搜索关键词').fill('R20 国产 GPU')
      await searchPanel.getByLabel('区域').selectOption('global')
      await searchPanel.getByRole('button', { name: '添加搜索追踪' }).click()
      await expect(searchPanel.getByText('R20 E2E 搜索追踪').first()).toBeVisible({ timeout: 10000 })

      // Persistence check straight from SQLite.
      const db = new DatabaseSync(join(dir, 'glassnews.db'))
      try {
        db.exec('PRAGMA busy_timeout = 5000')
        const web = db.prepare("SELECT name, item_selector FROM web_watch_sources WHERE name = 'R20 E2E 网页监测'").get() as { name?: string; item_selector?: string } | undefined
        expect(web?.item_selector).toBe('article.news-item')
        const search = db.prepare("SELECT name, query, region FROM search_watch_feeds WHERE name = 'R20 E2E 搜索追踪'").get() as { name?: string; query?: string; region?: string } | undefined
        expect(search).toMatchObject({ query: 'R20 国产 GPU', region: 'global' })
        const version = db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value?: string }
        expect(version.value).toBe(String(DESKTOP_SCHEMA_VERSION))
      } finally {
        db.close()
      }

      const glassCount = await page.locator('[data-glass-host]').count()
      expect(glassCount).toBeLessThanOrEqual(8)
    } finally {
      await app.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
