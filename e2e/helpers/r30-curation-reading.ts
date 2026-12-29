import { expect, type Locator, type Page, type TestInfo } from '@playwright/test'
import { R30_ARTICLES, R30_TRANSLATED_TITLE, r30OrbitalParagraph, type R30Fixture } from './r30-windows-fixture'

const [orbital, transit, battery] = R30_ARTICLES
type FixtureArticle = (typeof R30_ARTICLES)[number]
type Movement = { name: string; milliseconds?: number; detail?: unknown }
const fixtureTitles = new Set<string>(R30_ARTICLES.map(({ title }) => title))

const pulseRow = (page: Page, article: FixtureArticle) => page.locator(`[data-pulse-key-row="${article.topicId}"]`)
const rowActions = (page: Page, article: FixtureArticle) => pulseRow(page, article).locator('..')
const category = (page: Page, id: 'all' | 'tech') => page.locator(`[data-r29-category-label="${id}"]`).locator('..')
const menu = (page: Page) => page.locator('[data-editorial-context-menu]').filter({ visible: true })
const frontPage = (page: Page) => page.locator('[data-front-page-scroll]').filter({ visible: true })
const headline = (page: Page, article: FixtureArticle) => frontPage(page).getByRole('button', { name: article.title, exact: true })
const reader = (page: Page) => page.locator('[data-r30-reading-flow]').filter({ visible: true })

async function openCuration(page: Page, article: FixtureArticle, trigger: 'right-click' | 'row-button') {
  if (trigger === 'right-click') await pulseRow(page, article).click({ button: 'right' })
  else {
    await rowActions(page, article).hover()
    await rowActions(page, article).getByRole('button', { name: '更多操作 ' + article.title, exact: true }).click()
  }
  await expect(menu(page)).toBeVisible()
  return menu(page)
}

async function clickRule(openMenu: Locator, id: string) {
  await openMenu.locator(`[data-editorial-action="${id}"]`).click()
}

function undoControl(page: Page, message: string) {
  return page.getByRole('status').filter({ hasText: message }).getByRole('button', { name: '撤销', exact: true })
}

async function undoRule(page: Page, message: string, started: number, evidence: Movement[]) {
  const undo = undoControl(page, message)
  await expect(undo).toBeVisible()
  await expect(undo).toBeEnabled()
  await undo.click()
  await expect(page.getByRole('status').filter({ hasText: '已撤销这次操作' })).toBeVisible()
  evidence.push({ name: message + ' → 撤销', milliseconds: Date.now() - started })
}

async function expectArticle(page: Page, article: FixtureArticle, present: boolean) {
  if (present) {
    await expect(pulseRow(page, article)).toBeVisible()
    await expect(headline(page, article)).toBeVisible()
  } else {
    await expect(pulseRow(page, article)).toHaveCount(0)
    await expect(headline(page, article)).toHaveCount(0)
  }
}

async function expectOrder(page: Page, articles: FixtureArticle[]) {
  const ids = articles.map(({ topicId }) => topicId)
  const active = new Set(ids)
  await expect.poll(async () => {
    const rows = await page.locator('[data-pulse-key-rail] [data-pulse-key-row]').evaluateAll(items =>
      items.map(item => item.getAttribute('data-pulse-key-row') ?? ''))
    return rows.filter(id => active.has(id))
  }, { message: 'visible live wire order' }).toEqual(ids)
  const titles = articles.map(({ title }) => title)
  const activeTitles = new Set<string>(titles)
  await expect.poll(async () => {
    const names = await frontPage(page).getByRole('button').allTextContents()
    return names.map(name => name.trim()).filter(name => fixtureTitles.has(name) && activeTitles.has(name))
  }, { message: 'actual Today headlines order, not the renderer list' }).toEqual(titles)
}

async function restoreGroup(panel: Locator, kind: string, titleMatch: RegExp) {
  const group = panel.locator(`[data-r30-curation-kind="${kind}"]`)
  const restore = group.locator('[data-r30-curation-restore]')
  await expect(restore).toHaveCount(1)
  await expect(restore).toHaveAccessibleName(titleMatch)
  await restore.click()
  await expect(restore).toHaveCount(0)
  await expect(group.getByRole('heading', { level: 3 })).toBeFocused()
}

export async function exerciseR30Curation({ page }: R30Fixture, info: TestInfo) {
  const evidence: Movement[] = []
  await expectArticle(page, orbital, true)
  await openCuration(page, orbital, 'right-click')
  await expect(menu(page).locator('[data-editorial-action="curation-remove-category"]')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(menu(page)).toHaveCount(0)
  await category(page, 'tech').click()
  for (const article of R30_ARTICLES) await expectArticle(page, article, true)
  await expectOrder(page, [orbital, transit, battery])

  const exclude = async () => {
    const open = await openCuration(page, battery, 'right-click')
    const started = Date.now()
    await clickRule(open, 'curation-remove-category')
    await expectArticle(page, battery, false)
    return started
  }
  await undoRule(page, '已移出当前分类', await exclude(), evidence)
  await expectArticle(page, battery, true)
  const expires = await exclude()
  const expiry = undoControl(page, '已移出当前分类')
  await expect(expiry).toBeVisible()
  await category(page, 'all').click()
  await expectArticle(page, battery, true)
  await category(page, 'tech').click()
  await expectArticle(page, battery, false)
  await expect(expiry).toBeHidden({ timeout: 7_000 })
  expect(Date.now() - expires, 'native Undo remained available for approximately five seconds').toBeGreaterThanOrEqual(4_500)
  await expectArticle(page, battery, false)
  evidence.push({ name: '分类限定，撤销到期后规则仍生效', milliseconds: Date.now() - expires })

  const demote = async () => {
    const open = await openCuration(page, orbital, 'row-button')
    const started = Date.now()
    await clickRule(open, 'curation-demote')
    await expectArticle(page, orbital, true)
    await expectOrder(page, [transit, orbital])
    return started
  }
  await undoRule(page, '已降权此来源', await demote(), evidence)
  await expectOrder(page, [orbital, transit])
  await demote()

  const mute = async () => {
    const open = await openCuration(page, transit, 'right-click')
    const started = Date.now()
    await clickRule(open, 'curation-mute')
    await expectArticle(page, transit, false)
    await expectArticle(page, orbital, true)
    return started
  }
  await undoRule(page, '已静音此来源', await mute(), evidence)
  await expectArticle(page, transit, true)
  await expectOrder(page, [transit, orbital])
  evidence.push({ name: '撤销静音并未带回已移出的专题，也未撤销先前降权' })
  await mute()

  await category(page, 'all').click()
  await expectArticle(page, battery, true)
  // Anchor the current reading selection in an unaffected topic before testing a hidden keyword.
  await pulseRow(page, battery).click()
  await expect(reader(page)).toHaveAttribute('data-r30-reading-source', battery.id)
  await page.getByRole('button', { name: '返回头版概览', exact: true }).click()
  await expect(headline(page, battery)).toBeVisible()
  const keyword = async (kind: 'block' | 'boost') => {
    const open = await openCuration(page, orbital, 'row-button')
    await clickRule(open, 'curation-keywords')
    await expect(open.getByRole('group', { name: '选一个标题词，屏蔽或关心', exact: true })).toBeVisible()
    const chip = open.getByRole('menuitem', { name: new RegExp(`^${kind === 'block' ? '屏蔽' : '关心'}：OpenAI$`, 'i') })
    const started = Date.now()
    await chip.click()
    return started
  }
  const boosted = await keyword('boost')
  await expect(pulseRow(page, orbital)).toContainText('关心')
  await undoRule(page, '已加入关心词', boosted, evidence)
  await expect(pulseRow(page, orbital)).not.toContainText('关心')
  const blocked = await keyword('block')
  await expectArticle(page, orbital, false)
  await expectArticle(page, battery, true)
  await undoRule(page, '已加入屏蔽词', blocked, evidence)
  await expectArticle(page, orbital, true)
  await expectArticle(page, transit, false)

  await page.keyboard.press('Control+,')
  const search = page.getByRole('textbox', { name: '搜索全部设置', exact: true })
  await expect(search).toBeVisible()
  await search.fill('个人去噪规则')
  await page.getByRole('option', { name: /个人去噪规则/ }).click()
  const panel = page.locator('[data-settings-anchor="sources-personal-curation"]')
  await expect(panel).toBeVisible()
  await restoreGroup(panel, 'by-category', /恢复.*电池资料对比/)
  await expect(panel.locator('[data-r30-curation-kind="muted"] [data-r30-curation-restore]')).toHaveCount(1)
  await expect(panel.locator('[data-r30-curation-kind="demoted"] [data-r30-curation-restore]')).toHaveCount(1)
  await restoreGroup(panel, 'muted', /恢复.*IT之家/i)
  await restoreGroup(panel, 'demoted', /恢复.*财联社/)
  await page.keyboard.press('Escape')
  await category(page, 'tech').click()
  for (const article of R30_ARTICLES) await expectArticle(page, article, true)
  await expectOrder(page, [orbital, transit, battery])
  evidence.push({ name: '设置搜索命中后单条真实恢复三个组，各自归焦组标题，两块都回到原排序' })
  await info.attach('r30-curation-and-undo', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' })
}

type ProgressObservation = {
  articleUrl: string; scrollRatio: number; scrollTop: number; blockIndex: number; updatedAt: string
}

function progressOf(page: Page, article: FixtureArticle): Promise<ProgressObservation | null> {
  // Observe the real main-process SQLite-backed state. Interactions below are via mouse/keys only.
  return page.evaluate(async (url) => {
    const host = window as unknown as { glassNewsDesktop: {
      readingProgressGet?: (articleUrl: string) => Promise<ProgressObservation | null>
    } }
    const get = host.glassNewsDesktop.readingProgressGet
    if (!get) throw Error('Missing desktop reading progress bridge')
    return get(url)
  }, article.url)
}

async function snapshotReadKeys(page: Page) {
  return page.evaluate(async () => {
    const host = window as unknown as { glassNewsDesktop: { readStateList?: () => Promise<string[]> } }
    const list = host.glassNewsDesktop.readStateList
    if (!list) throw Error('Missing desktop read state bridge')
    return (await list()).sort()
  })
}

async function exerciseResume(page: Page, evidence: Movement[]) {
  const before = await progressOf(page, orbital)
  expect(before).toMatchObject({ articleUrl: orbital.url, scrollRatio: 0.42, blockIndex: 14, scrollTop: 444 })
  const earlier = new Date(before!.updatedAt)
  expect(earlier.toDateString()).not.toBe(new Date().toDateString())
  expect(earlier.valueOf()).toBeLessThan(Date.now())

  const catchUp = page.getByRole('menuitemradio', { name: '上次看完之后', exact: true })
  await page.locator('[data-pulse-views] [aria-haspopup="menu"]').click()
  await catchUp.click()
  const continuation = page.getByRole('region', { name: '继续上次阅读', exact: true })
  await expect(continuation).toHaveAttribute('aria-busy', 'false')
  const resume = continuation.getByRole('button', { name: orbital.title, exact: true })
  await expect(resume).toBeVisible()
  await expect(continuation.getByRole('progressbar')).toHaveAttribute('value', '42')
  await resume.click()

  const open = reader(page)
  await expect(open).toHaveAttribute('data-r30-reading-source', /^reading-progress:/)
  await expect(open).toHaveAttribute('data-content-source', 'readability')
  await expect(open).toBeFocused()
  const body = open.locator('[data-reader-body]')
  const block = body.locator('[data-block-index="14"]')
  await expect(block).toContainText(r30OrbitalParagraph(14))
  await expect(block).toBeVisible()
  const locate = () => body.evaluate((el) => {
    const anchor = el.querySelector<HTMLElement>('[data-block-index="14"]')
    return {
      blockTop: anchor ? anchor.getBoundingClientRect().top - el.getBoundingClientRect().top : Number.MAX_VALUE,
      scrollTop: el.scrollTop,
      max: el.scrollHeight - el.clientHeight,
    }
  })
  await expect.poll(async () => Math.abs((await locate()).blockTop), { message: 'real saved paragraph aligns to the top of the scroll pane' }).toBeLessThanOrEqual(3)
  const restored = await locate()
  expect(restored.scrollTop).toBeGreaterThan(444)
  expect(restored.max).toBeGreaterThan(restored.scrollTop)
  expect(await progressOf(page, orbital)).toEqual(before)

  await body.hover({ position: { x: 30, y: 50 } })
  const wheel = Math.max(120, Math.floor(Math.min(restored.max * 0.14, (restored.max - restored.scrollTop) * 0.5)))
  await page.mouse.wheel(0, wheel)
  await expect.poll(async () => (await progressOf(page, orbital))?.scrollTop ?? 0, {
    message: 'natural wheel scroll is written to SQLite, not just visually moved',
  }).toBeGreaterThan(restored.scrollTop + 40)
  const after = await progressOf(page, orbital)
  expect(after!.blockIndex).toBeGreaterThan(14)
  expect(Date.parse(after!.updatedAt)).toBeGreaterThan(earlier.valueOf())
  expect(after!.scrollRatio).toBeGreaterThanOrEqual(0.05)
  expect(after!.scrollRatio).toBeLessThanOrEqual(0.90)
  await page.keyboard.press('Escape')
  await expect(open).toHaveCount(0)
  await expect(resume).toBeFocused()
  evidence.push({ name: '跨日真实缓存续读，按段落而非旧像素恢复，实际滚轮写回 SQLite，Esc 还焦',
    detail: { before, restored, after } })
  await page.getByRole('button', { name: '返回头版', exact: true }).click()
  await expect(pulseRow(page, orbital)).toBeVisible()
}

async function moveCursor(page: Page, key: 'j' | 'k', expected: FixtureArticle, active: FixtureArticle, beforeRead: string[]) {
  await page.keyboard.press(key)
  const row = pulseRow(page, expected)
  await expect(row).toHaveAttribute('data-pulse-key-cursor', 'true')
  await expect(row).toBeFocused()
  await expect(pulseRow(page, active)).toHaveAttribute('aria-current', 'true')
  expect(await snapshotReadKeys(page)).toEqual(beforeRead)
}

async function exerciseReaderActions(page: Page, current: Locator, evidence: Movement[]) {
  const bilingual = current.locator('[data-r30-reader-bilingual]')
  await expect(bilingual).toBeVisible()
  const title = current.getByRole('heading', { level: 1 })
  await expect(bilingual).toHaveAttribute('aria-pressed', 'true')
  await expect(title).toContainText(R30_TRANSLATED_TITLE)
  await page.keyboard.press('t')
  await expect(bilingual).toHaveAttribute('aria-pressed', 'false')
  await expect(title).not.toContainText(R30_TRANSLATED_TITLE)
  await page.keyboard.press('t')
  await expect(bilingual).toHaveAttribute('aria-pressed', 'true')
  await expect(title).toContainText(R30_TRANSLATED_TITLE)
  evidence.push({ name: 't 开关真实缓存双语' })

  await expect(current.getByRole('button', { name: '收藏', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('s')
  await expect(current.getByRole('button', { name: '取消收藏', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('s')
  await expect(current.getByRole('button', { name: '收藏', exact: true })).toHaveAttribute('aria-pressed', 'false')
  evidence.push({ name: 's 收藏与反向取消' })

  // Following moved from a row button into the row menu; the row itself states the result.
  const expectFollowed = async (followed: boolean) => {
    if (followed) await expect(pulseRow(page, orbital)).toContainText('已关注')
    else await expect(pulseRow(page, orbital)).not.toContainText('已关注')
    await pulseRow(page, orbital).click({ button: 'right' })
    await expect(menu(page).locator('[data-editorial-action="follow"]')).toHaveText(followed ? '取消关注' : '关注话题')
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
    await current.focus()
  }
  await expectFollowed(false)
  await page.keyboard.press('w')
  await expectFollowed(true)
  await page.keyboard.press('w')
  await expectFollowed(false)
  evidence.push({ name: 'w 修改当前议题关注并能反向恢复' })

  const dossier = current.locator('[data-r30-reader-dossier]')
  const draft = current.getByPlaceholder('输入选题单标题', { exact: true })
  await page.keyboard.press('d')
  await expect(dossier).toHaveAttribute('aria-expanded', 'true')
  await expect(draft).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(draft).toHaveCount(0)
  await expect(dossier).toBeFocused()
  await expect(current).toBeVisible()
  await page.keyboard.press('d')
  await expect(draft).toBeFocused()
  const dossierTitle = 'R30 离线键盘验收选题单'
  await draft.fill(dossierTitle)
  await draft.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: '已加入选题单：' + dossierTitle })).toBeVisible()
  await expect(draft).toHaveCount(0)
  await current.focus()
  evidence.push({ name: 'd 实际新建选题单并加入，Esc 先关闭这层且恢复按钮焦点' })

  await expect(rowActions(page, orbital)).toHaveAttribute('data-read', 'true')
  await page.keyboard.press('m')
  await expect(rowActions(page, orbital)).not.toHaveAttribute('data-read', 'true')
  await expect.poll(async () => (await snapshotReadKeys(page)).includes('topic:' + orbital.topicId)).toBe(false)
  await page.keyboard.press('m')
  await expect(rowActions(page, orbital)).toHaveAttribute('data-read', 'true')
  await expect.poll(async () => (await snapshotReadKeys(page)).includes('topic:' + orbital.topicId)).toBe(true)
  evidence.push({ name: 'm 两次切换读状态且 SQLite 可见' })
}

export async function exerciseR30Reading({ page }: R30Fixture, info: TestInfo) {
  const evidence: Movement[] = []
  await exerciseResume(page, evidence)
  // Establish actual focus through the row after selecting a different article.
  // The following j/k keys must move focus without changing it, or changing any persisted read key.
  const start = pulseRow(page, transit)
  await start.click()
  await expect(start).toHaveAttribute('aria-current', 'true')
  await expect(reader(page)).toHaveAttribute('data-r30-reading-source', transit.id)
  await start.focus()
  await expect.poll(async () => (await snapshotReadKeys(page)).includes('topic:' + transit.topicId)).toBe(true)
  const beforeRead = await snapshotReadKeys(page)
  await moveCursor(page, 'j', battery, transit, beforeRead)
  await moveCursor(page, 'k', transit, transit, beforeRead)
  await moveCursor(page, 'k', orbital, transit, beforeRead)
  await expect(reader(page)).toHaveAttribute('data-r30-reading-source', transit.id)
  await page.keyboard.press('Enter')
  const current = reader(page)
  await expect(current).toBeFocused()
  await expect(current).toHaveAttribute('data-r30-reading-source', orbital.id)
  await expect(current).toHaveAttribute('data-content-source', 'readability')
  await expect(pulseRow(page, orbital)).toHaveAttribute('aria-current', 'true')
  await expect(rowActions(page, orbital)).toHaveAttribute('data-read', 'true')
  evidence.push({ name: 'j/k 不改已读与当前打开项；Enter 打开对应真实缓存并聚焦精读' })

  await exerciseReaderActions(page, current, evidence)
  await pulseRow(page, transit).click({ button: 'right' })
  await menu(page).locator('[data-editorial-action="open-tab"]').click()
  const tabs = page.getByRole('tablist', { name: '多标签精读舱', exact: true })
  await expect(tabs.getByRole('tab')).toHaveCount(2)
  await expect(tabs.getByRole('tab', { name: transit.title, exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(current).toHaveAttribute('data-r30-reading-source', transit.id)
  await current.focus()
  await page.keyboard.press('BracketLeft')
  await expect(tabs.getByRole('tab', { name: orbital.title, exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(current).toHaveAttribute('data-r30-reading-source', orbital.id)
  await expect(current).toBeFocused()
  await page.keyboard.press('BracketRight')
  await expect(tabs.getByRole('tab', { name: transit.title, exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(current).toHaveAttribute('data-r30-reading-source', transit.id)
  await expect(current).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(current).toHaveCount(0)
  await expect(pulseRow(page, orbital)).toBeFocused()
  evidence.push({ name: '[ ] 切换真实标签和阅读标题；Esc 回到最初 Enter 的原行' })
  await info.attach('r30-keyboard-and-yesterday-resume', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' })
}
