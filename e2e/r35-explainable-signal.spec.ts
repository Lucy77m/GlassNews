import { expect, test, type Page } from '@playwright/test'
import { buildCidPdf, ucs2Hex } from '../tests/r35/support-pdf'
import { FIXTURE_TITLES, resizeR29, withR29Window } from './helpers/r29-electron-fixture'

type Settings = { sources: Record<string, unknown>; reading: Record<string, unknown>; [key: string]: unknown }
type Bridge = {
  getSettings: () => Promise<Settings>
  saveSettings: (settings: Settings) => Promise<unknown>
  r23: { localDocs: {
    import: (input: { fileName: string; content: string; encoding: 'base64' }) => Promise<{ ok: boolean; doc?: { id: string; sourceMeta?: { fileDate?: string }; publishedAt?: string } }>
    get: (id: string) => Promise<unknown>
  } }
}

const rail = (page: Page) => page.locator('aside[aria-label="实时热点列表"]')
const railBody = (page: Page) => rail(page).locator('div.overflow-y-auto').first()
const row = (page: Page, title: string) => rail(page).locator('[data-virtual-row]').filter({ hasText: title })

async function patchSettings(page: Page, patch: { sources?: object; reading?: object }) {
  await page.evaluate(async (next) => {
    const bridge = (window as unknown as { glassNewsDesktop: Bridge }).glassNewsDesktop
    const now = await bridge.getSettings()
    await bridge.saveSettings({ ...now, sources: { ...now.sources, ...next.sources }, reading: { ...now.reading, onboardingDismissed: true, ...next.reading } })
  }, patch)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(rail(page).locator('[data-virtual-list]')).toBeVisible({ timeout: 30_000 })
}

test('R35 W1 back to top always lands on 0, also when the list is reset during the return animation', async () => {
  await withR29Window({ topics: 60 }, async (_app, page) => {
    const body = railBody(page)
    const top = () => body.evaluate((el) => el.scrollTop)
    for (let round = 0; round < 20; round += 1) {
      await body.evaluate((el) => { el.scrollTop = 720 })
      await rail(page).locator('[data-gn-scroll-top]').click()
      await expect.poll(top, { intervals: [50] }).toBe(0)
      await rail(page).locator('[data-gn-scroll-undo]').click()
      if (round % 2) await expect.poll(top, { intervals: [50] }).toBe(720)
      else {
        // 帧外的任意时刻置顶，浏览器会把动画最后一帧的位移加回来。
        await body.evaluate(async (el) => {
          while (el.scrollTop < 400) await new Promise((resolve) => setTimeout(resolve, 1 + Math.random() * 9))
          el.scrollTop = 0
        })
        await page.waitForTimeout(120)
        expect(await top()).toBe(0)
      }
    }
  })
})

test('R35 W1 PDF parsing leaves the main process free and reads Chinese text', async ({}, info) => {
  await withR29Window({ topics: 3 }, async (app, page) => {
    const importPdf = (fileName: string, pdf: Buffer) => page.evaluate(([name, content]) =>
      (window as unknown as { glassNewsDesktop: Bridge }).glassNewsDesktop.r23.localDocs.import({ fileName: name!, content: content!, encoding: 'base64' }),
    [fileName, pdf.toString('base64')] as const)
    const pages = Array.from({ length: 1000 }, (_, index) => Array.from({ length: 12 }, (_line, line) => ucs2Hex(`第${index + 1}页第${line + 1}行 新能源产业观察`)))
    const pdf = buildCidPdf(pages, 'UniGB-UCS2-H', "/CreationDate (D:20010203040506Z)")
    await app.evaluate(() => {
      const probe = globalThis as unknown as { gnGap: number; gnTimer: ReturnType<typeof setInterval> }
      let last = performance.now()
      probe.gnGap = 0
      probe.gnTimer = setInterval(() => { const now = performance.now(); probe.gnGap = Math.max(probe.gnGap, now - last); last = now }, 5)
    })
    const started = Date.now()
    const big = await importPdf('千页.pdf', pdf)
    const elapsed = Date.now() - started
    const gap = await app.evaluate(() => {
      const probe = globalThis as unknown as { gnGap: number; gnTimer: ReturnType<typeof setInterval> }
      clearInterval(probe.gnTimer)
      return probe.gnGap
    })
    await info.attach('pdf-1000', { body: JSON.stringify({ gap, elapsed, bytes: pdf.length }), contentType: 'application/json' })
    console.log('R35 pdf', JSON.stringify({ gap: Math.round(gap), elapsed, bytes: pdf.length }))
    expect(big).toMatchObject({ ok: true, doc: { sourceMeta: { fileDate: '2001-02-03T04:05:06.000Z' } } })
    expect(big.doc?.publishedAt).toBeUndefined()
    const saved = await page.evaluate((id) => (window as unknown as { glassNewsDesktop: Bridge }).glassNewsDesktop.r23.localDocs.get(id), big.doc!.id)
    const text = JSON.stringify(saved).replace(/\s+/g, '')
    await info.attach('pdf-text', { body: text.slice(0, 600), contentType: 'text/plain' })
    expect(text).toContain('新能源产业观察')
    expect(gap).toBeLessThanOrEqual(100)
    const scanned = await importPdf('扫描件.pdf', buildCidPdf([[]], 'UniGB-UCS2-H'))
    expect(scanned.ok).toBe(false)
  })
})

test('R35 W1 old downweight labels only take effect after the reader confirms each one', async () => {
  await withR29Window({ topics: 6 }, async (_app, page) => {
    await patchSettings(page, { sources: { downweightedSources: ['验收夹具', '已经消失的来源'] } })
    await page.keyboard.press('Control+,')
    await page.locator('[data-r29-settings-tab-label="sources"]').click()
    const notice = page.locator('[data-r35-legacy-downweight]')
    await expect(notice).toBeAttached({ timeout: 15_000 })
    if (await notice.isHidden()) await page.locator('button[aria-expanded="false"]').filter({ hasText: '信源体检与排障' }).first().click()
    await expect(notice).toBeVisible({ timeout: 15_000 })
    await expect(notice.getByRole('listitem')).toHaveCount(2)
    await expect(notice.getByRole('listitem').filter({ hasText: '已经消失的来源' }).getByRole('button')).toHaveCount(1)
    const stored = () => page.evaluate(async () => {
      const { sources } = await (window as unknown as { glassNewsDesktop: Bridge }).glassNewsDesktop.getSettings()
      return [sources.demotedSources ?? [], sources.downweightedSources]
    })
    expect(await stored()).toEqual([[], ['验收夹具', '已经消失的来源']])
    await notice.getByRole('listitem').filter({ hasText: '验收夹具' }).getByRole('button').first().click()
    await expect.poll(stored).toEqual([['adapter:cls'], ['已经消失的来源']])
  })
})

test('R35 W2 lists what was blocked and why, restores one topic and explains a visible one', async ({}, info) => {
  await withR29Window({ topics: 12 }, async (app, page) => {
    const [first, second, third] = FIXTURE_TITLES
    await patchSettings(page, { sources: { mutedKeywords: ['章节乙', '章节丙'], boostKeywords: ['分页样本 9'] }, reading: { hiddenTopicIds: ['r29-qa-topic-0'] } })
    await expect(row(page, second)).toHaveCount(0)
    const filter = page.getByRole('button', { name: /^筛选/ })
    await filter.click()
    await page.locator('[data-pulse-filter-panel]').getByRole('button', { name: /已屏蔽 3/ }).click()
    const dialog = page.getByTestId('blocked-topics-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('[data-blocked-topic]')).toHaveCount(3)
    await expect(dialog.locator('[data-blocked-kind="hidden"]')).toContainText(first)
    await expect(dialog.locator('[data-blocked-kind="keywords"]')).toContainText('命中屏蔽词「章节乙」')
    for (const [width, height] of [[1180, 760], [1440, 900]] as const) {
      await resizeR29(app, page, width, height)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
      expect(await page.locator('[data-glass-host]').count()).toBeLessThanOrEqual(8)
      await info.attach(`blocked-${width}`, { body: await page.screenshot({ path: `artifacts/r35/w2/blocked-${width}.png` }), contentType: 'image/png' })
    }
    await dialog.getByRole('button', { name: `恢复：${second}` }).click()
    await expect(dialog.locator('[data-blocked-topic]')).toHaveCount(2)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(filter).toBeFocused()
    await expect(row(page, second)).toHaveCount(1)
    await expect(row(page, third)).toHaveCount(0)

    await row(page, second).locator('[data-pulse-key-row]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: '为什么在这里' }).click()
    const why = page.getByTestId('topic-why-dialog')
    await expect(why.locator('[data-why-kind="restored"]')).toBeVisible()
    await page.screenshot({ path: 'artifacts/r35/w2/why.png' })
    await why.getByRole('button', { name: '取消恢复' }).click()
    await expect(why).toHaveCount(0)
    await expect(row(page, second)).toHaveCount(0)

    await filter.click()
    await page.locator('[data-pulse-filter-panel]').getByRole('button', { name: /已屏蔽 3/ }).click()
    await dialog.locator('[data-blocked-kind="keywords"]').getByRole('button', { name: '去修改规则' }).click()
    await expect(page.locator('[data-settings-anchor="sources-keywords"]')).toBeVisible()
  })
})

test('R35 W3 tries a rule on local records without triggering anything', async ({}, info) => {
  await withR29Window({ topics: 12 }, async (app, page) => {
    await patchSettings(page, {})
    await resizeR29(app, page, 1180, 760)
    const matches = () => page.evaluate(async () => {
      const bridge = (window as unknown as { glassNewsDesktop: { automationListRuleMatches?: () => Promise<unknown[]> } }).glassNewsDesktop
      return (await bridge.automationListRuleMatches?.())?.length ?? 0
    })
    const before = await matches()
    await page.keyboard.press('Control+,')
    await page.locator('[data-r29-settings-tab-label="automation"]').click()
    await page.getByRole('button', { name: '新建规则' }).first().click()
    const panel = page.getByTestId('rule-backtest')
    await panel.getByRole('button', { name: '试跑' }).click()
    await expect(panel).toContainText('先填写至少一个条件')
    const editor = page.getByRole('dialog', { name: '规则编辑器' })
    await editor.getByLabel(/^包含关键词/).fill('章节乙，章节丙')
    await editor.getByRole('checkbox', { name: '静默屏蔽' }).check()
    await panel.getByRole('button', { name: '试跑' }).click()
    await expect(panel).toContainText('命中 2 条，共 12 条（17%）')
    await expect(panel).toContainText('会少看 2 条')
    await expect(panel).toContainText('关键词「章节乙」')
    await panel.scrollIntoViewIfNeeded()
    await info.attach('backtest', { body: await page.screenshot({ path: 'artifacts/r35/w3/backtest.png' }), contentType: 'image/png' })
    await editor.getByLabel(/^包含关键词/).fill('验收')
    await expect(panel).toContainText('条件已修改')
    await panel.getByRole('button', { name: '试跑' }).click()
    await expect(panel).toContainText('可能太宽')
    expect(await matches()).toBe(before)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  })
})

test('R35 W4 see more and see less only reorder the list, and can be explained, paused, removed and cleared', async ({}, info) => {
  await withR29Window({ topics: 12 }, async (app, page) => {
    await patchSettings(page, {})
    await resizeR29(app, page, 1180, 760)
    const second = 'R29 验收分页样本 8'
    const order = () => rail(page).locator('[data-pulse-key-row]').evaluateAll((rows) => rows.map((el) => el.getAttribute('data-pulse-key-row')))
    const original = await order()
    const interests = () => page.evaluate(async () => (await (window as unknown as { glassNewsDesktop: Bridge }).glassNewsDesktop.getSettings()).reading.interests as { stance: string; origin: string }[])
    await row(page, second).locator('[data-pulse-key-row]').click({ button: 'right' })
    await page.locator('[data-editorial-action="curation-interests"]').click()
    await info.attach('interest-menu', { body: await page.screenshot({ path: 'artifacts/r35/w4/menu.png' }), contentType: 'image/png' })
    await page.locator('[data-editorial-action="interest-more:keyword:样本"]').click()
    await expect.poll(async () => (await interests())?.length).toBe(1)
    expect((await interests())[0]).toMatchObject({ stance: 'more', origin: second })
    // 「样本」只出现在第 4–12 条：它们整体前移，档内顺序不变，前三条仍在。
    await expect.poll(order).toEqual([...original.slice(3), ...original.slice(0, 3)])

    await row(page, second).locator('[data-pulse-key-row]').click({ button: 'right' })
    await page.getByRole('menuitem', { name: '为什么在这里' }).click()
    const why = page.getByTestId('topic-why-dialog')
    await expect(why.locator('[data-why-kind="interest"]')).toContainText('你想多看')
    await why.getByRole('button', { name: '管理偏好' }).click()

    const panel = page.getByTestId('interest-rules')
    await expect(panel.locator('[data-interest]')).toHaveCount(1)
    await expect(panel.locator('[data-interest]')).toContainText(/最近 7 天命中 [1-9]\d* 条/)
    await expect(panel.locator('[data-interest]')).toContainText(second)
    await panel.scrollIntoViewIfNeeded()
    await info.attach('interest-panel', { body: await page.screenshot({ path: 'artifacts/r35/w4/panel.png' }), contentType: 'image/png' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    await panel.getByRole('switch', { name: '暂停全部' }).click()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(rail(page).locator('[data-virtual-list]')).toBeVisible({ timeout: 30_000 })
    await expect.poll(order).toEqual(original)
    expect(await interests()).toHaveLength(1)

    await page.keyboard.press('Control+,')
    await page.locator('[data-r29-settings-tab-label="sources"]').click()
    if (!await panel.isVisible()) await page.locator('button[aria-expanded="false"]').filter({ hasText: '平台' }).first().click()
    await panel.getByRole('button', { name: /^偏好管理/ }).click()
    await panel.getByRole('button', { name: '全部清空' }).click()
    const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog', { name: '清空 1 条偏好？' }))
    await confirm.getByRole('button', { name: '取消' }).click()
    expect(await interests()).toHaveLength(1)
    await panel.getByRole('button', { name: '全部清空' }).click()
    await confirm.getByRole('button', { name: '全部清空' }).click()
    await expect.poll(interests).toEqual([])
    await expect(panel).toContainText('还没有偏好')
  })
})
