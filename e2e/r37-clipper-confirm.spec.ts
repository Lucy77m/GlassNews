import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { resizeR29, withR29Window } from './helpers/r29-electron-fixture'
import { searchLibrary } from './helpers/r36-library'

type SavedEntry = { url: string; title: string; note?: string; offlineStatus?: string }

function readCaptureState(dbPath: string) {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    const count = (table: string) => {
      const row = db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number } | undefined
      return Number(row?.c ?? 0)
    }
    const wsRow = db.prepare('SELECT payload, updated_at FROM workspace_state WHERE id = 1').get() as
      | { payload?: string; updated_at?: string }
      | undefined
    let saved: SavedEntry[] = []
    try {
      const parsed = wsRow?.payload ? JSON.parse(wsRow.payload) as { savedArticles?: SavedEntry[] } : null
      saved = Array.isArray(parsed?.savedArticles) ? parsed!.savedArticles : []
    } catch {
      saved = []
    }
    const localDocs = (db.prepare(
      'SELECT id, doc_url, file_name, format, title, source_meta_json FROM local_imported_docs ORDER BY updated_at DESC, id DESC',
    ).all() as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      docUrl: String(row.doc_url),
      fileName: String(row.file_name),
      format: String(row.format),
      title: String(row.title),
      sourceMetaJson: String(row.source_meta_json ?? ''),
    }))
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
    return {
      counts: {
        topics: count('topics'),
        sources: count('sources'),
        localDocs: count('local_imported_docs'),
        dossierItems: count('dossier_items'),
        searchDocs: count('search_index_docs'),
      },
      workspaceUpdatedAt: String(wsRow?.updated_at ?? ''),
      saved: saved.map((item) => ({
        url: item.url,
        title: item.title,
        note: item.note ?? '',
        offlineStatus: item.offlineStatus ?? '',
      })),
      localDocs,
      dossierItems,
    }
  } finally {
    db.close()
  }
}

function readDossierItems(dbPath: string) {
  return readCaptureState(dbPath).dossierItems
}

async function installRequestMonitor(app: ElectronApplication) {
  await app.evaluate(({ session }) => {
    const g = globalThis as unknown as { __gnR37Requests?: string[]; __gnR37Monitor?: boolean }
    if (g.__gnR37Monitor) return
    g.__gnR37Requests = []
    g.__gnR37Monitor = true
    const sessions = [
      session.defaultSession,
      session.fromPartition('glassnews-net'),
      session.fromPartition('glassnews-direct'),
    ]
    for (const target of sessions) {
      target.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
        g.__gnR37Requests?.push(details.url)
        callback({})
      })
    }
  })
}

async function resetRequestMonitor(app: ElectronApplication) {
  await app.evaluate(() => {
    const g = globalThis as unknown as { __gnR37Requests?: string[] }
    g.__gnR37Requests = []
  })
}

async function readRequestMonitor(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(() => {
    const g = globalThis as unknown as { __gnR37Requests?: string[] }
    return [...(g.__gnR37Requests ?? [])]
  })
}

async function getFreeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close((error) => (error ? reject(error) : resolve(port)))
    })
  })
}

async function pingBridge(port: number, token: string): Promise<number> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/v1/ping`, {
      headers: { 'X-GlassNews-Clipper-Token': token },
    })
    return response.status
  } catch {
    return 0
  }
}

async function openDiagnosticsSettings(page: Page) {
  await page.keyboard.press('Control+,')
  const tab = page.locator('[data-r29-settings-tab-label="diagnostics"]')
  await expect(tab).toBeVisible({ timeout: 15_000 })
  await tab.click()
  await expect(page.locator('[data-settings-anchor="diagnostics-clipper-companion"]')).toBeVisible({ timeout: 15_000 })
}

async function closeSettings(page: Page) {
  await page.getByRole('button', { name: '完成 (Esc)', exact: true }).click()
  await expect(page.locator('[data-r29-settings-tab-label="diagnostics"]')).toHaveCount(0, { timeout: 15_000 })
}

test('R37 W3 clip confirmation stays zero-write before confirm and closes read-later, dossier, snapshot search and bridge token lifecycles', async ({}, info) => {
  test.setTimeout(210_000)
  await withR29Window({ topics: 3 }, async (app, page) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const pageRequests: string[] = []
    page.on('request', (request) => {
      if (/^https?:\/\//i.test(request.url())) pageRequests.push(request.url())
    })
    await resizeR29(app, page, 1440, 900)
    expect(await page.evaluate(() => devicePixelRatio)).toBe(1)
    await installRequestMonitor(app)
    const userData = await app.evaluate(({ app: runtime }) => runtime.getPath('userData'))
    const dbPath = join(userData, 'glassnews.db')
    await page.waitForTimeout(600)

    // 1) glassnews://clip 预填：确认前零 SQLite 写入、零外发，确认存入稍后读写入 note
    const deepUrl = 'https://r37-clip.invalid/deep-link'
    const deepTitle = '深度链接原始标题'
    const deepQuote = '深度链接原始摘录'
    const deepFeed = 'https://feeds.r37-clip.invalid/deep.xml'
    const deepLink = `glassnews://clip?url=${encodeURIComponent(deepUrl)}&title=${encodeURIComponent(deepTitle)}&quote=${encodeURIComponent(deepQuote)}&intent=later&feed=${encodeURIComponent(deepFeed)}`
    const beforeDeep = readCaptureState(dbPath)
    const pageMark1 = pageRequests.length
    await resetRequestMonitor(app)
    await app.evaluate(({ app: runtime }, link) => {
      runtime.emit('second-instance', {}, ['GlassNews', link], process.cwd(), {})
    }, deepLink)
    const dialog = page.locator('dialog[open]')
    const preview = dialog.locator('[data-clip-preview="deeplink"]')
    await expect(preview).toBeVisible({ timeout: 15_000 })
    await expect(preview).toContainText(deepUrl)
    await expect(dialog.locator('[data-clip-title]')).toHaveValue(deepTitle)
    await expect(dialog.locator('[data-clip-quote]')).toHaveValue(deepQuote)
    const laterIntent = dialog.locator('[data-clip-intent="later"]')
    await expect(laterIntent).toHaveAttribute('aria-pressed', 'true')
    await expect(laterIntent).toContainText('推荐')
    await expect(dialog.locator('[data-clip-feeds]')).toContainText(deepFeed)
    await page.waitForTimeout(700)
    expect(pageRequests.slice(pageMark1)).toEqual([])
    expect(await readRequestMonitor(app)).toEqual([])
    expect(readCaptureState(dbPath)).toEqual(beforeDeep)

    const subscribeButton = dialog.locator('[data-clip-subscribe-feed]')
    await expect(subscribeButton).toContainText('订阅此 RSS 源')
    await subscribeButton.click()
    await expect(subscribeButton).toBeDisabled()
    await expect(subscribeButton).toContainText('已订阅')
    await expect.poll(async () => page.evaluate(async () => {
      const api = (window as unknown as { glassNewsDesktop: { getSettings: () => Promise<{ sources: { customRssUrls: string[] } }> } }).glassNewsDesktop
      return (await api.getSettings()).sources.customRssUrls
    }), { timeout: 15_000 }).toContain(deepFeed)

    const deepEditedTitle = '编辑后的稍后读标题'
    const deepEditedQuote = '编辑后的稍后读摘录'
    await dialog.locator('[data-clip-title]').fill(deepEditedTitle)
    await dialog.locator('[data-clip-quote]').fill(deepEditedQuote)
    await dialog.locator('[data-capture-action="read-later"]').click()
    await expect(dialog).toHaveCount(0, { timeout: 15_000 })
    await expect.poll(async () => page.evaluate(async (url) => {
      const api = (window as unknown as { glassNewsDesktop: { getWorkspace: () => Promise<{ savedArticles?: SavedEntry[] }> } }).glassNewsDesktop
      const workspace = await api.getWorkspace()
      const entry = (workspace.savedArticles ?? []).find((item) => item.url === url)
      return entry ? { title: entry.title, note: entry.note ?? '', offlineStatus: entry.offlineStatus ?? '' } : null
    }, deepUrl), { timeout: 15_000 }).toEqual({
      title: deepEditedTitle,
      note: deepEditedQuote,
      offlineStatus: expect.stringMatching(/^(failed|ready|unknown|)$/),
    })
    // 等待离线缓存尝试收敛，避免后续预填零写库断言被上一轮后台状态更新干扰
    await expect.poll(async () => page.evaluate(async (url) => {
      const api = (window as unknown as { glassNewsDesktop: { getWorkspace: () => Promise<{ savedArticles?: SavedEntry[] }> } }).glassNewsDesktop
      const workspace = await api.getWorkspace()
      return (workspace.savedArticles ?? []).find((item) => item.url === url)?.offlineStatus ?? ''
    }, deepUrl), { timeout: 20_000 }).not.toBe('saving')
    await page.waitForTimeout(300)

    // 2) 设置页伴侣卡：协议/扩展说明、端口、默认关闭开关、复制/重置口令
    await openDiagnosticsSettings(page)
    const card = page.locator('[data-settings-anchor="diagnostics-clipper-companion"]')
    await expect(card).toContainText('浏览器离线扩展')
    await expect(card).toContainText('Chromium / Edge')
    await expect(card).toContainText('Firefox')
    await expect(card).toContainText('打开扩展目录')
    await expect(card).toContainText('本机回环接收端（127.0.0.1）')
    const port = await getFreeLoopbackPort()
    await card.locator('#gn-r37-bridge-port').fill(String(port))
    await card.locator('[data-clip-companion-action="apply-port"]').click()
    await expect(card.locator('[data-r37-bridge-status]')).toContainText('未启动')
    const bridgeSwitch = card.getByRole('switch', { name: '本机回环接收端（127.0.0.1）' })
    await expect(bridgeSwitch).not.toBeChecked()
    await bridgeSwitch.click()
    await expect(bridgeSwitch).toBeChecked()
    await expect(card.locator('[data-r37-bridge-status]')).toContainText(`127.0.0.1:${port}`, { timeout: 15_000 })
    await card.locator('[data-clip-companion-action="copy-token"]').click()
    await expect(card.locator('[data-r37-token-state]')).toContainText('已配置')
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText()), { timeout: 10_000 }).toMatch(/^gnc_[A-Za-z0-9_-]{20,}$/)
    const firstToken = await app.evaluate(({ clipboard }) => clipboard.readText())
    expect(await pingBridge(port, firstToken)).toBe(200)
    const settingsAfterEnable = await page.evaluate(async () => {
      const api = (window as unknown as { glassNewsDesktop: { getSettings: () => Promise<Record<string, unknown>> } }).glassNewsDesktop
      return api.getSettings()
    })
    expect(JSON.stringify(settingsAfterEnable)).not.toContain(firstToken)
    await closeSettings(page)

    // 3) 回环桥剪藏 #1：预填零写库零外发；选择仅公网链接不导入；显式导入快照直达阅读器并接入 R36 Ctrl+K 检索高亮
    const bridgeUrl = 'https://r37-clip.invalid/bridge-snapshot'
    const bridgeTitle = '桥接快照原标题'
    const bridgeQuote = '桥接快照原摘录'
    const bridgeFeed = 'https://feeds.r37-clip.invalid/bridge.xml'
    const uniqueTerm = 'QCP-9371'
    const snapshotHtml = `<article><h1>快照标题</h1><p>快照正文包含唯一检索词 ${uniqueTerm} 的证据。</p></article>`
    const beforeBridge1 = readCaptureState(dbPath)
    const pageMark2 = pageRequests.length
    await resetRequestMonitor(app)
    const clipResponse = await fetch(`http://127.0.0.1:${port}/v1/clip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-GlassNews-Clipper-Token': firstToken },
      body: JSON.stringify({
        url: bridgeUrl,
        title: bridgeTitle,
        quote: bridgeQuote,
        intent: 'dossier',
        feeds: [bridgeFeed],
        snapshotHtml,
      }),
    })
    expect(clipResponse.status).toBe(202)
    const clipAccepted = await clipResponse.json() as { ok?: boolean; id?: string }
    expect(clipAccepted.ok).toBe(true)
    expect(clipAccepted.id).toBeTruthy()

    const bridgePreview = dialog.locator('[data-clip-preview="bridge"]')
    await expect(bridgePreview).toBeVisible({ timeout: 15_000 })
    await expect(bridgePreview).toContainText(bridgeUrl)
    await expect(dialog.locator('[data-clip-title]')).toHaveValue(bridgeTitle)
    await expect(dialog.locator('[data-clip-quote]')).toHaveValue(bridgeQuote)
    const dossierIntent = dialog.locator('[data-clip-intent="dossier"]')
    await expect(dossierIntent).toHaveAttribute('aria-pressed', 'true')
    await expect(dossierIntent).toContainText('推荐')
    await expect(dialog.locator('[data-clip-feeds]')).toContainText(bridgeFeed)
    await expect(dialog.locator('[data-clip-snapshot-section]')).toBeVisible()
    await page.waitForTimeout(700)
    expect(pageRequests.slice(pageMark2)).toEqual([])
    expect(await readRequestMonitor(app)).toEqual([])
    expect(readCaptureState(dbPath)).toEqual(beforeBridge1)

    await dialog.locator('[data-clip-snapshot="link"]').click()
    await expect(dialog.getByText('已选择仅按公网链接处理，快照不会写入本地。')).toBeVisible()
    expect(readDossierItems(dbPath)).toEqual(beforeBridge1.dossierItems)
    const snapshotEditedTitle = '桥接快照编辑标题'
    await dialog.locator('[data-clip-title]').fill(snapshotEditedTitle)
    await dialog.locator('[data-clip-snapshot="import"]').click()
    const reader = page.getByRole('article', { name: '本地正文阅读器' })
    await expect(reader).toBeVisible({ timeout: 15_000 })
    await expect(reader).toContainText(uniqueTerm)
    await expect(dialog).toHaveCount(0, { timeout: 15_000 })
    await expect.poll(() => readCaptureState(dbPath).localDocs.some((doc) =>
      doc.title === snapshotEditedTitle
      && doc.docUrl.startsWith('local-doc://')
      && doc.format === 'html'
      && doc.sourceMetaJson.includes(bridgeUrl)
      && doc.sourceMetaJson.includes('clipper-bridge'),
    ), { timeout: 15_000 }).toBe(true)

    const libraryDialog = await searchLibrary(page, uniqueTerm)
    const libraryResult = libraryDialog.locator('[data-library-result="local_doc"]').filter({ hasText: snapshotEditedTitle })
    await expect(libraryResult).toHaveCount(1, { timeout: 15_000 })
    await libraryResult.click()
    const findBar = page.locator('[data-article-find-bar]')
    await expect(findBar).toBeVisible({ timeout: 10_000 })
    await expect(findBar.locator('input')).toHaveValue(uniqueTerm)
    await expect(findBar.getByRole('status')).toHaveText('1 / 1')
    await expect(page.locator('[data-find-active="true"]').first()).toContainText(uniqueTerm)
    await page.keyboard.press('Escape')
    await expect(findBar).toHaveCount(0)

    // 4) 回环桥剪藏 #2：确认加入选题单把编辑后的摘录写入 DossierItem.excerpt
    const dossierUrl = 'https://r37-clip.invalid/bridge-dossier'
    const dossierTitle = '桥接选题原标题'
    const dossierQuote = '桥接选题原摘录'
    const dossierResponse = await fetch(`http://127.0.0.1:${port}/v1/clip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-GlassNews-Clipper-Token': firstToken },
      body: JSON.stringify({
        url: dossierUrl,
        title: dossierTitle,
        quote: dossierQuote,
        intent: 'dossier',
        feeds: [bridgeFeed],
      }),
    })
    expect(dossierResponse.status).toBe(202)
    await expect(dialog.locator('[data-clip-preview="bridge"]')).toBeVisible({ timeout: 15_000 })
    await expect(dialog.locator('[data-clip-title]')).toHaveValue(dossierTitle)
    await expect(dialog.locator('[data-clip-quote]')).toHaveValue(dossierQuote)
    const dossierEditedTitle = '桥接选题编辑标题'
    const dossierEditedQuote = '写入选题单的桥接摘录'
    await dialog.locator('[data-clip-title]').fill(dossierEditedTitle)
    await dialog.locator('[data-clip-quote]').fill(dossierEditedQuote)
    await dialog.locator('input[aria-label="新建选题单"]').fill('R37 桥接选题单')
    await dialog.locator('[data-capture-action="add-dossier"]').click()
    await expect(dialog).toHaveCount(0, { timeout: 15_000 })
    await expect.poll(() => readDossierItems(dbPath).some((item) =>
      item.title === dossierEditedTitle && item.url === dossierUrl && item.excerpt === dossierEditedQuote,
    ), { timeout: 15_000 }).toBe(true)
    const afterDossier = readCaptureState(dbPath)
    expect(afterDossier.saved.some((item) => item.url === dossierUrl)).toBe(false)

    // 5) 重置口令即时吊销旧配对；复制新口令可继续访问；关闭开关后立即停止监听
    await openDiagnosticsSettings(page)
    const liveCard = page.locator('[data-settings-anchor="diagnostics-clipper-companion"]')
    await expect(liveCard.locator('[data-r37-bridge-status]')).toContainText(`127.0.0.1:${port}`)
    expect(await pingBridge(port, firstToken)).toBe(200)
    await liveCard.locator('[data-clip-companion-action="rotate-token"]').click()
    await expect.poll(() => pingBridge(port, firstToken), { timeout: 10_000 }).toBe(401)
    await liveCard.locator('[data-clip-companion-action="copy-token"]').click()
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText()), { timeout: 10_000 })
      .toMatch(/^gnc_[A-Za-z0-9_-]{20,}$/)
    const secondToken = await app.evaluate(({ clipboard }) => clipboard.readText())
    expect(secondToken).not.toBe(firstToken)
    expect(await pingBridge(port, secondToken)).toBe(200)
    expect(await pingBridge(port, firstToken)).toBe(401)
    const liveSwitch = liveCard.getByRole('switch', { name: '本机回环接收端（127.0.0.1）' })
    await liveSwitch.click()
    await expect(liveSwitch).not.toBeChecked()
    await expect(liveCard.locator('[data-r37-bridge-status]')).toContainText('未启动', { timeout: 15_000 })
    await expect.poll(() => pingBridge(port, secondToken), { timeout: 10_000 }).toBe(0)
    await expect.poll(async () => page.evaluate(async () => {
      const api = (window as unknown as { glassNewsDesktop: { getSettings: () => Promise<{ desktop?: { clipperBridge?: { enabled?: boolean; port?: number } } }> } }).glassNewsDesktop
      const settings = await api.getSettings()
      return settings.desktop?.clipperBridge ?? null
    }), { timeout: 10_000 }).toEqual({ enabled: false, port })

    const layout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      glassHosts: Array.from(document.querySelectorAll<HTMLElement>('[data-glass-host]'))
        .filter((el) => {
          const rect = el.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0
        }).length,
    }))
    expect(layout.overflow).toBe(false)
    expect(layout.glassHosts).toBeLessThanOrEqual(8)
    await page.screenshot({ path: info.outputPath('r37-clipper-confirm.png'), animations: 'disabled' })
    expect(errors).toEqual([])
  })
})
