import { _electron as electron, expect, test } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DESKTOP_SCHEMA_VERSION } from './helpers/schema-version'

const hashUrl = (url: string) => {
  // 与主进程 offline/read-state 使用同一稳定哈希即可，这里只需唯一键。
  return Buffer.from(url).toString('hex').slice(0, 24)
}

const ADAPTER_IDS = [
  'cls', 'thepaper', 'zhihu', 'weibo', 'baidu', 'toutiao', 'bilibili', 'douyin', 'ithome', 'sspai',
  'juejin', 'qbitai', 'aibase', 'wallstreetcn', 'qqnews', 'netease', 'kr36', 'jin10', 'gelonghui',
  'eastmoney', 'ifeng', 'chinanews', 'v2ex', 'geekpark', 'tieba', 'dongqiudi', 'hupu', 'smzdm',
  'googletrends', 'hn', 'github', 'producthunt', 'anthropic',
]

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

function seedR21Corpus(dir: string, syncDir: string): void {
  const db = new DatabaseSync(join(dir, 'glassnews.db'))
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    const now = new Date()
    const nowIso = now.toISOString()
    const oldIso = new Date(now.getTime() - 50 * 3_600_000).toISOString()
    const yesterdayIso = new Date(now.getTime() - 26 * 3_600_000).toISOString()

    db.prepare(`
      INSERT OR REPLACE INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES (?, ?, ?, '[]', 'tech', ?, 0, '', ?, ?)
    `).run('r21-e2e-topic-a', 'R21 E2E 播客精读文章', '用于验证播客播放条与断点续播的本地精读文章', 99, JSON.stringify([90, 95, 99]), nowIso)
    db.prepare(`
      INSERT OR REPLACE INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES (?, ?, ?, '[]', 'society', ?, 0, '', ?, ?)
    `).run('r21-e2e-topic-old', 'R21 E2E 批量旧闻', '用于验证批量标已读 24 小时前范围', 20, '[]', oldIso)

    const insertSource = db.prepare(`
      INSERT OR REPLACE INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label, category, article_cached, audio_url, audio_mime, audio_duration_sec)
      VALUES (?, ?, ?, 'cn', ?, ?, ?, ?, ?, '{}', 'neutral', 'source-published', ?, ?, ?, ?, ?, ?)
    `)
    insertSource.run(
      'r21-e2e-src-a', 'https://www.cls.cn/detail/r21-a', 'cls',
      'R21 E2E 播客精读文章', '本地精读文章摘要，支持收听播客附件与阅读进度断点。',
      nowIso, nowIso, 'h-r21-a', '财联社', 'tech', 1,
      'https://cdn.example.com/audio/r21-episode.mp3', 'audio/mpeg', 120,
    )
    insertSource.run(
      'r21-e2e-src-old', 'https://news.example.com/r21-old', 'rss',
      'R21 E2E 批量旧闻', '超过 24 小时的旧闻，用于批量标已读。',
      oldIso, oldIso, 'h-r21-old', '旧闻源', 'society', 0,
      null, null, 0,
    )
    db.prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('r21-e2e-topic-a', 'r21-e2e-src-a')
    db.prepare('INSERT OR IGNORE INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('r21-e2e-topic-old', 'r21-e2e-src-old')

    const blocks = [
      { type: 'heading', level: 2, text: 'R21 E2E 播客正文要点' },
      { type: 'paragraph', text: '国产 GPU 良率本周提升至 72%，多家供应链厂商确认产线稼动率同步回升。' },
      { type: 'paragraph', text: '本篇文章附带回放音频，可在底部播客播控条快进退与保存断点。' },
    ]
    db.prepare(`
      INSERT OR REPLACE INTO article_cache(url_hash, url, title, byline, site_name, published_at, blocks_json, plain_text, excerpt, status, content_source, error_message, fetched_at)
      VALUES (?, ?, ?, 'E2E 记者', '财联社', ?, ?, ?, ?, 'ok', 'readability', NULL, ?)
    `).run(
      hashUrl('https://www.cls.cn/detail/r21-a'),
      'https://www.cls.cn/detail/r21-a',
      'R21 E2E 播客精读文章',
      nowIso,
      JSON.stringify(blocks),
      blocks.map((b) => b.text).join('\n'),
      '本地精读文章摘要',
      nowIso,
    )

    db.prepare("INSERT OR REPLACE INTO read_items(item_key, kind, read_at) VALUES ('url:https://www.cls.cn/detail/r21-a', 'url', ?)").run(nowIso)
    db.prepare("INSERT OR REPLACE INTO read_items(item_key, kind, read_at) VALUES ('url:https://news.example.com/r21-read', 'url', ?)").run(yesterdayIso)

    db.prepare(`
      INSERT OR REPLACE INTO article_highlights (
        id, article_url, normalized_url, article_title, platform, source_label, block_index,
        start_offset, end_offset, quote_text, prefix_text, suffix_text, color, note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'cls', '财联社', 0, 0, 4, '国产 GPU', '', '', 'amber', 'E2E 同步高亮', ?, ?)
    `).run('r21-e2e-hl-1', 'https://www.cls.cn/detail/r21-a', 'https://www.cls.cn/detail/r21-a', 'R21 E2E 播客精读文章', nowIso, nowIso)
  } finally {
    db.close()
  }
  void syncDir
}

test('R21 ecosystem: nested OPML, podcast bar + resume, batch triage, reading stats, weekly review/broadsheet export, folder sync, DB diagnostics', async () => {
  test.setTimeout(120_000)
  const dir = mkdtempSync(join(tmpdir(), 'gn-r21-e2e-'))
  const syncDir = join(dir, 'r21-sync-folder')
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

      await page.evaluate(async () => {
        const api = (window as any).glassNewsDesktop
        await api.backendCapture({ targetMode: 'new', rawInput: 'R21 E2E 初始化占位' })
      })
      seedR21Corpus(dir, syncDir)
      await page.reload()
      await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible({ timeout: 30000 })
      await page.waitForTimeout(1800)

      // 1) Podcast audio bar: open article with enclosure audio, start listening, seek +30s, verify persisted state.
      await page.getByRole('button', { name: /R21 E2E 播客精读文章/ }).first().click()
      await expect(page.getByRole('heading', { name: 'R21 E2E 播客精读文章', exact: true, level: 1 })).toBeVisible({ timeout: 15000 })
      await page.getByRole('button', { name: '收听播客' }).first().click()
      const podcastBar = page.getByRole('region', { name: '播客听读播控条' })
      await expect(podcastBar).toBeVisible({ timeout: 10000 })
      await podcastBar.getByRole('button', { name: '前进 30 秒' }).click()
      await expect.poll(async () => {
        const saved = await page.evaluate(async () =>
          (window as any).glassNewsDesktop.r21.audio.getState('https://cdn.example.com/audio/r21-episode.mp3'),
        )
        return Number(saved?.positionSec ?? 0)
      }, { timeout: 10000 }).toBeGreaterThanOrEqual(30)
      const podcastState = await page.evaluate(async () =>
        (window as any).glassNewsDesktop.r21.audio.getState('https://cdn.example.com/audio/r21-episode.mp3'),
      )
      expect(podcastState).toMatchObject({ kind: 'podcast', audioUrl: 'https://cdn.example.com/audio/r21-episode.mp3' })
      await podcastBar.getByRole('button', { name: '停止听读' }).click()
      await expect(podcastBar).toHaveCount(0, { timeout: 10000 })

      // 2) Batch triage mark read older than 24h via bridge, verify SQLite read_items.
      const batch = await page.evaluate(async () =>
        (window as any).glassNewsDesktop.r21.stats.batchMarkRead({ scope: 'older_than_24h' }),
      )
      expect(batch.ok).toBe(true)
      expect(batch.affected).toBeGreaterThan(0)

      // 3) Reading stats card in Watchlist saved tab.
      await page.getByRole('navigation', { name: '核心视图' }).getByRole('button', { name: /关注与收藏|Watchlist/ }).click()
      await page.waitForTimeout(600)
      await page.getByRole('tab', { name: /收藏与历史|Saved/ }).click()
      const statsCard = page.getByRole('region', { name: '本地阅读统计' })
      await expect(statsCard).toBeVisible({ timeout: 15000 })
      await expect(statsCard.getByText('累计阅读')).toBeVisible({ timeout: 10000 })
      const stats = await page.evaluate(async () => (window as any).glassNewsDesktop.r21.stats.getReadingStats(7))
      expect(stats.windowDays).toBe(7)
      expect(stats.totalRead).toBeGreaterThanOrEqual(2)
      expect(stats.daily).toHaveLength(7)

      // 4) Weekly review + broadsheet HTML export from DailyBriefingModal.
      await page.getByRole('button', { name: '打开命令面板' }).click()
      const paletteDialog = page.getByRole('dialog', { name: '全站搜索与快速跳转面板' })
      await expect(paletteDialog).toBeVisible({ timeout: 10000 })
      await paletteDialog.locator('[data-autofocus]').fill('晨报')
      await expect(paletteDialog.getByText('打开今日速览').first()).toBeVisible({ timeout: 10000 })
      await paletteDialog.getByText('打开今日速览').first().click()
      const briefingDialog = page.getByRole('dialog', { name: '今日速览' })
      await expect(briefingDialog).toBeVisible({ timeout: 15000 })
      await briefingDialog.getByRole('button', { name: '本周复盘' }).click()
      const generateWeekly = briefingDialog.getByRole('button', { name: '生成本周复盘' })
      if (await generateWeekly.isVisible()) await generateWeekly.click()
      await expect(briefingDialog.getByText('本周重点议题').first()).toBeVisible({ timeout: 15000 })
      // Exercise the real export and disk write. Only replace the OS file picker.
      const htmlPath = join(dir, 'weekly.html')
      await app.evaluate(({ dialog }, filePath) => {
        const original = dialog.showSaveDialog
        dialog.showSaveDialog = async () => {
          dialog.showSaveDialog = original
          return { canceled: false, filePath }
        }
      }, htmlPath)
      const moreExports = briefingDialog.locator('summary').filter({ hasText: '更多导出' })
      await moreExports.click()
      await briefingDialog.getByRole('button', { name: '导出大报 HTML' }).click()
      await expect(page.getByText('已导出单文件大报 HTML').first()).toBeVisible({ timeout: 10000 })
      const savedHtml = readFileSync(htmlPath, 'utf8')
      expect(savedHtml).toContain('data-paper=')
      expect(savedHtml).not.toMatch(/<script/i)
      const exportedHtml = await page.evaluate(async () =>
        (window as any).glassNewsDesktop.r21.briefing.exportBroadsheetHtml({
          kind: 'weekly',
          paperTheme: 'newsprint-burgundy',
        }),
      )
      expect(exportedHtml.ok).toBe(true)
      const html = String(exportedHtml.html ?? '')
      expect(html).toContain('data-paper=')
      expect(html).toContain('@media print')
      expect(html).not.toMatch(/<script/i)
      if (await moreExports.evaluate((summary) => summary.parentElement?.hasAttribute('open'))) await moreExports.click()
      await page.keyboard.press('Escape')
      await expect(briefingDialog).toHaveCount(0, { timeout: 10000 })

      // 5) Nested OPML 2.0 folders import + export roundtrip via bridge.
      const opmlXml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0" xmlns:gn="https://glassnews.local/opml">
  <head><title>R21 E2E Nested</title></head>
  <body>
    <outline text="科技深度" title="科技深度">
      <outline text="AI 实验室" title="AI 实验室">
        <outline type="rss" text="AI Feed One" title="AI Feed One" xmlUrl="https://feeds.example.com/ai-one.xml" />
      </outline>
      <outline type="rss" text="Chip Feed" title="Chip Feed" xmlUrl="https://feeds.example.com/chip.xml" />
    </outline>
    <outline text="每日新闻" title="每日新闻">
      <outline type="rss" text="Daily Feed" title="Daily Feed" xmlUrl="https://feeds.example.com/daily.xml" />
    </outline>
  </body>
</opml>`
      const imported = await page.evaluate(async (xml) =>
        (window as any).glassNewsDesktop.r21.opml.importTree(xml), opmlXml,
      )
      expect(imported).toMatchObject({ ok: true, totalFeeds: 3, folders: 3 })
      const exported = await page.evaluate(async () => (window as any).glassNewsDesktop.r21.opml.exportTree())
      expect(exported.ok).toBe(true)
      expect(exported.xml).toContain('<outline')
      expect(exported.xml).toContain('AI')
      expect(exported.xml).toContain('feeds.example.com/ai-one.xml')

      // 6) Local-First folder sync roundtrip (highlight entity sync + second sync keeps both).
      const syncSetup = await page.evaluate(async (folderPath) =>
        (window as any).glassNewsDesktop.r21.localSync.saveSettings({
          enabled: true,
          mode: 'folder',
          folderPath,
          deviceName: 'e2e-device-a',
          passphraseProtected: false,
        }), syncDir,
      )
      expect(syncSetup.ok).toBe(true)
      const firstSync = await page.evaluate(async () => (window as any).glassNewsDesktop.r21.localSync.syncNow())
      expect(firstSync.ok).toBe(true)
      expect(firstSync.mode).toBe('folder')
      const manifestPath = join(syncDir, 'glassnews-sync', 'manifest.json')
      const devicePath = join(syncDir, 'glassnews-sync', 'devices', 'e2e-device-a.json')
      expect(existsSync(manifestPath)).toBe(true)
      expect(existsSync(devicePath)).toBe(true)
      const deviceJsonAfterFirst = JSON.parse(readFileSync(devicePath, 'utf8'))
      const entityKeyList = (payload: any) => (payload.entities ?? []).map((e: any) => `${e.kind}:${e.id}`)
      expect(entityKeyList(deviceJsonAfterFirst)).toContain('highlight:r21-e2e-hl-1')

      const db2 = new DatabaseSync(join(dir, 'glassnews.db'))
      try {
        const laterIso = new Date().toISOString()
        db2.prepare(`
          INSERT OR REPLACE INTO article_highlights (
            id, article_url, normalized_url, article_title, platform, source_label, block_index,
            start_offset, end_offset, quote_text, prefix_text, suffix_text, color, note, created_at, updated_at
          ) VALUES ('r21-e2e-hl-2', 'https://www.cls.cn/detail/r21-a', 'https://www.cls.cn/detail/r21-a', 'R21 E2E 播客精读文章', 'cls', '财联社', 1, 0, 3, '供应链', '', '', 'sage', 'E2E 第二条高亮', ?, ?)
        `).run(laterIso, laterIso)
      } finally {
        db2.close()
      }
      const secondSync = await page.evaluate(async () => (window as any).glassNewsDesktop.r21.localSync.syncNow())
      expect(secondSync.ok).toBe(true)
      const deviceJsonAfterSecond = JSON.parse(readFileSync(devicePath, 'utf8'))
      const keysAfterSecond = entityKeyList(deviceJsonAfterSecond)
      expect(keysAfterSecond).toContain('highlight:r21-e2e-hl-1')
      expect(keysAfterSecond).toContain('highlight:r21-e2e-hl-2')
      const runs = await page.evaluate(async () => (window as any).glassNewsDesktop.r21.localSync.listRuns(10))
      expect(runs.length).toBeGreaterThanOrEqual(2)
      expect(runs[0]?.status).toBe('completed')

      // 7) Settings R21 panels: feed sync/OPML, local sync, DB diagnostics.
      await page.keyboard.press('Control+,')
      await page.getByRole('tab', { name: '信源与质量' }).click()
      await page.getByRole('button', { name: /高级采集与同步/ }).click()
      await expect(page.getByRole('region', { name: '自托管阅读同步（FreshRSS / Miniflux）' })).toBeVisible({ timeout: 15000 })
      await page.getByRole('tab', { name: '数据与维护' }).click()
      await page.getByRole('button', { name: /同步与传输/ }).click()
      await page.getByRole('button', { name: /运行诊断与数据库维护/ }).click()
      await expect(page.getByRole('region', { name: 'Local-First 跨设备同步' })).toBeVisible({ timeout: 15000 })
      const dbPanel = page.getByRole('region', { name: 'SQLite 体检与维护' })
      await expect(dbPanel).toBeVisible({ timeout: 15000 })
      await dbPanel.getByRole('button', { name: '运行体检' }).click()
      await expect(dbPanel.getByText('正常').first()).toBeVisible({ timeout: 15000 })
      const diag = await page.evaluate(async () => (window as any).glassNewsDesktop.r21.diagnostics.runCheck())
      expect(diag.schemaVersion).toBe(DESKTOP_SCHEMA_VERSION)
      expect(diag.integrity).toBe('ok')
      expect(diag.syncQueue.runningRuns).toBe(0)

      // 8) Glass host budget stays within 8 across visited views.
      const glassCount = await page.locator('[data-glass-host]').count()
      expect(glassCount).toBeLessThanOrEqual(8)
    } finally {
      await app.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
