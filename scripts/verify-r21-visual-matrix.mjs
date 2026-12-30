/**
 * Stage R21 · 5 纸面 × 4 语言 × 双尺寸视觉矩阵（真实 Electron 实窗，严格串行单窗口）。
 *
 * 校验：
 *  - 5 套纸面（studio-white / ivory-carbon / newsprint-burgundy / stone-pine / charcoal-ink）
 *  - 4 种界面语言（zh-CN / en-US / ja-JP / ko-KR）
 *  - 双尺寸（1440×900 / 1180×760）
 *  - 0 横向溢出、0 控制台/页面错误、`[data-glass-host] ≤ 5`、静止/移鼠 WebGL2 绘制 = 0
 *  - --desk-papers 单独覆盖 R40 新增的五套纸面，保留经典纸面的检查报告。
 *
 * 输出：`artifacts/r21/visual-matrix.json`
 */
import { _electron as electron } from '@playwright/test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { verificationArtifacts } from './qa/verification-artifacts.mjs'

import { DESK_PAPER_FALLBACK } from '../src/settings/desk-paper.ts'

const deskPapers = process.argv.includes('--desk-papers')
const PAPERS = deskPapers ? Object.keys(DESK_PAPER_FALLBACK)
  : ['studio-white', 'ivory-carbon', 'newsprint-burgundy', 'stone-pine', 'charcoal-ink']
const LANGUAGES = ['zh-CN', 'en-US', 'ja-JP', 'ko-KR']
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1180, height: 760 },
]
const ADAPTER_IDS = [
  'cls', 'thepaper', 'zhihu', 'weibo', 'baidu', 'toutiao', 'bilibili', 'douyin', 'ithome', 'sspai',
  'juejin', 'qbitai', 'aibase', 'wallstreetcn', 'qqnews', 'netease', 'kr36', 'jin10', 'gelonghui',
  'eastmoney', 'ifeng', 'chinanews', 'v2ex', 'geekpark', 'tieba', 'dongqiudi', 'hupu', 'smzdm',
  'googletrends', 'hn', 'github', 'producthunt', 'anthropic',
]

function writeOfflineSettings(dir) {
  const enabledAdapters = Object.fromEntries(ADAPTER_IDS.map((id) => [id, false]))
  writeFileSync(
    join(dir, 'settings.json'),
    JSON.stringify({
      sources: {
        rssCatalogVersion: 5,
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

const result = {
  stage: 'R21',
  generatedAt: new Date().toISOString(),
  dimensions: { papers: PAPERS, languages: LANGUAGES, viewports: VIEWPORTS },
  combinations: [],
  consoleErrors: [],
  pageErrors: [],
  passed: false,
  error: null,
}

let app
let dir = ''
try {
  dir = mkdtempSync(join(tmpdir(), 'gn-r21-matrix-'))
  writeOfflineSettings(dir)
  app = await electron.launch({
    args: ['.', '--user-data-dir=' + dir],
    env: { ...process.env, GLASSNEWS_DISABLE_TRAY: '1' },
  })
  const page = await app.firstWindow({ timeout: 45_000 })
  page.setDefaultTimeout(30_000)
  let currentConsoleErrors = []
  let currentPageErrors = []
  page.on('console', (message) => {
    if (message.type() === 'error') currentConsoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => currentPageErrors.push(String(error)))

  await page.waitForLoadState('domcontentloaded')
  await page.waitForFunction(() => Boolean(window.glassNewsDesktop), null, { timeout: 30_000 })
  await page.waitForTimeout(1200)
  await page.evaluate(async () => {
    const api = window.glassNewsDesktop
    await api.backendCapture({ targetMode: 'new', rawInput: 'R21 视觉矩阵巡检样本：国产 GPU 良率与营收变化' })
  })
  await page.waitForTimeout(500)

  const frames = async (count = 24) => {
    await page.evaluate(async (n) => {
      for (let step = 0; step < n; step += 1) await new Promise(requestAnimationFrame)
    }, count)
  }

  async function setViewport(viewport) {
    await app.evaluate(({ BrowserWindow }, size) => {
      const win = BrowserWindow.getAllWindows()[0]
      if (win) win.setContentSize(size.width, size.height)
    }, viewport)
    await page.waitForFunction(
      ([w, h]) => innerWidth === w && innerHeight === h,
      [viewport.width, viewport.height],
      { timeout: 15_000 },
    )
    await page.evaluate(() => document.fonts.ready.then(() => true))
    await frames(24)
  }

  async function measureWebgl(viewport) {
    const available = await page.evaluate(() =>
      Boolean(document.createElement('canvas').getContext('webgl2')),
    )
    if (!available) {
      return { available: false, settled: false, idleDraws: null, mouseDraws: null }
    }
    try {
      return await page.evaluate(async ([w, h]) => {
        const proto = WebGL2RenderingContext.prototype
        const keys = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']
        const saved = keys.map((key) => [key, proto[key]])
        const probe = window.__gnR21MatrixProbe = { draws: 0, restore() { for (const [key, fn] of saved) proto[key] = fn } }
        for (const [key, fn] of saved) {
          proto[key] = function (...args) {
            probe.draws += 1
            return fn.apply(this, args)
          }
        }
        const deadline = performance.now() + 3500
        let quiet = 0
        let last = 0
        let settled = false
        while (quiet < 24 && performance.now() < deadline) {
          await new Promise(requestAnimationFrame)
          quiet = last === probe.draws ? quiet + 1 : 0
          last = probe.draws
        }
        settled = quiet === 24
        probe.draws = 0
        await new Promise(requestAnimationFrame)
        const idleDraws = probe.draws
        for (let i = 0; i < 12; i += 1) {
          document.dispatchEvent(new MouseEvent('mousemove', { clientX: w * 0.62 + i * 3, clientY: h * 0.62, bubbles: true }))
          window.dispatchEvent(new MouseEvent('mousemove', { clientX: w * 0.62 + i * 3, clientY: h * 0.62, bubbles: true }))
        }
        for (let step = 0; step < 24; step += 1) await new Promise(requestAnimationFrame)
        const mouseDraws = probe.draws
        probe.restore()
        delete window.__gnR21MatrixProbe
        return { available: true, settled, idleDraws, mouseDraws }
      }, [viewport.width, viewport.height])
    } finally {
      await page.evaluate(() => {
        if (window.__gnR21MatrixProbe) {
          window.__gnR21MatrixProbe.restore()
          delete window.__gnR21MatrixProbe
        }
      }).catch(() => {})
    }
  }

  for (const paperTheme of PAPERS) {
    for (const language of LANGUAGES) {
      currentConsoleErrors = []
      currentPageErrors = []
      await page.evaluate(
        async ({ paperTheme: theme, deskPaper, language: lang }) => {
          const bridge = window.glassNewsDesktop
          const current = await bridge.getSettings()
          await bridge.saveSettings({
            ...current,
            appearance: {
              ...(current.appearance ?? {}),
              paperTheme: theme,
              deskPaper,
              language: lang,
              followSystemDark: false,
            },
          })
        },
        { paperTheme: DESK_PAPER_FALLBACK[paperTheme] ?? paperTheme, deskPaper: deskPapers ? paperTheme : null, language },
      )
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.waitForFunction(
        ([theme, lang]) => Boolean(window.glassNewsDesktop) &&
          (document.documentElement.dataset.deskPaper ?? document.documentElement.dataset.paper) === theme &&
          document.documentElement.lang === lang,
        [paperTheme, language],
        { timeout: 30_000 },
      )
      await page.waitForTimeout(900)
      await frames(12)

      for (const viewport of VIEWPORTS) {
        await setViewport(viewport)
        const layout = await page.evaluate(() => ({
          innerWidth,
          innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
          hosts: document.querySelectorAll('[data-glass-host]').length,
          paper: document.documentElement.dataset.deskPaper ?? document.documentElement.dataset.paper,
          htmlLang: document.documentElement.lang,
          rootTextLength: (document.getElementById('root')?.textContent ?? '').trim().length,
        }))
        const webgl = await measureWebgl(viewport)
        const entry = {
          paperTheme,
          language,
          viewport: `${viewport.width}×${viewport.height}`,
          ...layout,
          webgl2: webgl,
          consoleErrors: [...currentConsoleErrors],
          pageErrors: [...currentPageErrors],
          ok:
            layout.paper === paperTheme &&
            layout.htmlLang === language &&
            layout.overflowPx === 0 &&
            layout.hosts <= 5 &&
            layout.rootTextLength > 0 &&
            webgl.available === true &&
            webgl.settled === true &&
            webgl.idleDraws === 0 &&
            webgl.mouseDraws === 0 &&
            currentConsoleErrors.length === 0 &&
            currentPageErrors.length === 0,
        }
        result.combinations.push(entry)
        if (currentConsoleErrors.length) result.consoleErrors.push({ paperTheme, language, viewport: entry.viewport, errors: [...currentConsoleErrors] })
        if (currentPageErrors.length) result.pageErrors.push({ paperTheme, language, viewport: entry.viewport, errors: [...currentPageErrors] })
        console.log(
          `${entry.ok ? 'PASS' : 'FAIL'} · ${paperTheme} · ${language} · ${entry.viewport} · hosts=${layout.hosts} overflow=${layout.overflowPx} idle=${webgl.idleDraws} move=${webgl.mouseDraws} css=${currentConsoleErrors.length}/${currentPageErrors.length}`,
        )
      }
    }
  }
  result.passed = result.combinations.length === PAPERS.length * LANGUAGES.length * VIEWPORTS.length &&
    result.combinations.every((item) => item.ok)
} catch (error) {
  result.error = error instanceof Error ? error.stack || error.message : String(error)
  console.error('R21 visual matrix failed:', result.error)
} finally {
  try { await app?.close() } catch { /* ignore */ }
  if (dir) {
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { /* ignore */ }
  }
}

const outDir = resolve(verificationArtifacts(), 'r21')
mkdirSync(outDir, { recursive: true })
const outPath = join(outDir, deskPapers ? 'visual-matrix-desk.json' : 'visual-matrix.json')
writeFileSync(outPath, JSON.stringify(result, null, 2), 'utf8')
console.log(`R21 visual matrix: ${result.passed ? 'PASS' : 'FAIL'} (${result.combinations.length} combinations) -> ${outPath}`)
if (!result.passed) process.exitCode = 1
