import { expect, test, type Locator, type Page } from '@playwright/test'
import { FIXTURE_TITLES, resizeR29, withR29Window } from './helpers/r29-electron-fixture'

const BANNERS = ['[data-stability-banner]', '[data-locale-network-notice]', '[data-quick-setup-strip]']
const COVERAGE = '[data-coverage-blindspot-strip]'
const LANGUAGE = '[data-settings-anchor="appearance-language"]'
// Full localized labels, intentionally distinct from abbreviated visible copy.
const JA_NAV_TITLES = {
  ai_desk: 'AI 分析デスク', channels: 'メディアとチャンネル', github: 'GitHub オープンソース',
  realtime: 'リアルタイム速報', watchlist: 'フォローと保存',
}
const JA_CATEGORY_TITLES = {
  ai: 'AI 業界', all: 'すべて', culture: 'エンタメとコミュニティ', finance: '経済ニュース',
  hot: '総合ランキング', society: '社会とくらし', sports: 'スポーツ', tech: 'テクノロジー',
}
const JA_SETTINGS_TITLES = {
  appearance: '外観と閲覧', automation: '効率と連携', byok: 'AI とモデル', diagnostics: 'データと保守', sources: 'ソースと品質',
}

const hotspotRail = (page: Page) => page.getByRole('complementary', { name: '实时热点列表' })
const topicRow = (page: Page, title: string) => hotspotRail(page).locator('article').filter({ has: page.getByText(title, { exact: true }) })

async function onlyBanner(page: Page, pick?: string) {
  for (const selector of BANNERS) await expect(page.locator(selector)).toHaveCount(selector === pick ? 1 : 0)
  if (pick) await expect(page.locator(pick)).toBeVisible()
}

async function openArticle(page: Page, title: string) {
  const row = topicRow(page, title)
  await row.getByRole('button', { name: new RegExp('^' + title) }).click()
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(title + '。本段用于验证真实精读页面，不依赖网络。', { exact: true })).toBeVisible()
}

async function openSettings(page: Page) {
  await page.keyboard.press('Control+,')
  await expect(page.locator('[data-r29-settings-tab-label="appearance"]')).toBeVisible()
}

/** The strip does not come back once dismissed; its presets stay available in the source settings. */
async function presetsInSettings(page: Page) {
  await openSettings(page)
  await page.locator('[data-r29-settings-tab-label="sources"]').click()
  await expect(page.locator('[data-scene-presets]')).toBeVisible()
}

async function measureText(label: Locator) {
  // Exposes laid-out unellipsized text rects even if a truncating span would show only ellipsis.
  await label.scrollIntoViewIfNeeded()
  return label.evaluate((el) => {
    const text = el.textContent?.trim() ?? ''
    const range = document.createRange()
    range.selectNodeContents(el)
    const lines = [...range.getClientRects()].filter((rect) => rect.width > 0.5 && rect.height > 0.5)
    const line = range.getBoundingClientRect()
    const rowTops = new Set(lines.map((rect) => Math.round(rect.top * 2) / 2))
    const button = el.closest('button')
    const title = button?.getAttribute('title') ?? el.getAttribute('title') ?? ''
    let left = 0
    let right = document.documentElement.clientWidth
    let node: Element | null = el
    while (node && node !== document.documentElement) {
      if (node === button || (node instanceof HTMLElement && node.clientWidth > 0 && getComputedStyle(node).overflowX !== 'visible')) {
        const rect = node.getBoundingClientRect()
        left = Math.max(left, rect.left + node.clientLeft)
        right = Math.min(right, rect.left + node.clientLeft + node.clientWidth)
      }
      node = node.parentElement
    }
    return {
      text, title, lines: rowTops.size, width: line.width,
      writingMode: getComputedStyle(el).writingMode,
      clippedPx: Math.max(0, left - line.left, line.right - right),
    }
  })
}

async function assertTextGeometry(label: Locator, name: string, expectedTitle: string, allowNavigationSuffix = false) {
  await expect(label).toBeVisible()
  await expect.poll(async () => {
    const m = await measureText(label)
    // Kanji can be shorter than the equivalent kana, e.g. 全て versus すべて.
    const exactTitle = m.title === expectedTitle
    const decoratedTitle = allowNavigationSuffix &&
      (m.title.startsWith(expectedTitle + ' (') || m.title.startsWith(expectedTitle + '('))
    return m.text.length > 0 && (exactTitle || decoratedTitle) && m.width > 0 &&
      m.lines === 1 && m.writingMode === 'horizontal-tb' && m.clippedPx <= 1
      ? 'fits'
      : JSON.stringify({ ...m, expectedTitle })
  }, { message: name + ': full title and one visible, horizontal, unclipped line', timeout: 5_000 }).toBe('fits')
  return measureText(label)
}

test('R29 P16: isolated unclean → language notice → quick setup; category use collapses and settings keep the presets', async () => {
  await withR29Window({ locale: 'ja-JP', unclean: true, topics: 3 }, async (_app, page) => {
    await onlyBanner(page, BANNERS[0])
    await expect(page.locator(BANNERS[0])).toContainText('前回は異常終了しました')
    await page.locator(BANNERS[0]).getByRole('button', { name: '閉じる', exact: true }).click()
    await onlyBanner(page, BANNERS[1])
    await page.locator(BANNERS[1]).getByRole('button', { name: '通知を閉じる', exact: true }).click()
    await onlyBanner(page, BANNERS[2])
    await page.locator('button[data-category-id="tech"]').click()
    await expect(page.locator('button[data-category-id="tech"]')).toHaveAttribute('aria-pressed', 'true')
    await onlyBanner(page)
    await presetsInSettings(page)
  })
})

test('R29 P16: two distinct cached articles hide the onboarding strip without applying a preset', async () => {
  await withR29Window({ topics: 3 }, async (_app, page) => {
    await onlyBanner(page, BANNERS[2])
    await openArticle(page, FIXTURE_TITLES[0])
    // The product regards a distinct displayed article as read after 1.2 s.
    await page.waitForTimeout(1350)
    await onlyBanner(page, BANNERS[2])
    await openArticle(page, FIXTURE_TITLES[1])
    await onlyBanner(page)
    await presetsInSettings(page)
  })
})

test('R29 P22: language finds the active appearance anchor, scrolls it into view, then clears the highlight', async () => {
  await withR29Window({}, async (_app, page) => {
    await openSettings(page)
    await page.locator('[data-r29-settings-tab-label="diagnostics"]').click()
    const language = page.locator(LANGUAGE)
    const tab = page.getByRole('tab').filter({ has: page.locator('[data-r29-settings-tab-label="appearance"]') })
    const pickLanguage = async () => {
      await page.getByRole('textbox', { name: '搜索全部设置' }).fill('language')
      await page.getByRole('listbox').getByRole('option', { name: /^界面语言/ }).click()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      await expect(language).toHaveAttribute('data-settings-focus-highlight', /^(pulse|steady)$/)
      await expect(language.getByRole('combobox', { name: '界面语言' })).toBeVisible()
    }
    await expect(language).toHaveCount(0)
    await pickLanguage()
    await expect(language).not.toHaveAttribute('data-settings-focus-highlight', /./, { timeout: 5_000 })

    const scrollState = (goDown: boolean) => language.evaluate((el, down) => {
      let pane = el.parentElement
      while (pane && !/^(auto|scroll)$/.test(getComputedStyle(pane).overflowY)) pane = pane.parentElement
      if (!pane) throw new Error('Settings anchor does not have a scroll pane')
      if (down) pane.scrollTop = pane.scrollHeight
      const box = el.getBoundingClientRect()
      const viewport = pane.getBoundingClientRect()
      return { top: pane.scrollTop, shown: box.top >= viewport.top - 2 && box.bottom <= viewport.bottom + 2 }
    }, goDown)
    const initial = await scrollState(true)
    expect(initial.top).toBeGreaterThan(100)
    expect(initial.shown).toBe(false)
    await pickLanguage()
    await expect.poll(async () => (await scrollState(false)).shown).toBe(true)
    expect((await scrollState(false)).top).toBeLessThan(initial.top - 80)
    await expect(language).not.toHaveAttribute('data-settings-focus-highlight', /./, { timeout: 5_000 })
  })
})

test('R29 P24: real Japanese sidebar and settings text geometry at 1440×900 and 1180×760', async ({}, info) => {
  test.skip(process.platform !== 'win32', 'The compact Japanese desktop variant is Windows-specific')
  await withR29Window({ locale: 'ja-JP' }, async (app, page) => {
    const receipt = []
    const readGroup = async (attribute: string, titles: Record<string, string>, context: string) => {
      const ids = Object.keys(titles).sort()
      const labels = page.locator('[' + attribute + ']')
      await expect(labels).toHaveCount(ids.length)
      expect((await labels.evaluateAll((nodes, attr) => nodes.map((el) => el.getAttribute(attr)), attribute)).sort()).toEqual(ids)
      const result = []
      for (const id of ids) {
        const metrics = await assertTextGeometry(page.locator('[' + attribute + '="' + id + '"]'), context + ' ' + id,
          titles[id], attribute === 'data-r29-nav-label')
        result.push({ id, ...metrics })
      }
      return result
    }
    for (const [width, height] of [[1440, 900], [1180, 760]]) {
      await resizeR29(app, page, width, height)
      await expect(page.locator('html')).toHaveAttribute('lang', 'ja-JP')
      await page.evaluate(async () => { await document.fonts.ready })
      const size = width + 'x' + height
      const views = await readGroup('data-r29-nav-label', JA_NAV_TITLES, size + ' main nav')
      const categories = await readGroup('data-r29-category-label', JA_CATEGORY_TITLES, size + ' category nav')
      await openSettings(page)
      const tabs = await readGroup('data-r29-settings-tab-label', JA_SETTINGS_TITLES, size + ' settings tab')
      const label = page.locator(LANGUAGE + ' [data-ja-compact-setting] [data-r29-setting-label]')
      const language = await assertTextGeometry(label, size + ' language setting row', '表示言語')
      await expect.poll(() => page.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      receipt.push({ size, views, categories, tabs, language })
      await page.keyboard.press('Escape')
      await expect(page.locator('[data-r29-settings-tab-label="appearance"]')).toHaveCount(0)
    }
    await info.attach('Japanese visible label geometry', { body: JSON.stringify(receipt, null, 2), contentType: 'application/json' })
  })
})

test('R29 P18: a covered topic has a single real coverage strip while it is open, and none on the front page (R31 W3)', async () => {
  await withR29Window({ topics: 3 }, async (_app, page) => {
    const strip = page.locator(COVERAGE)
    const assertMeaningful = async () => {
      await expect(strip).toHaveCount(1)
      await expect(strip).toBeVisible()
      await strip.getByRole('button').click()
      await expect(strip.getByRole('dialog')).toBeVisible()
      await expect(strip).toContainText('1 个独立来源')
      await page.keyboard.press('Escape')
      await expect(strip.getByRole('dialog')).toHaveCount(0)
    }
    await expect(page.getByRole('heading', { name: '今天要闻', exact: true })).toBeVisible()
    await expect(topicRow(page, FIXTURE_TITLES[0])).toBeVisible()
    await expect(strip).toHaveCount(0)
    await openArticle(page, FIXTURE_TITLES[0])
    await expect(page.getByRole('button', { name: '返回头版概览', exact: true })).toBeVisible()
    await assertMeaningful()
    await page.getByRole('button', { name: '返回头版概览', exact: true }).click()
    await expect(strip).toHaveCount(0)
  })
})

test('R29 P21: mark all includes following; Undo restores only this action’s two changes', async () => {
  await withR29Window({ topics: 3 }, async (_app, page) => {
    const [old, followed, plain] = FIXTURE_TITLES.map((title) => topicRow(page, title))
    await old.hover()
    await old.getByRole('button', { name: /^标.*已读/ }).click()
    await expect(old).toHaveAttribute('data-read', 'true')
    await expect(followed).not.toContainText('已关注')
    await followed.hover()
    await followed.getByRole('button', { name: /^更多操作/ }).click()
    await page.locator('[data-editorial-action="follow"]').click()
    await expect(followed).toContainText('已关注')
    await expect(followed).not.toHaveAttribute('data-read', 'true')
    await expect(plain).not.toHaveAttribute('data-read', 'true')
    await hotspotRail(page).getByRole('button', { name: '全部标已读', exact: true }).click()
    await Promise.all([old, followed, plain].map((row) => expect(row).toHaveAttribute('data-read', 'true')))
    const undo = page.getByRole('status').filter({ hasText: '已将当前列表标为已读' }).getByRole('button', { name: '撤销', exact: true })
    await undo.click({ timeout: 4_000 })
    await expect(old).toHaveAttribute('data-read', 'true')
    await expect(followed).not.toHaveAttribute('data-read', 'true')
    await expect(plain).not.toHaveAttribute('data-read', 'true')
    await expect(followed).toContainText('已关注')
  })
})

test('R29 P14: empty voice list injected at the Web Speech boundary; honest status and clickable pagination', async ({}, info) => {
  await withR29Window({ topics: 202, frontPageDefault: 'article' }, async (app, page) => {
    await page.addInitScript(() => {
      const probe = { voiceReads: 0, speaks: 0 }
      Object.defineProperty(window, '__r29VoiceProbe', { value: probe })
      // Keep the actual API objects and replace only platform-dependent outputs.
      Object.defineProperties(window.speechSynthesis, {
        getVoices: { value: () => { probe.voiceReads += 1; return [] } },
        speak: { value: () => { probe.speaks += 1 } },
      })
    })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await resizeR29(app, page, 1180, 760)
    await openArticle(page, FIXTURE_TITLES[0])
    const rail = hotspotRail(page)
    const moreTopics = rail.getByRole('button', { name: '加载更多专题', exact: true })
    await expect(moreTopics).toBeVisible()
    await expect(rail.getByText(/^热点\s*200$/)).toBeVisible()
    await page.getByRole('button', { name: '阅读更多', exact: true }).click()
    await page.getByRole('menuitem', { name: '听读正文', exact: true }).click()
    const bar = page.locator('[data-broadsheet-audio-bar]')
    await expect(bar).toBeVisible()
    await expect(bar.getByText('无法朗读', { exact: true })).toBeVisible()
    await expect(bar.getByRole('status')).toContainText('当前系统没有可用语音声线')
    await expect(bar).not.toContainText(/正在朗读|第\s*\d+\s*[\/／]\s*\d+\s*段/)
    const probe = await page.evaluate(() => ({
      ...Reflect.get(window, '__r29VoiceProbe'),
      utteranceAvailable: typeof window.SpeechSynthesisUtterance === 'function',
    })) as { voiceReads: number; speaks: number; utteranceAvailable: boolean }
    expect(probe.utteranceAvailable).toBe(true)
    expect(probe.voiceReads).toBeGreaterThan(0)
    expect(probe.speaks).toBe(0)
    await expect(moreTopics).toBeEnabled()
    const bounds = await moreTopics.evaluate((button) => {
      const dock = document.querySelector('[data-broadsheet-audio-bar]')
      if (!dock) throw new Error('Audio dock vanished before hit test')
      const b = button.getBoundingClientRect()
      const a = dock.getBoundingClientRect()
      return {
        overlap: Math.min(b.right, a.right) > Math.max(b.left, a.left) && Math.min(b.bottom, a.bottom) > Math.max(b.top, a.top),
        reachable: button.contains(document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2)),
        button: [b.left, b.top, b.right, b.bottom], dock: [a.left, a.top, a.right, a.bottom],
        reserved: Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gn-audio-dock-offset')),
        needed: Math.ceil(document.documentElement.clientHeight - a.top),
      }
    })
    await info.attach('Injected empty Web Speech list; real Windows dock and action geometry', {
      body: JSON.stringify({ probe, bounds }), contentType: 'application/json',
    })
    expect(bounds.overlap, JSON.stringify(bounds)).toBe(false)
    expect(bounds.reachable, JSON.stringify(bounds)).toBe(true)
    expect(bounds.reserved).toBe(bounds.needed)
    await moreTopics.click()
    await expect(rail.getByText(/^热点\s*202$/)).toBeVisible()
    await bar.getByRole('button', { name: '切换听读引擎', exact: true }).click()
    await expect(page.locator('[data-r29-settings-tab-label="appearance"]').locator('..')).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('combobox', { name: '听读引擎' })).toHaveValue('system')
    await info.attach('Pagination action after injected empty Web Speech list', { body: JSON.stringify({ rows: [200, 202], switchEngine: 'appearance/system' }), contentType: 'application/json' })
  })
})
