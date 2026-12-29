import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { resizeR29, withR29Window } from './helpers/r29-electron-fixture'
import { importText, setLibraryAppearance } from './helpers/r36-library'

/** 构造最小合法 PDF 1.4（纯 ASCII 文本层；`['']` 即无文字层扫描件样本）。 */
function buildMinimalPdf(pages: string[]): Buffer {
  const escapePdf = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  const objects: string[] = []
  const pageObjIds: number[] = []
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
  objects.push('')
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n')
  let nextId = 4
  for (const pageText of pages) {
    const pageId = nextId++
    const contentId = nextId++
    pageObjIds.push(pageId)
    const lines = pageText.split('\n').filter(Boolean)
    const ops = lines.map((line, i) => `BT /F1 12 Tf 72 ${720 - i * 18} Td (${escapePdf(line)}) Tj ET`).join('\n')
    const streamLen = Buffer.byteLength(ops, 'latin1')
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    )
    objects.push(`${contentId} 0 obj\n<< /Length ${streamLen} >>\nstream\n${ops}\nendstream\nendobj\n`)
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
  for (let i = 1; i <= objects.length; i += 1) xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  chunks.push(Buffer.from(xrefLines.join('') + trailer, 'latin1'))
  return Buffer.concat(chunks)
}

function readLocalDocsState(dbPath: string) {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    const docs = (db.prepare(
      'SELECT id, doc_url, file_name, format, title, author, updated_at FROM local_imported_docs ORDER BY updated_at DESC, id DESC',
    ).all() as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      docUrl: String(row.doc_url),
      fileName: String(row.file_name),
      format: String(row.format),
      title: String(row.title),
    }))
    const formatCounts: Record<string, number> = { md: 0, html: 0, txt: 0, pdf: 0, eml: 0 }
    for (const doc of docs) formatCounts[doc.format] = (formatCounts[doc.format] ?? 0) + 1
    const dossierItems = (db.prepare(
      'SELECT id, dossier_id, item_kind, entity_id, title, url, excerpt FROM dossier_items ORDER BY added_at DESC, id DESC',
    ).all() as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      dossierId: String(row.dossier_id),
      itemKind: String(row.item_kind),
      entityId: String(row.entity_id),
      title: String(row.title),
      url: row.url == null ? null : String(row.url),
      excerpt: String(row.excerpt ?? ''),
    }))
    return { docs, formatCounts, dossierItems }
  } finally {
    db.close()
  }
}

function seedOldDocs(dbPath: string, count: number): void {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 5000; BEGIN IMMEDIATE')
    const insert = db.prepare(
      `INSERT INTO local_imported_docs
        (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, author, published_at, page_count, source_meta_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const formatFor = (i: number) => (i % 10 < 4 ? 'md' : i % 10 < 6 ? 'html' : i % 10 < 8 ? 'txt' : i % 10 === 8 ? 'pdf' : 'eml')
    const base = Date.UTC(2026, 0, 1, 0, 0, 0)
    for (let i = 1; i <= count; i += 1) {
      const pad = String(i).padStart(4, '0')
      const format = formatFor(i)
      const stamp = new Date(base + i * 1000).toISOString()
      const body = i === 1
        ? 'R37-OLDEST-0001 归档正文，位于全部文档最旧的位置。'
        : `归档正文 ${pad}：用于验证本地文档库翻页与检索。`
      insert.run(
        `seed-${pad}`,
        `local-doc://seed-${pad}`,
        `archive-${pad}.${format}`,
        format,
        `归档笔记 ${pad} ${format}`,
        JSON.stringify([{ type: 'paragraph', text: body }]),
        body,
        Buffer.byteLength(body, 'utf8'),
        i % 10 === 0 ? 'Alice Zhang' : 'Bob Li',
        null,
        null,
        '{}',
        stamp,
        stamp,
      )
    }
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

async function openLocalDocs(page: Page) {
  const nav = page.getByRole('navigation', { name: '核心视图' })
  await expect(nav).toBeVisible({ timeout: 30_000 })
  await nav.getByRole('button', { name: /关注与收藏/ }).first().click()
  const local = page.getByRole('tab', { name: /^本地文档/ })
  await expect(local).toBeVisible({ timeout: 15_000 })
  await local.click()
  const pane = page.locator('[data-r34-local-docs-pane]')
  await expect(page.locator('[data-local-docs-rail-count]')).toBeVisible({ timeout: 15_000 })
  // The first document opens by itself once the list arrives, so wait for the list before deciding.
  await expect(page.locator('[data-local-docs-rail] [data-local-doc-rail-id], [data-local-docs-rail] .gn-content-state:not([data-kind="loading"])').first()).toBeVisible({ timeout: 15_000 })
  const openImport = page.locator('[data-workspace-main] [role="toolbar"]').getByRole('button', { name: '导入本地文档', exact: true })
  if (await page.locator('[data-local-doc-rail-id]').count()) await openImport.click()
  await expect(pane).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('[data-local-docs-rail]')).toBeVisible({ timeout: 15_000 })
  return pane
}

async function batchStatuses(page: Page): Promise<Array<[string, string]>> {
  return page.locator('[data-local-doc-batch] [data-batch-entry]').evaluateAll((nodes) =>
    nodes.map((node) => [node.getAttribute('data-batch-file') ?? '', node.getAttribute('data-batch-status') ?? '']))
}

test('R37 W4 controlled batch import, local docs rail search/filter/paging and dossier handoff', async ({}, info) => {
  test.setTimeout(240_000)
  await withR29Window({ topics: 3 }, async (app: ElectronApplication, page: Page) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await resizeR29(app, page, 1440, 900)
    expect(await page.evaluate(() => devicePixelRatio)).toBe(1)
    const userData = await app.evaluate(({ app: runtime }) => runtime.getPath('userData'))
    const dbPath = join(userData, 'glassnews.db')
    await page.waitForTimeout(600)

    let pane = await openLocalDocs(page)
    const fileInput = pane.locator('[data-local-docs-file-input]')
    await expect(fileInput).toHaveAttribute('multiple', '')

    // 0) 预置一篇稍后被批量更新命中的文档。
    await importText(page, '已存在笔记.txt', 'R37-UPD-1 更新前的旧内容')
    await page.waitForTimeout(60)

    // 1) 混合批量导入：已导入 / 已更新 / 扫描件 PDF / 不支持格式 / 超限
    const scannedPdf = buildMinimalPdf([''])
    const validPdf = buildMinimalPdf([
      'R37 Batch PDF Report\nThis PDF carries enough text for extraction and local reading in the reader pane.',
    ])
    const batchOne = [
      { name: 'batch-markdown.md', mimeType: 'text/markdown', buffer: Buffer.from('# 批量导入标题\n\nR37-BATCH-MD 正文内容，用于验证受控批量队列。') },
      { name: '已存在笔记.txt', mimeType: 'text/plain', buffer: Buffer.from('R37-UPD-1 更新前的旧内容') },
      { name: 'batch-scanned.pdf', mimeType: 'application/pdf', buffer: scannedPdf },
      { name: 'batch-valid.pdf', mimeType: 'application/pdf', buffer: validPdf },
      { name: 'batch-tool.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') },
      { name: 'batch-big.txt', mimeType: 'text/plain', buffer: Buffer.alloc(5 * 1024 * 1024 + 16, 0x61) },
    ]
    const beforeBatch = readLocalDocsState(dbPath)
    await fileInput.setInputFiles(batchOne)
    const batchPanel = pane.locator('[data-local-doc-batch]')
    await expect(batchPanel).toBeVisible({ timeout: 15_000 })
    await expect(batchPanel.locator('[data-batch-entry]')).toHaveCount(6)
    await expect.poll(() => batchStatuses(page), { timeout: 45_000 }).toEqual([
      ['batch-markdown.md', 'imported'],
      ['已存在笔记.txt', 'updated'],
      ['batch-scanned.pdf', 'scanned_pdf'],
      ['batch-valid.pdf', 'imported'],
      ['batch-tool.exe', 'unsupported'],
      ['batch-big.txt', 'too_large'],
    ])
    await expect(batchPanel.locator('[data-batch-entry="batch-3"]')).toContainText('扫描件 PDF')
    await expect(batchPanel.locator('[data-batch-entry="batch-5"]')).toContainText('不支持格式')
    await expect(batchPanel.locator('[data-batch-entry="batch-6"]')).toContainText('超过大小上限')
    await expect(batchPanel.locator('[data-batch-dismiss]')).toBeVisible()
    const afterBatch = readLocalDocsState(dbPath)
    expect(afterBatch.docs.length).toBe(beforeBatch.docs.length + 2)
    expect(afterBatch.docs.some((doc) => doc.fileName === 'batch-scanned.pdf')).toBe(false)
    expect(afterBatch.docs.some((doc) => doc.fileName === 'batch-big.txt')).toBe(false)
    expect(afterBatch.docs.some((doc) => doc.fileName === 'batch-valid.pdf' && doc.format === 'pdf')).toBe(true)
    expect(afterBatch.docs.some((doc) => doc.fileName === '已存在笔记.txt')).toBe(true)

    // 2) 点击成功条目直达精读；阅读头部提供无玻璃「加入选题单」
    await batchPanel.locator('[data-batch-entry="batch-1"] [data-batch-open]').click()
    const reader = page.getByRole('article', { name: '本地正文阅读器' })
    await expect(reader).toBeVisible({ timeout: 15_000 })
    await expect(reader).toContainText('R37-BATCH-MD')
    await expect(reader.getByTestId('add-to-dossier-btn').first()).toBeVisible()
    await reader.getByRole('button', { name: '导入本地文档', exact: true }).first().click()
    await expect(pane).toBeVisible({ timeout: 15_000 })
    await expect(batchPanel).toBeVisible()

    // 3) 文档页专属批量拖放区：一次拖入 2 个文件（全窗仍保持单文件规则）
    await page.evaluate(() => {
      const zone = document.querySelector('[data-local-doc-dropzone]')
      if (!zone) throw new Error('drop zone missing')
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File(['# 拖放文档一\n\nR37-DROP-ONE 拖放正文内容'], 'drop-one.md', { type: 'text/markdown' }))
      dataTransfer.items.add(new File(['R37-DROP-TWO 拖放纯文本正文'], 'drop-two.txt', { type: 'text/plain' }))
      zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
    })
    await expect.poll(() => batchStatuses(page), { timeout: 30_000 }).toEqual([
      ['drop-one.md', 'imported'],
      ['drop-two.txt', 'imported'],
    ])
    await batchPanel.locator('[data-batch-dismiss]').click()
    await expect(pane.locator('[data-local-doc-batch]')).toHaveCount(0)

    // 4) 批量取消：大 PDF 导入期间取消，其余未开始条目如实显示已取消且不落库
    const heavyPdfPages = Array.from({ length: 70 }, (_, index) =>
      `R37 Slow PDF Page ${index + 1}\nThis page exists to keep the sequential PDF parse busy while the user cancels.\nNo background parallelism is allowed for PDF parsing.`)
    const heavyPdf = buildMinimalPdf(heavyPdfPages)
    const cancelFiles = [
      { name: 'cancel-heavy.pdf', mimeType: 'application/pdf', buffer: heavyPdf },
      ...Array.from({ length: 7 }, (_, index) => ({
        name: `cancel-tail-${index + 1}.md`,
        mimeType: 'text/markdown',
        buffer: Buffer.from(`# 取消测试 ${index + 1}\n\nR37-CANCEL 不应全部入库`),
      })),
    ]
    const beforeCancel = readLocalDocsState(dbPath)
    await fileInput.setInputFiles(cancelFiles)
    await expect(batchPanel).toBeVisible({ timeout: 15_000 })
    await expect(batchPanel.locator('[data-batch-cancel]')).toBeVisible({ timeout: 15_000 })
    await batchPanel.locator('[data-batch-cancel]').click()
    await expect(batchPanel.locator('[data-batch-cancel]')).toHaveCount(0, { timeout: 30_000 })
    const cancelStatuses = await batchStatuses(page)
    expect(cancelStatuses).toHaveLength(8)
    expect(cancelStatuses[0]?.[0]).toBe('cancel-heavy.pdf')
    const cancelledCount = cancelStatuses.filter(([, status]) => status === 'cancelled').length
    expect(cancelledCount).toBeGreaterThanOrEqual(1)
    expect(cancelStatuses.some(([, status]) => status === 'pending' || status === 'importing')).toBe(false)
    for (const [fileName, status] of cancelStatuses.slice(1)) {
      expect(status, fileName).toBe('cancelled')
    }
    const afterCancel = readLocalDocsState(dbPath)
    for (const [fileName, status] of cancelStatuses) {
      if (status === 'cancelled') {
        expect(afterCancel.docs.some((doc) => doc.fileName === fileName), fileName).toBe(false)
      }
    }
    // 正在导入的 PDF 如实记录结果（导入成功或失败均不伪造）。
    expect(['imported', 'failed']).toContain(cancelStatuses[0]?.[1])
    expect(afterCancel.docs.length - beforeCancel.docs.length).toBe(cancelStatuses[0]?.[1] === 'imported' ? 1 : 0)
    await batchPanel.locator('[data-batch-dismiss]').click()
    await expect(pane.locator('[data-local-doc-batch]')).toHaveCount(0)

    // 5) 注入 240 篇历史归档，使本地文档总数超过 200 条
    seedOldDocs(dbPath, 240)
    const seeded = readLocalDocsState(dbPath)
    const total = seeded.docs.length
    expect(total).toBeGreaterThan(230)

    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN', { timeout: 30_000 })
    pane = await openLocalDocs(page)
    await expect(page.locator('[data-local-docs-rail-count]')).toContainText(`共 ${total} 篇`)

    // 6) 左侧栏：每页 50 条
    const railItems = page.locator('[data-local-docs-rail-list] [data-local-doc-rail-id]')
    await expect(railItems).toHaveCount(50, { timeout: 15_000 })

    // 7) 文档条目「加入选题单」（实体即 local-doc:// 文档链接）
    const listRow = page.locator('[data-local-doc-list] li').filter({ hasText: '批量导入标题' }).first()
    await expect(listRow).toBeVisible({ timeout: 15_000 })
    await listRow.locator('[data-testid="add-to-dossier-btn"]').click()
    const dossierPopover = page.locator('dialog[open][aria-label="加入选题单"]')
    await expect(dossierPopover).toBeVisible({ timeout: 10_000 })
    await dossierPopover.locator('input[placeholder="输入选题单标题"]').fill('R37 本地文档选题')
    await dossierPopover.getByRole('button', { name: '新建并加入' }).click()
    await expect.poll(() => readLocalDocsState(dbPath).dossierItems.some((item) =>
      item.title === '批量导入标题'
      && item.itemKind === 'saved'
      && item.entityId.startsWith('local-doc://')
      && item.url === item.entityId,
    ), { timeout: 15_000 }).toBe(true)

    // 8) 左侧栏检索：按作者（真实计数）过滤
    const railSearch = page.locator('[data-local-docs-rail-search]')
    await railSearch.fill('alice')
    await expect(railItems).toHaveCount(24, { timeout: 15_000 })
    await expect(page.locator('[data-local-docs-rail-count]')).toContainText('共 24 篇')
    await railSearch.fill('alice zhang 归档笔记 0120')
    await expect(railItems).toHaveCount(1, { timeout: 15_000 })
    await railSearch.fill('')

    // 9) 左侧栏 5 格式筛选芯片：带全库真实计数，切换后列表同步
    const formatCounts = seeded.formatCounts
    for (const format of ['md', 'html', 'txt', 'pdf', 'eml'] as const) {
      await expect(page.locator(`[data-local-docs-count="${format}"]`)).toHaveText(String(formatCounts[format] ?? 0))
    }
    await expect(page.locator('[data-local-docs-count="all"]')).toHaveText(String(total))
    await page.locator('[data-local-docs-format="pdf"]').click()
    await expect(page.locator('[data-local-docs-format="pdf"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(railItems).toHaveCount(formatCounts.pdf ?? 0, { timeout: 15_000 })
    await expect(page.locator('[data-local-docs-rail-count]')).toContainText(`共 ${formatCounts.pdf} 篇`)
    const pdfTitles = await railItems.evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ''))
    expect(pdfTitles.every((text) => /pdf/i.test(text))).toBe(true)
    await page.locator('[data-local-docs-format="all"]').click()
    await expect(railItems).toHaveCount(50, { timeout: 15_000 })

    // 10) 加载更多突破 200 条上限：翻完整个 3,000 级以下真实库并打开最旧文档
    await expect(page.locator('[data-local-doc-rail-id="seed-0001"]')).toHaveCount(0)
    const loadMore = page.locator('[data-local-docs-load-more]')
    let guard = 0
    while (await loadMore.count() > 0 && guard < 10) {
      const before = await railItems.count()
      await loadMore.click()
      await expect.poll(() => railItems.count(), { timeout: 15_000 }).toBeGreaterThan(before)
      guard += 1
    }
    expect(guard).toBeGreaterThanOrEqual(4)
    await expect(railItems).toHaveCount(total, { timeout: 15_000 })
    await expect(loadMore).toHaveCount(0)
    const oldestRow = page.locator('[data-local-doc-rail-id="seed-0001"]')
    await expect(oldestRow).toBeVisible()
    await oldestRow.locator('.gn-local-rail-open').click()
    const readerAfterPaging = page.getByRole('article', { name: '本地正文阅读器' })
    await expect(readerAfterPaging).toBeVisible({ timeout: 15_000 })
    await expect(readerAfterPaging).toContainText('R37-OLDEST-0001')
    await readerAfterPaging.getByRole('button', { name: '导入本地文档', exact: true }).first().click()
    await expect(pane).toBeVisible({ timeout: 15_000 })

    // 11) 明暗双纸面 × 1440×900 / 1180×760：0 横向溢出、玻璃宿主 ≤ 8
    for (const theme of ['studio-white', 'charcoal-ink'] as const) {
      await setLibraryAppearance(page, { paperTheme: theme })
      await openLocalDocs(page)
      await expect(page.locator('[data-local-docs-rail-count]')).toContainText(`共 ${total} 篇`, { timeout: 15_000 })
      for (const [width, height] of [[1440, 900], [1180, 760]] as const) {
        await resizeR29(app, page, width, height)
        await expect(page.locator('html')).toHaveAttribute('data-paper', theme)
        const layout = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          glassHosts: Array.from(document.querySelectorAll<HTMLElement>('[data-glass-host]'))
            .filter((el) => {
              const rect = el.getBoundingClientRect()
              return rect.width > 0 && rect.height > 0
            }).length,
          railVisible: Boolean(document.querySelector('[data-local-docs-rail]')),
          paneVisible: Boolean(document.querySelector('[data-r34-local-docs-pane]')),
        }))
        expect(layout.overflow, `${theme}:${width}`).toBe(false)
        expect(layout.glassHosts, `${theme}:${width}`).toBeLessThanOrEqual(8)
        expect(layout.railVisible, `${theme}:${width}`).toBe(true)
        expect(layout.paneVisible, `${theme}:${width}`).toBe(true)
        await page.screenshot({ path: info.outputPath(`r37-library-${theme}-${width}.png`), animations: 'disabled' })
      }
    }
    expect(errors).toEqual([])
  })
})
