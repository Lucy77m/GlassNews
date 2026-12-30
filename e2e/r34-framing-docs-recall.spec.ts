import { _electron as electron, expect, test } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ADAPTERS = [
  'cls', 'thepaper', 'zhihu', 'weibo', 'baidu', 'toutiao', 'bilibili', 'douyin', 'ithome', 'sspai',
  'juejin', 'qbitai', 'aibase', 'wallstreetcn', 'qqnews', 'netease', 'kr36', 'jin10', 'gelonghui',
  'eastmoney', 'ifeng', 'chinanews', 'v2ex', 'geekpark', 'tieba', 'dongqiudi', 'hupu', 'smzdm',
  'googletrends', 'hn', 'github', 'producthunt', 'anthropic',
]
const PLATFORMS = ['weibo', 'zhihu', 'bilibili', 'cls', 'x', 'reddit', 'hn', 'rss']

function writeOfflineSettings(profile: string) {
  writeFileSync(join(profile, 'settings.json'), JSON.stringify({
    appearance: {
      language: 'zh-CN',
      followSystemDark: false,
      paperTheme: 'studio-white',
      motion: 'full',
      sidebarDefault: 'expanded',
      rightRailDefault: 'expanded',
      startupView: 'realtime',
      uiScale: 100,
    },
    desktop: { closeBehavior: 'quit', lowLoadMode: false },
    reading: {
      frontPageDefault: 'article',
      onboardingDismissed: true,
      autoWebViewOnFallback: false,
      calmMode: false,
      customSiteSelectors: {},
    },
    translation: {
      engineMigrationVersion: 1,
      engine: 'free-direct',
      targetLang: 'zh-CN',
      displayMode: 'original',
      style: 'editorial',
      autoTranslateOnOpen: false,
      autoTranslateListTitles: false,
    },
    sources: {
      rssCatalogVersion: 5,
      networkMode: 'cn-direct',
      enabledAdapters: Object.fromEntries(ADAPTERS.map((id) => [id, false])),
      enabledPlatforms: Object.fromEntries(PLATFORMS.map((id) => [id, false])),
      cnRssPresets: [],
      globalRssPresets: [],
      customRssUrls: [],
      enabledSourcePacks: {},
    },
    updates: { autoCheckOnStartup: false },
  }), 'utf8')
}

/** 构造最小合法 PDF 1.4 字节流（纯 ASCII 文本层，可选多页与 Info 元信息）。 */
function buildMinimalPdf(pages: string[], meta?: { title?: string; author?: string }): Buffer {
  const escapePdf = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  const objects: string[] = []
  const pageObjIds: number[] = []

  // obj 1: Catalog, obj 2: Pages, obj 3: Helvetica Font
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
  objects.push('') // placeholder for Pages
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n')

  let nextId = 4
  for (const pageText of pages) {
    const pageId = nextId++
    const contentId = nextId++
    pageObjIds.push(pageId)
    const lines = pageText.split('\n').filter(Boolean)
    const ops = lines
      .map((line, i) => `BT /F1 12 Tf 72 ${720 - i * 18} Td (${escapePdf(line)}) Tj ET`)
      .join('\n')
    const streamLen = Buffer.byteLength(ops, 'latin1')
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    )
    objects.push(
      `${contentId} 0 obj\n<< /Length ${streamLen} >>\nstream\n${ops}\nendstream\nendobj\n`,
    )
  }

  let infoId: number | null = null
  if (meta?.title || meta?.author) {
    infoId = nextId++
    const entries: string[] = []
    if (meta.title) entries.push(`/Title (${escapePdf(meta.title)})`)
    if (meta.author) entries.push(`/Author (${escapePdf(meta.author)})`)
    objects.push(`${infoId} 0 obj\n<< ${entries.join(' ')} >>\nendobj\n`)
  }

  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>\nendobj\n`

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')]
  const offsets: number[] = [0]
  let offset = chunks[0]!.length
  for (const obj of objects) {
    offsets.push(offset)
    const buf = Buffer.from(obj, 'latin1')
    chunks.push(buf)
    offset += buf.length
  }

  const xrefOffset = offset
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`]
  for (let i = 1; i <= objects.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${infoId ? ` /Info ${infoId} 0 R` : ''} >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  chunks.push(Buffer.from(xrefLines.join('') + trailer, 'latin1'))
  return Buffer.concat(chunks)
}
const urlOf = (host: string, path: string) => ['https:', '', host, path].join('/')
function seed(db: DatabaseSync) {
  db.prepare(`
    INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
    VALUES ('topic-ev', '新一代固态电池量产时间表公布', '多方围绕量产年份、成本降幅与续航指标展开讨论', '["新能源"]', 'tech', 94, 0, '', '[]', '2026-12-20T12:00:00.000Z')
  `).run()

  // primary (earliest trusted: 08:00Z)
  db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES ('src-gov', ?, 'rss', 'cn', '工信部发布 2027-06-01 固态电池行业规范', '官方明确能量密度门槛 400 Wh/kg，宁德时代参与起草', '2026-12-20T08:00:00.000Z', '2026-12-20T08:10:00.000Z', 'h-gov', '{}', 'neutral', 'source-published', '工信部公告')
  `).run(urlOf('gov.cn', 'battery-2027'))

  // cn_mainstream (+90 min: 09:30Z)
  db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES ('src-cls', ?, 'cls', 'cn', '财联社：固态电池上游设备订单暴增 35%，比亚迪扩大试产线', '宁德时代与比亚迪均加快 2027 年小批量装车，投资额达 120 亿元', '2026-12-20T09:30:00.000Z', '2026-12-20T09:35:00.000Z', 'h-cls', '{}', 'neutral', 'source-published', '财联社')
  `).run(urlOf('cls.cn', 'detail/ev-1'))
  for (const id of ['src-gov', 'src-cls']) {
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-ev', id)
  }
}

test('R34 offline framing, document recall and daily review', async () => {
  test.setTimeout(90000)
  const profile = mkdtempSync(join(tmpdir(), 'gn-r34-'))
  writeOfflineSettings(profile)
  const env = { ...process.env, PLAYWRIGHT_TEST: '1', GLASSNEWS_DISABLE_TRAY: '1',
    GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1', GLASSNEWS_DISABLE_SHELL_SHORTCUT: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  delete env.ELECTRON_USER_DATA_DIR
  const app = await electron.launch({
    env, locale: 'zh-CN', chromiumSandbox: process.platform === 'linux',
    args: ['.', `--user-data-dir=${profile}`, '--disable-background-networking',
      '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
  })
  try {
    const page = await app.firstWindow()
    await page.waitForFunction(() => !!window.glassNewsDesktop?.r34)
    await page.evaluate(() => window.glassNewsDesktop!.r23!.localDocs.list())
    const db = new DatabaseSync(join(profile, 'glassnews.db'))
    try { seed(db) } finally { db.close() }
    const lens = await page.evaluate(() => window.glassNewsDesktop!.r34!.getFramingLens({ topicId: 'topic-ev' }))
    expect(lens?.independentSourceCount).toBe(2)
    expect(lens?.earliestTrustedPublishedAt).toBe('2026-12-20T08:00:00.000Z')
    const pdf = buildMinimalPdf(['Battery research report with energy density and production details.']).toString('base64')
    const result = await page.evaluate(async content => {
      const api = window.glassNewsDesktop!
      const docs = api.r23!.localDocs
      const paper = await docs.import({ fileName: 'battery.pdf', content, encoding: 'base64' })
      const mail = await docs.import({ fileName: 'weekly.eml',
        content: 'From: editor@example.org\r\nSubject: OrbitalDigest\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nOrbitalDigest research bulletin for this week covers battery technology.' })
      const recall = await api.r34!.queryContextRecall({ keywords: ['OrbitalDigest'] })
      await api.highlightsCreate({ articleUrl: 'https://example.org/article', articleTitle: 'Review',
        platform: 'rss', blockIndex: 1, startOffset: 4, endOffset: 11, quoteText: 'battery',
        prefixText: 'the ', suffixText: ' test', color: 'amber' })
      return { paper, mail, recall, queue: await api.r34!.listHighlightReview({}) }
    }, pdf)
    expect(result.paper.ok, result.paper.error).toBe(true)
    expect(result.mail.ok, result.mail.error).toBe(true)
    expect(result.recall?.items.some(item => item.localDocId === result.mail.doc?.id)).toBe(true)
    expect(result.queue.items[0]).toMatchObject({ startOffset: 4, prefixText: 'the ' })
    await page.keyboard.press('4')
    await page.getByRole('tab', { name: /^高亮与选题单/ }).click()
    await page.getByRole('radio', { name: '高亮摘录', exact: true }).click()
    const card = page.getByTestId('daily-highlight-review-card')
    await expect(card).toContainText('battery')
    await card.locator('[data-review-action="remembered"]').click()
    await expect.poll(() => page.evaluate(async () =>
      (await window.glassNewsDesktop!.r34!.listHighlightReview({})).items.length)).toBe(0)
  } finally {
    await app.close()
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('R34 copilot scopes answer from the chosen range and citations open inside the app', async () => {
  test.setTimeout(90000)
  const profile = mkdtempSync(join(tmpdir(), 'gn-r34-'))
  writeOfflineSettings(profile)
  const env = { ...process.env, PLAYWRIGHT_TEST: '1', GLASSNEWS_DISABLE_TRAY: '1',
    GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1', GLASSNEWS_DISABLE_SHELL_SHORTCUT: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  delete env.ELECTRON_USER_DATA_DIR
  const app = await electron.launch({
    env, locale: 'zh-CN', chromiumSandbox: process.platform === 'linux',
    args: ['.', `--user-data-dir=${profile}`, '--disable-background-networking',
      '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
  })
  const errors: string[] = []
  try {
    const page = await app.firstWindow()
    page.on('pageerror', error => errors.push(String(error)))
    await page.waitForFunction(() => !!window.glassNewsDesktop?.r34)
    await page.evaluate(() => window.glassNewsDesktop!.r23!.localDocs.list())
    const db = new DatabaseSync(join(profile, 'glassnews.db'))
    try { seed(db) } finally { db.close() }
    await page.evaluate(async () => {
      const api = window.glassNewsDesktop!
      const mail = await api.r23!.localDocs.import({ fileName: 'memo.eml',
        content: 'From: editor@example.org\r\nSubject: 固态电池供应链备忘\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n固态电池上游材料的内部备忘，没有写明日期。' })
      if (!mail.ok) throw new Error(mail.error)
      await api.highlightsCreate({ articleUrl: 'https://example.org/battery', articleTitle: '固态电池访谈',
        platform: 'rss', blockIndex: 1, startOffset: 0, endOffset: 4, quoteText: '固态电池', prefixText: '', suffixText: '', color: 'amber' })
      const dossiers = (api as unknown as { dossier: { create: (input: { title: string }) => Promise<{ id: string }>
        addItem: (id: string, input: Record<string, unknown>) => Promise<unknown> } }).dossier
      const dossier = await dossiers.create({ title: '固态电池选题' })
      await dossiers.addItem(dossier.id, { itemKind: 'topic', entityId: 'topic-ev', title: '新一代固态电池量产时间表公布' })
    })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => !!window.glassNewsDesktop?.r34)
    await expect(page.getByRole('navigation', { name: '核心视图' })).toBeVisible({ timeout: 30_000 })

    const scope = (id: string) => page.locator(`[data-copilot-scope="${id}"]`)
    const cited = (kind: string) => page.locator(`[data-copilot-citation-kind="${kind}"]`)
    const ask = async (id: string) => {
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('gn:open-copilot', { detail: {} })))
      await scope(id).click()
      await expect(scope(id)).toHaveAttribute('aria-checked', 'true')
      await page.locator('textarea').last().fill('固态电池')
      await page.locator('[data-copilot-ask-local]').click()
      await expect(page.locator('[data-copilot-citation-kind]').first()).toBeVisible({ timeout: 15_000 })
    }

    // 我的知识库：只出个人资料，不混入热榜话题；本地文档引用直达精读舱，且没有日期就说未知。
    await ask('library')
    await expect(cited('local_doc')).toHaveCount(1)
    await expect(cited('highlight')).toHaveCount(1)
    await expect(cited('topic')).toHaveCount(0)
    await expect(cited('source')).toHaveCount(0)
    await cited('local_doc').click()
    const reader = page.getByRole('article', { name: '本地正文阅读器' })
    await expect(reader).toContainText('固态电池上游材料的内部备忘')
    await expect(reader.or(page.locator('main')).first()).toContainText('时间未知')

    // 高亮引用 → 高亮摘录页
    await ask('library')
    await cited('highlight').click()
    await expect(page.getByTestId('daily-highlight-review-card')).toBeVisible()

    // 指定选题单：主档与绑定话题都在，个人高亮不混入；引用直达选题单
    await ask('dossier')
    await expect(cited('dossier')).toHaveCount(1)
    await expect(cited('topic')).toHaveCount(1)
    await expect(cited('highlight')).toHaveCount(0)
    await cited('dossier').click()
    await expect(page.getByText('固态电池选题', { exact: true }).first()).toBeVisible()

    // 全库热榜：能找到话题，引用直达该话题
    await ask('all')
    await cited('topic').first().click()
    await expect(page.getByRole('heading', { name: /新一代固态电池量产时间表公布/ }).first()).toBeVisible()

    // 当前上下文仍可正常提问
    await ask('context')
    await page.keyboard.press('Escape')
    await expect(scope('context')).toHaveCount(0)

    // 拖入本地 Markdown：从热点页直接进入同一个精读舱，不再停在只读弹窗
    if (process.platform === 'win32') {
      await page.evaluate(() => {
        const dt = new DataTransfer()
        dt.items.add(new File(['# 拖放直达\n\n拖进来的本地正文。'], 'drop.md', { type: 'text/markdown' }))
        document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
      })
      await expect(reader).toContainText('拖进来的本地正文。', { timeout: 12_000 })
      await expect(page.locator('dialog[data-r30-drop-document]')).toHaveCount(0)
    }
    expect(errors).toEqual([])
  } finally {
    await app.close()
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
})
