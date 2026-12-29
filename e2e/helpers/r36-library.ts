import { expect, type Page } from '@playwright/test'
import type { R23Bridge } from '../../src/contracts/r23'

type Settings = { appearance: Record<string, unknown>; reading: Record<string, unknown> }
export type TestBridge = {
  r23: R23Bridge
  getSettings(): Promise<Settings>
  saveSettings(settings: Settings): Promise<unknown>
}

export async function setLibraryAppearance(page: Page, appearance: Record<string, unknown> = {}) {
  await page.evaluate(async (patch) => {
    const api = (window as unknown as { glassNewsDesktop: TestBridge }).glassNewsDesktop
    const current = await api.getSettings()
    await api.saveSettings({
      ...current,
      appearance: { ...current.appearance, ...patch },
      reading: { ...current.reading, onboardingDismissed: true, autoWebViewOnFallback: false },
    })
  }, appearance)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('navigation').first()).toBeVisible({ timeout: 30_000 })
}

export async function importText(page: Page, fileName: string, content: string) {
  const result = await page.evaluate(async (input) => {
    const api = (window as unknown as { glassNewsDesktop: TestBridge }).glassNewsDesktop
    const result = await api.r23.localDocs.import(input)
    return { ok: result.ok, id: result.doc?.id, title: result.doc?.title }
  }, { fileName, content })
  expect(result.ok).toBe(true)
  expect(result.id).toBeTruthy()
  return result
}

export const palette = (page: Page) => page.locator('dialog[open]').filter({ has: page.locator('#command-results') })
export const searchBox = (page: Page) => palette(page).locator('input[aria-controls="command-results"]')

export async function searchLibrary(page: Page, text: string, label = '我的知识库') {
  await page.keyboard.press('Control+k')
  await palette(page).getByRole('button', { name: label, exact: true }).click()
  await expect(searchBox(page)).toBeFocused()
  await searchBox(page).fill(text)
  return palette(page)
}

export async function askLibrary(page: Page, query: string) {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('gn:open-copilot', { detail: {} })))
  const scope = page.locator('[data-copilot-scope="library"]')
  await scope.click()
  await expect(scope).toHaveAttribute('aria-checked', 'true')
  await page.locator('textarea').last().fill(query)
  await page.locator('[data-copilot-ask-local]').click()
  return page.locator('[data-library-evidence]')
}
