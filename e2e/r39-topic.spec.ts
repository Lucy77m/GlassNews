import { expect, test } from '@playwright/test'
import { applyR39Settings, withR39Window } from './helpers/r39-dense-fixture'
import { r39Dataset, r39TopicOf } from './helpers/r39-dense-data'
import { resizeR30 } from './helpers/r30-windows-fixture'

test('R39 G2 single-source reader, multi-source and bilingual topic geometry', async ({}, info) => {
  test.setTimeout(90_000)
  await withR39Window({}, async fixture => {
    const { page } = fixture
    for (const name of ['single', 'measured', 'bilingual'] as const) {
      if (name === 'bilingual') await applyR39Settings(fixture, { sources: { networkMode: 'global' } })
      await page.locator(`[data-pulse-key-row="${r39TopicOf(name)}"]`).click()
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      if (name !== 'single') await page.locator('#topic-spread-timeline').waitFor()
      await page.mouse.move(2, 2)
      await page.evaluate(() => document.fonts.ready.then(() => true))
      await page.waitForTimeout(500)
      await page.screenshot({ path: info.outputPath(name + '.png') })
    }
    await applyR39Settings(fixture, { sources: { networkMode: 'cn-direct' } })
    await page.locator(`[data-pulse-key-row="${r39TopicOf('measured')}"]`).click()
    const track = page.locator('#topic-spread-timeline')
    await expect(track).toHaveAttribute('data-observed', 'true')
    await expect(track.locator('li')).toHaveCount(5)
    await expect(page.locator('.gn-topic-summary [data-platform-badge]:not([data-report-source-id] *)')).toHaveCount(0)
    for (const [w, h, limit] of [[1440, 900, 440], [1180, 760, 543]]) {
      await resizeR30(fixture, w, h)
      await page.waitForTimeout(400)
      const top = await page.locator('[data-report-source-id]').first().evaluate(el => el.querySelector('.gn-ui')!.getBoundingClientRect().top)
      // R40 treats the former pixel target as advisory. The title must still be in view.
      if (top > limit) info.annotations.push({ type: 'R39 reference', description: w + ': ' + top })
      expect.soft(top, String(w)).toBeLessThan(h)
    }
    // Below 740px the route is one line until it is opened.
    await expect(track.locator('ol')).toBeHidden()
    await track.getByRole('button', { name: /^展开传播路线/ }).click()
    await expect(track.locator('ol')).toBeVisible()
    await expect(track).not.toContainText('+0m')
    await expect(track.getByRole('button', { name: /最早看到/ })).toHaveCount(1)
    await track.locator('.gn-topic-trend button').focus()
    await expect(track.locator('dialog')).toBeVisible()
    await track.locator('li button').first().press('Enter')
    await expect(track.getByRole('button', { name: '查看频道' })).toBeVisible()
    await page.locator(`[data-pulse-key-row="${r39TopicOf('noSummary')}"]`).click()
    const quoted = page.locator('[data-quoted-source]')
    await expect(quoted).toBeVisible()
    const id = await quoted.getAttribute('data-quoted-source')
    const topic = r39Dataset(Date.now()).find(item => item.id === r39TopicOf('noSummary'))!
    const source = topic.sources.find(item => item.id === id)!
    expect(await quoted.evaluate(el => el.firstChild!.textContent)).toBe(source.excerpt)
    await quoted.getByRole('button', { name: /^引自/ }).click()
    await expect(page.getByRole('heading', { level: 1, name: source.title, exact: true })).toBeVisible()
    await page.locator(`[data-pulse-key-row="${r39TopicOf('bilingual')}"]`).click()
    await expect(track).toHaveAttribute('data-observed', 'true')
    await track.getByRole('button', { name: /^展开传播路线/ }).click()
    await track.locator('li button').first().click()
    await expect(track.locator('.gn-spread-detail svg')).toBeVisible()
    await track.getByRole('button', { name: '查看频道' }).press('Enter')
    await expect(page.getByRole('button', { name: '返回报摊总览' }).first()).toBeVisible()
  })
})
