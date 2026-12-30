import { _electron as electron, expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { auditPage, mergeA11yResults, type A11yResult } from './helpers/a11y-checker'

const PAPER_THEMES = ['studio-white', 'ivory-carbon', 'newsprint-burgundy', 'stone-pine', 'charcoal-ink'] as const
const SIZES = [
  { width: 1440, height: 900 },
  { width: 1180, height: 760 },
] as const

const ADAPTER_IDS = ['cls', 'weibo', 'baidu', 'toutiao', 'ithome', 'v2ex', 'hn', 'github']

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

type ComboRecord = {
  paper: string
  size: string
  view: string
  nodeCount: number
  gate: A11yResult['gate']
  byRule: A11yResult['byRule']
  indeterminateContrast: number
  sampleViolations: A11yResult['violations']
}

test('R24 accessibility audit across 5 papers × 2 sizes and key overlays', async () => {
  test.setTimeout(300_000)
  const dir = mkdtempSync(join(tmpdir(), 'gn-r24-a11y-'))
  writeOfflineSettings(dir)
  const executablePath = process.env.GLASSNEWS_TEST_EXE
  const combos: ComboRecord[] = []
  const allResults: A11yResult[] = []

  const app = await electron.launch({
    locale: 'zh-CN',
    executablePath,
    chromiumSandbox: process.platform === 'linux',
    args: ['--force-device-scale-factor=1', ...(executablePath ? [] : ['.']), '--user-data-dir=' + dir],
    env: { ...process.env, GLASSNEWS_DISABLE_TRAY: '1' },
  })
  try {
    const page = await app.firstWindow()
    const nav = page.getByRole('navigation', { name: '核心视图' })
    await expect(nav).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(1200)

    async function record(paper: string, size: string, view: string): Promise<void> {
      const result = await auditPage(page)
      allResults.push(result)
      combos.push({
        paper,
        size,
        view,
        nodeCount: result.nodeCount,
        gate: result.gate,
        byRule: result.byRule,
        indeterminateContrast: result.indeterminateContrast.length,
        sampleViolations: result.violations.filter((v) => v.severity === 'critical' || v.severity === 'serious').slice(0, 8),
      })
    }

    async function setPaper(paper: typeof PAPER_THEMES[number]): Promise<void> {
      // Exercise the same palette, dark class and category colors as a real settings change.
      await page.evaluate(async (paperTheme) => {
        const bridge = window.glassNewsDesktop!
        const current = await bridge.getSettings()
        await bridge.saveSettings({
          ...current,
          appearance: { ...current.appearance, paperTheme, followSystemDark: false },
        })
      }, paper)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(nav).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('data-paper', paper)
      await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
        .toBe(paper === 'charcoal-ink')
      await page.waitForTimeout(400)
    }

    async function setSize(width: number, height: number): Promise<void> {
      const win = await app.browserWindow(page)
      try {
        await win.evaluate((window, dims) => window.setContentSize(dims.width, dims.height), { width, height })
      } finally {
        await win.dispose()
      }
      await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height])
    }
    // 主矩阵：5 纸面 × 2 尺寸，审计实时热点主界面。
    for (const size of SIZES) {
      await setSize(size.width, size.height)
      for (const paper of PAPER_THEMES) {
        await setPaper(paper)
        await record(paper, `${size.width}x${size.height}`, 'realtime')
      }
    }

    // 关键浮层抽检（studio-white @1440）：设置、Ctrl+K 命令面板、? 帮助。
    await setSize(1440, 900)
    await setPaper('studio-white')

    await page.keyboard.press('Control+,')
    await page.waitForTimeout(500)
    await record('studio-white', '1440x900', 'settings')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)

    await page.keyboard.press('Control+k')
    await page.waitForTimeout(500)
    await record('studio-white', '1440x900', 'command-palette')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)

    await page.keyboard.press('?')
    await page.waitForTimeout(500)
    await record('studio-white', '1440x900', 'help')
    await page.keyboard.press('Escape')

    const merged = mergeA11yResults(allResults)
    const report = {
      generatedAt: new Date().toISOString(),
      engine: 'r24-self-a11y',
      matrix: { papers: [...PAPER_THEMES], sizes: SIZES.map((s) => `${s.width}x${s.height}`), combos: combos.length },
      gate: merged.gate,
      indeterminateContrastCount: merged.indeterminateContrast.length,
      byRule: merged.byRule,
      combos,
    }
    const outDir = join(process.cwd(), 'artifacts', 'r24')
    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(outDir, 'a11y-report.json'), JSON.stringify(report, null, 2), 'utf8')

    // 门禁：critical/serious 必须为 0。
    expect(merged.gate.critical, 'critical a11y violations').toBe(0)
    expect(merged.gate.serious, 'serious a11y violations').toBe(0)
  } finally {
    await app.close()
  }
})
