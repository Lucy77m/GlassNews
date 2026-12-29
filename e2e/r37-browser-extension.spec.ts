import { expect, test, chromium, type BrowserContext, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer as createHttpServer, request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import { ClipperBridgeServer } from '../electron/clipper-bridge'
import { validatePublicArticleUrl } from '../electron/backend/public-url'

/**
 * R37 W5 · 真实 Chromium 扩展端到端实测。
 *
 * 直接加载 `out/extensions/chromium`（未改动的构建产物），通过系统级快捷键 Ctrl+Shift+Y
 * 真实触发 MV3 命令（授予 activeTab）并唤起扩展弹窗窗口，验证：
 *  - 标题/作者/出版时间/划词摘录/RSS 候选提取（过滤本机与私网 RSS）；
 *  - 生成有界合规的 `glassnews://clip` 协议链，且编辑后的字段同步生效；
 *  - 离线干净 `.html` 兜底下载（CSP、无脚本、剥离追踪像素与私网资源）；
 *  - 真实 `ClipperBridgeServer` 回环桥连通：合法扩展 Origin 200/202，错口令 401，
 *    普通网页 Origin / 非法 Host（含 DNS 重绑定）/ null Origin 硬拒 403；
 *  - 本机回环页面被扩展诚实标记为不支持（不抓取、不外发）。
 */

const PROJECT_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const EXTENSION_DIR = join(PROJECT_ROOT, 'out', 'extensions', 'chromium')
const SITE_HOST = 'r37-e2e.example'
const SITE_URL = `http://${SITE_HOST}/`
const WINDOW_MARKER = 'GNEXT-R37-PROBE'
const PAGE_TITLE = `R37 扩展实测页 · ${WINDOW_MARKER}`
const SELECTED_TEXT = '第一段正文，用于划词摘录验证。'

function resolveChromiumExecutable(): string {
  const fromEnv = process.env.GLASSNEWS_CHROMIUM_EXE || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  if (fromEnv && existsSync(fromEnv)) return fromEnv
  const bundled = chromium.executablePath()
  if (existsSync(bundled)) return bundled
  const base = process.env.PLAYWRIGHT_BROWSERS_PATH
    || (process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'ms-playwright') : '')
  if (base && existsSync(base)) {
    const dirs = readdirSync(base).filter((name) => /^chromium-\d+$/.test(name)).sort().reverse()
    for (const dir of dirs) {
      const candidate = join(base, dir, 'chrome-win64', 'chrome.exe')
      if (existsSync(candidate)) return candidate
    }
  }
  return bundled
}

async function getFreeLoopbackPort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createNetServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close((error) => (error ? reject(error) : resolvePort(port)))
    })
  })
}

function triggerClipShortcutViaOs(marker: string): void {
  const ps = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class GnR37Input {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  public static string FgTitle() { var h = GetForegroundWindow(); var sb = new StringBuilder(512); GetWindowText(h, sb, 512); return sb.ToString(); }
}
"@
$marker = '${marker}'
$procs = Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like ('*' + $marker + '*') }
if (-not $procs) { Write-Output 'NOWINDOW'; exit 2 }
$h = $procs[0].MainWindowHandle
$rect = New-Object GnR37Input+RECT
[GnR37Input]::GetWindowRect($h, [ref]$rect) | Out-Null
$origin = New-Object GnR37Input+POINT
[GnR37Input]::GetCursorPos([ref]$origin) | Out-Null
# 置顶窗口确保点击命中 Chromium 自身（绕开后台进程无法 SetForegroundWindow 的限制）
[GnR37Input]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x43) | Out-Null
Start-Sleep -Milliseconds 150
[GnR37Input]::SetCursorPos($rect.L + 320, $rect.T + 12) | Out-Null
Start-Sleep -Milliseconds 120
[GnR37Input]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 60
[GnR37Input]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 700
$fg = [GnR37Input]::FgTitle()
if ($fg -notlike ('*' + $marker + '*')) {
  Start-Sleep -Milliseconds 500
  [GnR37Input]::SetCursorPos($rect.L + 320, $rect.T + 12) | Out-Null
  [GnR37Input]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 60
  [GnR37Input]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 700
  $fg = [GnR37Input]::FgTitle()
}
if ($fg -notlike ('*' + $marker + '*')) { Write-Output ('NOFOCUS:' + $fg); exit 3 }
[GnR37Input]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)
[GnR37Input]::keybd_event(0x10, 0, 0, [UIntPtr]::Zero)
[GnR37Input]::keybd_event(0x59, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 100
[GnR37Input]::keybd_event(0x59, 0, 2, [UIntPtr]::Zero)
[GnR37Input]::keybd_event(0x10, 0, 2, [UIntPtr]::Zero)
[GnR37Input]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 250
[GnR37Input]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 0x43) | Out-Null
[GnR37Input]::SetCursorPos($origin.X, $origin.Y) | Out-Null
Write-Output ('SENT|' + $rect.L + ',' + $rect.T + ',' + $rect.R + ',' + $rect.B)
`
  const output = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], {
    encoding: 'utf8',
    timeout: 20_000,
  })
  if (!output.includes('SENT')) throw new Error(`无法向前台 Chromium 窗口发送快捷键：${output.trim()}`)
}

async function waitForPopupPage(context: BrowserContext, timeout = 15_000): Promise<Page> {
  await expect.poll(
    () => context.pages().filter((candidate) => candidate.url().includes('/popup.html')).length,
    { timeout },
  ).toBeGreaterThan(0)
  const popup = context.pages().filter((candidate) => candidate.url().includes('/popup.html')).pop()
  if (!popup) throw new Error('未找到扩展弹窗页面')
  await popup.waitForLoadState('domcontentloaded')
  return popup
}

type RawBridgeResponse = { status: number; headers: IncomingHttpHeaders; body: string }

function rawBridgeRequest(
  port: number,
  options: {
    method?: string
    path?: string
    headers?: Record<string, string>
    body?: string
  } = {},
): Promise<RawBridgeResponse> {
  return new Promise((resolveResponse, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        method: options.method ?? 'GET',
        path: options.path ?? '/v1/ping',
        headers: options.headers ?? {},
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => {
          resolveResponse({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        })
      },
    )
    req.on('error', reject)
    req.setTimeout(8_000, () => req.destroy(new Error('bridge request timeout')))
    if (options.body !== undefined) req.write(options.body)
    req.end()
  })
}

test('R37 W5 real Chromium extension extracts pages, builds bounded clip links, downloads offline HTML and talks to the loopback bridge with strict rejection', async ({}, testInfo) => {
  test.skip(process.platform !== 'win32', 'R37 真实浏览器扩展实跑依赖 Windows 本机 Chromium 与快捷键注入')
  test.setTimeout(240_000)
  expect(existsSync(join(EXTENSION_DIR, 'manifest.json')), '请先运行 node scripts/build-clipper.mjs 生成 out/extensions/chromium').toBe(true)

  const userDataDir = mkdtempSync(join(tmpdir(), 'gn-r37-ext-e2e-'))
  const bridgePort = await getFreeLoopbackPort()
  const bridgeToken = 'gnc_r37e2e_4f9c2b7a1d8e6f03a5c9'
  const incoming: Array<{ id: string; url: string; title?: string; quote?: string; intent?: string; feeds?: string[]; snapshotHtml?: string }> = []
  const bridge = new ClipperBridgeServer({
    getToken: () => bridgeToken,
    onClip: (clip) => incoming.push(clip),
    rateLimitPerMinute: 100,
  })
  const started = await bridge.start(bridgePort)
  expect(started.ok).toBe(true)

  const pageHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>${PAGE_TITLE}</title>
  <meta name="author" content="林远">
  <meta property="article:published_time" content="2026-12-28T08:30:00+08:00">
  <link rel="alternate" type="application/rss+xml" title="深海 RSS" href="/rss.xml">
  <link rel="alternate" type="application/atom+xml" title="深海 Atom" href="https://feeds.example.org/atom.xml">
  <link rel="alternate" type="application/rss+xml" title="本机 RSS" href="http://127.0.0.1/private.xml">
  <link rel="alternate" type="application/rss+xml" title="私网 RSS" href="http://192.168.1.20/feed.xml">
  <link rel="alternate" type="text/html" title="非订阅" href="/page.html">
</head>
<body>
  <article>
    <h1>深海观测站</h1>
    <p id="p1">${SELECTED_TEXT}</p>
    <p id="p2">第二段正文，含<img src="http://192.168.1.5/track.png" alt="追踪像素" width="1" height="1">追踪像素与 <img src="https://cdn.example.org/photo.png" alt="海图">公网图片。</p>
    <form><input value="secret"><button type="submit">提交</button></form>
    <iframe src="https://evil.example/frame"></iframe>
    <script>window.__gnEvil = 1</script>
    <style>.evil { color: red }</style>
  </article>
</body>
</html>`
  const server = createHttpServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(pageHtml)
  })
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  const address = server.address()
  const sitePort = typeof address === 'object' && address ? address.port : 0

  let context: BrowserContext | null = null
  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath: resolveChromiumExecutable(),
      headless: false,
      viewport: null,
      acceptDownloads: true,
      args: [
        `--disable-extensions-except=${EXTENSION_DIR}`,
        `--load-extension=${EXTENSION_DIR}`,
        `--host-resolver-rules=MAP ${SITE_HOST} 127.0.0.1:${sitePort}`,
        '--window-position=60,60',
        '--window-size=1240,860',
        '--no-first-run',
        '--no-default-browser-check',
      ],
    })

    // 记录扩展 launchProtocol 真正传给 <a>.click() 的协议链，避免测试机未注册协议时弹出系统外部协议对话框；
    // 其余链接（例如离线 HTML 的 blob 下载链接）保持原生行为。
    await context.addInitScript(() => {
      const w = window as unknown as { __gnProtocolLinks?: string[] }
      w.__gnProtocolLinks = []
      const originalClick = HTMLAnchorElement.prototype.click
      HTMLAnchorElement.prototype.click = function patchedClick(this: HTMLAnchorElement, ...args: unknown[]) {
        const href = this.getAttribute('href') || ''
        if (/^glassnews:\/\//i.test(href)) {
          const target = window as unknown as { __gnProtocolLinks?: string[] }
          target.__gnProtocolLinks = [...(target.__gnProtocolLinks ?? []), this.href]
          return
        }
        return originalClick.apply(this, args as [])
      }
    })

    let workers = context.serviceWorkers()
    if (workers.length === 0) {
      await context.waitForEvent('serviceworker', { timeout: 15_000 })
      workers = context.serviceWorkers()
    }
    expect(workers.length).toBeGreaterThan(0)
    const serviceWorker = workers[0]
    const extensionId = new URL(serviceWorker.url()).host
    expect(extensionId).toMatch(/^[a-p]{32}$/)
    expect(serviceWorker.url()).toContain('/background.js')

    // 0) 真实加载的 MV3 Manifest 权限白名单（零常驻权限）
    const runtimeManifest = await serviceWorker.evaluate(() => {
      const c = (globalThis as unknown as { chrome: { runtime: { getManifest: () => Record<string, unknown> } } }).chrome
      const manifest = c.runtime.getManifest()
      return {
        manifestVersion: manifest.manifest_version,
        permissions: manifest.permissions,
        hostPermissions: manifest.host_permissions,
        optionalPermissions: manifest.optional_permissions,
        contentScripts: manifest.content_scripts,
      }
    })
    expect(runtimeManifest).toEqual({
      manifestVersion: 3,
      permissions: ['activeTab', 'scripting', 'contextMenus', 'storage'],
      hostPermissions: undefined,
      optionalPermissions: undefined,
      contentScripts: undefined,
    })

    // 1) 公网页（host-resolver-rules 指向本地回环测试服务，URL 为公网形态）真实提取
    const page = await context.newPage()
    await page.goto(SITE_URL)
    await expect(page).toHaveTitle(PAGE_TITLE)
    await page.bringToFront()
    await page.evaluate((text) => {
      const paragraph = document.getElementById('p1')
      if (!paragraph) throw new Error('missing paragraph')
      const range = document.createRange()
      range.selectNodeContents(paragraph)
      const selection = window.getSelection()
      if (!selection) throw new Error('missing selection')
      selection.removeAllRanges()
      selection.addRange(range)
      if (selection.toString() !== text) throw new Error('selection mismatch')
    }, SELECTED_TEXT)
    await page.waitForTimeout(400)

    triggerClipShortcutViaOs(WINDOW_MARKER)
    const popup = await waitForPopupPage(context)
    expect(popup.url()).toBe(`chrome-extension://${extensionId}/popup.html?source=context`)
    await expect(popup.locator('#clip-content')).toBeVisible({ timeout: 15_000 })
    await expect(popup.locator('#clip-title')).toHaveValue(PAGE_TITLE)
    await expect(popup.locator('#clip-quote')).toHaveValue(SELECTED_TEXT)
    await expect(popup.locator('#clip-url')).toHaveText(SITE_URL)
    await expect(popup.locator('#page-host')).toHaveText(SITE_HOST)
    await expect(popup.locator('#page-meta')).toContainText('林远')
    await expect(popup.locator('#page-meta')).toContainText('2026-12-28')
    // RSS 候选：仅公网 rss/atom，私网与本机候选被过滤
    await expect(popup.locator('.gn-feed-item')).toHaveCount(2)
    await expect(popup.locator('#feeds-list')).toContainText(`http://${SITE_HOST}/rss.xml`)
    await expect(popup.locator('#feeds-list')).toContainText('https://feeds.example.org/atom.xml')
    await expect(popup.locator('#feeds-list')).not.toContainText('127.0.0.1')
    await expect(popup.locator('#feeds-list')).not.toContainText('192.168.1.20')
    await expect(popup.locator('input[name="feed-choice"]:checked')).toHaveValue(`http://${SITE_HOST}/rss.xml`)
    await expect(popup.locator('.gn-intent-btn[data-intent="read"]')).toHaveClass(/is-recommended/)
    await popup.screenshot({ path: testInfo.outputPath('r37-extension-popup.png'), animations: 'disabled' })

    // 2) 生成合规 glassnews://clip 协议链（read），编辑后再发 later
    await popup.locator('.gn-intent-btn[data-intent="read"]').click()
    await expect(popup.locator('#action-status')).toHaveAttribute('data-state', 'ok')
    const firstLinks = await popup.evaluate(() => (window as unknown as { __gnProtocolLinks?: string[] }).__gnProtocolLinks ?? [])
    expect(firstLinks).toHaveLength(1)
    const firstLink = firstLinks[0]
    expect(firstLink.startsWith('glassnews://clip?')).toBe(true)
    expect(firstLink.length).toBeLessThanOrEqual(4096)
    expect(/[\u0000-\u001f\u007f]/.test(firstLink)).toBe(false)
    const firstParsed = new URL(firstLink)
    expect(firstParsed.protocol).toBe('glassnews:')
    expect(firstParsed.host).toBe('clip')
    expect(firstParsed.searchParams.get('url')).toBe(SITE_URL)
    expect(firstParsed.searchParams.get('title')).toBe(PAGE_TITLE)
    expect(firstParsed.searchParams.get('quote')).toBe(SELECTED_TEXT)
    expect(firstParsed.searchParams.get('intent')).toBe('read')
    expect(firstParsed.searchParams.get('feed')).toBe(`http://${SITE_HOST}/rss.xml`)
    expect(validatePublicArticleUrl(firstParsed.searchParams.get('url')).ok).toBe(true)
    expect(validatePublicArticleUrl(firstParsed.searchParams.get('feed')).ok).toBe(true)

    const editedTitle = '扩展编辑后的标题'
    const editedQuote = '扩展编辑后的摘录（含 later 意图）'
    await popup.locator('#clip-title').fill(editedTitle)
    await popup.locator('#clip-quote').fill(editedQuote)
    await popup.locator('.gn-intent-btn[data-intent="later"]').click()
    await expect.poll(async () => popup.evaluate(
      () => (window as unknown as { __gnProtocolLinks?: string[] }).__gnProtocolLinks?.length ?? 0,
    ), { timeout: 10_000 }).toBe(2)
    const secondLink = (await popup.evaluate(
      () => (window as unknown as { __gnProtocolLinks?: string[] }).__gnProtocolLinks ?? [],
    ))[1]
    expect(secondLink.length).toBeLessThanOrEqual(4096)
    const secondParsed = new URL(secondLink)
    expect(secondParsed.searchParams.get('title')).toBe(editedTitle)
    expect(secondParsed.searchParams.get('quote')).toBe(editedQuote)
    expect(secondParsed.searchParams.get('intent')).toBe('later')
    expect(secondParsed.searchParams.get('url')).toBe(SITE_URL)

    // 3) 零协议兜底：下载离线干净 HTML
    const downloadPromise = popup.waitForEvent('download', { timeout: 25_000 })
    await popup.locator('#download-html').click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^glassnews-clip-.+\.html$/)
    const offlinePath = testInfo.outputPath('r37-portable-fallback.html')
    await download.saveAs(offlinePath)
    await expect(popup.locator('#fallback-status')).toHaveAttribute('data-state', 'ok', { timeout: 15_000 })
    const offlineHtml = readFileSync(offlinePath, 'utf8')
    expect(offlineHtml.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(offlineHtml).toContain('<meta charset="utf-8">')
    expect(offlineHtml).toContain("default-src 'none'")
    expect(offlineHtml).toContain(`<title>${editedTitle}</title>`)
    expect(offlineHtml).toContain(`content="${SITE_URL}"`)
    expect(offlineHtml).toContain(`<blockquote>${editedQuote}</blockquote>`)
    expect(offlineHtml).toContain('深海观测站')
    expect(offlineHtml).toContain('第一段正文')
    expect(offlineHtml).not.toMatch(/<script/i)
    expect(offlineHtml).not.toMatch(/<iframe/i)
    expect(offlineHtml).not.toMatch(/<form|<input|<button/i)
    expect(offlineHtml).not.toContain('__gnEvil')
    expect(offlineHtml).not.toContain('192.168.1.5')
    expect(offlineHtml).not.toContain('127.0.0.1')
    expect(offlineHtml).not.toMatch(/\son[a-z]+\s*=/i)

    // 4) 折叠式回环桥配对：错口令 401、正确口令 ping 200、真实剪藏 202 入待确认队列
    await popup.locator('#bridge-config summary').click()
    await popup.locator('#bridge-port').fill(String(bridgePort))
    await popup.locator('#bridge-token').fill('gnc_wrong_token_000000')
    await popup.locator('#bridge-save').click()
    await expect(popup.locator('#bridge-status')).toHaveAttribute('data-state', 'ok')
    await popup.locator('#bridge-test').click()
    await expect(popup.locator('#bridge-status')).toHaveAttribute('data-state', 'error', { timeout: 10_000 })

    await popup.locator('#bridge-token').fill(bridgeToken)
    await popup.locator('#bridge-test').click()
    await expect(popup.locator('#bridge-status')).toHaveAttribute('data-state', 'ok', { timeout: 10_000 })
    await popup.locator('#bridge-save').click()
    await expect(popup.locator('#bridge-status')).toHaveAttribute('data-state', 'ok')
    await expect(popup.locator('#attach-snapshot')).toBeEnabled()
    await popup.locator('#attach-snapshot').check()

    await popup.locator('.gn-intent-btn[data-intent="dossier"]').click()
    await expect.poll(() => incoming.length, { timeout: 20_000 }).toBe(1)
    await expect(popup.locator('#action-status')).toHaveAttribute('data-state', 'ok', { timeout: 15_000 })
    expect(bridge.pendingCount()).toBe(1)
    const clip = incoming[0]
    expect(clip.id.startsWith('clip-')).toBe(true)
    expect(clip.url).toBe(SITE_URL)
    expect(clip.title).toBe(editedTitle)
    expect(clip.quote).toBe(editedQuote)
    expect(clip.intent).toBe('dossier')
    expect(clip.feeds).toEqual([`http://${SITE_HOST}/rss.xml`, 'https://feeds.example.org/atom.xml'])
    const snapshot = clip.snapshotHtml ?? ''
    expect(snapshot.length).toBeGreaterThan(0)
    expect(Buffer.byteLength(snapshot, 'utf8')).toBeLessThanOrEqual(1.5 * 1024 * 1024)
    expect(snapshot).toContain('深海观测站')
    expect(snapshot).toContain('第一段正文')
    expect(snapshot).toContain('https://cdn.example.org/photo.png')
    expect(snapshot).not.toMatch(/<script|<style|<iframe|<form|<input|<button/i)
    expect(snapshot).not.toMatch(/\son[a-z]+\s*=/i)
    expect(snapshot).not.toContain('192.168.1.5')
    expect(snapshot).not.toContain('127.0.0.1')
    expect(snapshot).not.toContain('__gnEvil')
    expect(snapshot).not.toContain('secret')
    const consumed = bridge.consumePending()
    expect(consumed).toHaveLength(1)
    expect(bridge.pendingCount()).toBe(0)

    // 5) 真实网页 Origin 的 CSRF 探测（浏览器内 fetch）必须被拒
    const webOriginProbe = await page.evaluate(async ({ port, token }) => {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/v1/ping`, {
          headers: { 'X-GlassNews-Clipper-Token': token },
          cache: 'no-store',
          credentials: 'omit',
        })
        return { rejected: false, status: response.status }
      } catch (error) {
        return { rejected: true, error: String(error) }
      }
    }, { port: bridgePort, token: bridgeToken })
    expect(webOriginProbe.rejected).toBe(true)

    // 6) 原始 HTTP 层面硬校验：Host / Origin / Token
    const extensionOrigin = `chrome-extension://${extensionId}`
    const forbiddenHost = await rawBridgeRequest(bridgePort, {
      headers: { Host: `evil.example:${bridgePort}`, Origin: extensionOrigin, 'X-GlassNews-Clipper-Token': bridgeToken },
    })
    expect(forbiddenHost.status).toBe(403)
    expect(forbiddenHost.headers['access-control-allow-origin']).toBeUndefined()

    const rebindingHost = await rawBridgeRequest(bridgePort, {
      headers: { Host: `${SITE_HOST}:${bridgePort}`, 'X-GlassNews-Clipper-Token': bridgeToken },
    })
    expect(rebindingHost.status).toBe(403)
    expect(rebindingHost.headers.connection).toBe('close')

    const webOrigin = await rawBridgeRequest(bridgePort, {
      headers: { Host: `127.0.0.1:${bridgePort}`, Origin: SITE_URL, 'X-GlassNews-Clipper-Token': bridgeToken },
    })
    expect(webOrigin.status).toBe(403)
    expect(webOrigin.headers['access-control-allow-origin']).toBeUndefined()
    expect(webOrigin.headers.connection).toBe('close')

    const nullOrigin = await rawBridgeRequest(bridgePort, {
      headers: { Host: `127.0.0.1:${bridgePort}`, Origin: 'null', 'X-GlassNews-Clipper-Token': bridgeToken },
    })
    expect(nullOrigin.status).toBe(403)
    expect(nullOrigin.headers['access-control-allow-origin']).toBeUndefined()

    const wrongToken = await rawBridgeRequest(bridgePort, {
      headers: { Host: `127.0.0.1:${bridgePort}`, 'X-GlassNews-Clipper-Token': 'gnc_invalid' },
    })
    expect(wrongToken.status).toBe(401)
    expect(wrongToken.headers.connection).toBe('close')
    expect(wrongToken.headers['access-control-allow-origin']).toBeUndefined()
    expect(JSON.parse(wrongToken.body)).toEqual({ ok: false, error: 'unauthorized' })

    const missingToken = await rawBridgeRequest(bridgePort, {
      headers: { Host: `127.0.0.1:${bridgePort}` },
    })
    expect(missingToken.status).toBe(401)

    const allowedExtension = await rawBridgeRequest(bridgePort, {
      headers: { Host: `127.0.0.1:${bridgePort}`, Origin: extensionOrigin, 'X-GlassNews-Clipper-Token': bridgeToken },
    })
    expect(allowedExtension.status).toBe(200)
    expect(allowedExtension.headers['access-control-allow-origin']).toBe(extensionOrigin)
    expect(allowedExtension.headers.vary).toContain('Origin')
    expect(JSON.parse(allowedExtension.body)).toMatchObject({ ok: true, service: 'glassnews-clipper-bridge', version: 1 })

    const preflight = await rawBridgeRequest(bridgePort, {
      method: 'OPTIONS',
      headers: {
        Host: `127.0.0.1:${bridgePort}`,
        Origin: extensionOrigin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type,x-glassnews-clipper-token',
      },
    })
    expect(preflight.status).toBe(204)
    expect(preflight.headers['access-control-allow-origin']).toBe(extensionOrigin)
    expect(String(preflight.headers['access-control-allow-headers'])).toContain('X-GlassNews-Clipper-Token')

    const webPreflight = await rawBridgeRequest(bridgePort, {
      method: 'OPTIONS',
      headers: {
        Host: `127.0.0.1:${bridgePort}`,
        Origin: SITE_URL,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type,x-glassnews-clipper-token',
      },
    })
    expect(webPreflight.status).toBe(403)
    expect(webPreflight.headers['access-control-allow-origin']).toBeUndefined()

    // 7) 本机回环页面：扩展诚实提示不支持，不抓取也不外发
    await popup.close()
    await page.waitForTimeout(400)
    await page.goto(`http://127.0.0.1:${sitePort}/local`)
    await expect(page).toHaveTitle(PAGE_TITLE)
    await page.bringToFront()
    await page.waitForTimeout(300)
    triggerClipShortcutViaOs(WINDOW_MARKER)
    const popupLocal = await waitForPopupPage(context)
    expect(popupLocal.url()).toContain(`chrome-extension://${extensionId}/popup.html`)
    await expect(popupLocal.locator('#notice-unsupported')).toBeVisible({ timeout: 15_000 })
    await expect(popupLocal.locator('#unsupported-reason')).not.toHaveText('')
    await expect(popupLocal.locator('#clip-content')).toBeHidden()
    await expect(popupLocal.locator('#notice-loading')).toBeHidden()
    expect(await popupLocal.locator('#clip-title').count()).toBe(1)
    await popupLocal.close()
  } finally {
    await context?.close().catch(() => undefined)
    await bridge.close().catch(() => undefined)
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    try {
      rmSync(userDataDir, { recursive: true, force: true })
    } catch {
      // Chromium 退出后临时目录可能短暂被占用，忽略清理失败
    }
  }
})
