import { expect, test } from '@playwright/test'
import { applyR39Settings, withR39Window } from './helpers/r39-dense-fixture'

test('R39 full-width shell and readable sidebar controls across locales', async () => {
  await withR39Window({ size: { width: 1920, height: 1080 } }, async fixture => {
    const { page } = fixture
    await expect.poll(() => page.locator('.gn-desktop-shell').evaluate(el => el.clientWidth - innerWidth)).toBe(0)
    for (const language of ['zh-CN', 'ja-JP', 'ko-KR', 'en-US']) {
      for (const uiScale of [100, 130]) {
        await applyR39Settings(fixture, { appearance: { language, uiScale } })
        await expect(page.locator('html')).toHaveAttribute('lang', language)
        await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBeCloseTo(uiScale / 100, 2)
        const footer = page.locator('[data-sidebar-footer]')
        await expect(footer.getByRole('button')).toHaveCount(4)
        const layout = await footer.evaluate(el => {
          const box = el.getBoundingClientRect()
          const buttons = [...el.querySelectorAll('button')]
          return buttons.map(button => {
            const rect = button.getBoundingClientRect()
            return {
              center: Math.round(rect.top + rect.height / 2),
              fits: rect.left >= box.left && rect.right <= box.right &&
                button.scrollWidth <= button.clientWidth + 1 && rect.bottom <= innerHeight,
            }
          })
        })
        expect(layout.every(item => item.fits), JSON.stringify(layout)).toBe(true)
        if (language === 'zh-CN' && uiScale === 100) expect(new Set(layout.map(item => item.center)).size).toBe(1)
      }
    }
  })
})
