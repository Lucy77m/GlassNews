import { _electron as electron, expect, test } from '@playwright/test'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const origin = 'https://r29-reader-fixture.example.test'
const article = origin + '/reader'
const prefix = 'gn-r29-reader-e2e-'
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>R29 original reader fixture</title>
  <script defer src="/probe.js"></script><body><main><h1>Offline fixture</h1><p>Plain reading surface.</p>
  <input id="search" placeholder="Synthetic input"><textarea id="write"></textarea>
  <p id="edit" contenteditable="true">Synthetic editor</p><iframe id="frame" src="/frame" title="Nested fixture"></iframe>
  </main></body></html>`
const probe = `window.keyTrace = []; window.compositionTrace = [];
  for (const type of ['keydown','keyup']) document.addEventListener(type, event => {
    if (event.isTrusted) window.keyTrace.push({ key: event.key, type: event.type })
  });
  for (const type of ['compositionstart','compositionupdate','compositionend']) document.addEventListener(type, event => {
    if (event.isTrusted) window.compositionTrace.push(event.type)
  });`

type NativeTrace = { key: string; code: string; composing: boolean; control: boolean; mainFrameFocused: boolean; windowFocused: boolean }
type ElectronTrace = typeof globalThis & { r29NativeKeys: NativeTrace[]; r29Confirms: string[]; r29PreloadErrors: string[] }
type HostTrace = Window & { r29Menus: string[]; r29States: Array<{ url: string; visible: boolean; loading: boolean; error?: string }> }

const cases = ['editable', 'search', 'settings', 'sidebar', 'watchlist', 'ime'] as const
// Each case gets a fresh foreground window. Closing an abruptly opened host
// overlay can release OS foreground ownership, independently of reader focus.
for (const scenario of cases) test(`R29 P25 Windows original reader: ${scenario}`, async ({}, testInfo) => {
  test.skip(process.platform !== 'win32', 'R29 original reader shortcut routing is enabled on Windows only')
  test.setTimeout(75_000)
  // Same isolated session/protocol fixture pattern as scripts/qa/verify-parity.mjs:
  // a named test URL for the genuine URL guard, but only a fixed local loopback response.
  const fixtures: Record<string, [string, string]> = {
    '/reader': ['text/html; charset=utf-8', html],
    '/frame': ['text/html; charset=utf-8', '<!doctype html><html lang="en"><body><input id="nested"></body></html>'],
    '/probe.js': ['text/javascript; charset=utf-8', probe],
  }
  const server = createServer((req, res) => {
    const fixture = req.method === 'GET' && Object.hasOwn(fixtures, req.url ?? '') ? fixtures[req.url!] : undefined
    if (!fixture) { res.writeHead(404); res.end(); return }
    res.writeHead(200, { 'Content-Type': fixture[0],
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; frame-src 'self'" })
    res.end(fixture[1])
  })
  const tmp = resolve(tmpdir())
  const dir = mkdtempSync(join(tmp, prefix))
  const steps: { check: string; detail: unknown }[] = []
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined
  try {
    await new Promise<void>((done, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', done) })
    const endpoint = server.address()
    if (!endpoint || typeof endpoint === 'string') throw Error('Missing loopback fixture address')
    const loopback = `http://127.0.0.1:${endpoint.port}`
    // This isolated profile contains only synthetic fixture settings; read no saved profiles.
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({
      appearance: { language: 'zh-CN' }, updates: { autoCheckOnStartup: false },
      sources: { networkMode: 'cn-direct', rssCatalogVersion: 4, cnRssPresets: [], globalRssPresets: [],
        customRssUrls: [], enabledSourcePacks: {}, enabledPlatforms: {}, enabledAdapters: {} },
    }), 'utf8')
    const env = { ...process.env, GLASSNEWS_DISABLE_TRAY: '1', GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1', GLASSNEWS_DISABLE_SHELL_SHORTCUT: '1' }
    delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE
    delete (env as NodeJS.ProcessEnv).ELECTRON_USER_DATA_DIR
    const runner = app = await electron.launch({
      locale: 'zh-CN', chromiumSandbox: true, env, timeout: 30_000,
      args: ['.', '--user-data-dir=' + dir, '--disable-background-networking', '--no-proxy-server',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
    })
    const isolated = await runner.evaluate(async ({ app, session }, args) => {
      await app.whenReady()
      for (const ses of [session.defaultSession, session.fromPartition('glassnews-net'),
        session.fromPartition('glassnews-direct'), session.fromPartition('persist:reader-web')]) {
        for (const scheme of ['http', 'https']) ses.protocol.handle(scheme, request => {
          const url = new URL(request.url)
          if (request.method !== 'GET' || url.origin !== args.origin || url.search || !['/reader', '/frame', '/probe.js'].includes(url.pathname)) {
            return new Response('', { status: 404 })
          }
          return fetch(args.loopback + url.pathname, { redirect: 'error' })
        })
      }
      return app.getPath('userData') === args.dir && !app.commandLine.hasSwitch('no-sandbox')
    }, { origin, loopback, dir })
    expect(isolated).toBe(true)
    const page = await runner.firstWindow()
    const nav = page.getByRole('navigation', { name: '核心视图' })
    await expect(nav).toBeVisible({ timeout: 15_000 })
    await page.evaluate(() => {
      const host = window as HostTrace
      host.r29Menus = []
      host.r29States = []
      window.glassNewsDesktop.onMenuCommand?.(command => { if (command.startsWith('reader-shortcut:')) host.r29Menus.push(command) })
      window.glassNewsDesktop.onReaderWebState!(state => { host.r29States.push(state) })
    })
    const menu = () => page.evaluate(() => (window as Window & { r29Menus: string[] }).r29Menus.slice())
    const open = async () => {
      const start = await page.evaluate(async url => {
        (window as HostTrace).r29States.length = 0
        return window.glassNewsDesktop.readerWebOpen!(url, { x: 300, y: 125, width: 670, height: 430 })
      }, article)
      expect(start).toMatchObject({ visible: true, url: article })
      expect(start.error).toBeUndefined()
      // The native open response may precede did-stop-loading for subresources.
      if (start.loading) {
        const lastState = () => page.evaluate(() => (window as HostTrace).r29States.at(-1))
        await expect.poll(lastState, {
          timeout: 8_000, message: 'original reader must emit a successful loaded state',
        }).toMatchObject({ loading: false, visible: true, url: article })
        expect((await lastState())?.error).toBeUndefined()
      }
    }
    await open()
    const guestId = await runner.evaluate(({ BrowserWindow, webContents }, url) => {
      const wc = webContents.getAllWebContents().find(contents => contents.getURL() === url)
      if (!wc) throw Error('Actual native reader WebContents was not found')
      const pref = wc.getLastWebPreferences()
      if (!pref?.sandbox || !pref.contextIsolation || pref.nodeIntegration !== false || !pref.webSecurity) throw Error('Reader WebContents isolation changed')
      const trace = (globalThis as ElectronTrace).r29NativeKeys = []
      const confirms = (globalThis as ElectronTrace).r29Confirms = []
      const errors = (globalThis as ElectronTrace).r29PreloadErrors = []
      wc.ipc.on('reader-web:confirm-shortcut', (_event, action) => {
        if (typeof action === 'string') confirms.push(action)
      })
      wc.on('preload-error', (_event, _path, error) => errors.push(error.name))
      wc.on('before-input-event', (_event, input) => {
        if (input.type === 'keyDown') trace.push({
          key: input.key, code: input.code, composing: input.isComposing, control: input.control,
          mainFrameFocused: wc.focusedFrame === wc.mainFrame, windowFocused: BrowserWindow.getAllWindows()[0]?.isFocused() ?? false,
        })
      })
      return wc.id
    }, article)
    const readGuest = async <T,>(source: string) => runner.evaluate(async ({ webContents }, args) => {
      const wc = webContents.fromId(args.id)
      if (!wc || wc.getURL() !== args.url) throw Error('Fixture reader unavailable')
      // Fixed diagnostic expressions run only on the local fixture created by this test.
      return wc.executeJavaScript(args.source) as Promise<T>
    }, { id: guestId, url: article, source })
    await expect.poll(() => readGuest('typeof keyTrace !== "undefined" && typeof glassNewsDesktop === "undefined" && typeof require === "undefined" && typeof process === "undefined"')).toBe(true)

    const focus = async (target: '#search' | '#write' | '#edit' | 'plain') => {
      await runner.evaluate(({ BrowserWindow, webContents }, id) => {
        const win = BrowserWindow.getAllWindows()[0]
        const wc = webContents.fromId(id)
        if (!win || !wc || wc.isDestroyed()) throw Error('Fixture window unavailable')
        win.focus()
        wc.focus()
      }, guestId)
      await readGuest(target === 'plain' ? 'document.activeElement?.blur()' : `document.querySelector(${JSON.stringify(target)}).focus()`)
      await expect.poll(() => readGuest('document.hasFocus()')).toBe(true)
    }
    const native = () => runner.evaluate(() => (globalThis as ElectronTrace).r29NativeKeys.slice())
    const press = async (keyCode: string, modifiers: Array<'control' | 'shift' | 'alt'> = [], text = false) => {
      const count = (await native()).length
      const deliverToFocusedTestView = () => runner.evaluate(({ BrowserWindow, webContents }, args) => {
        const wc = webContents.fromId(args.id)
        const win = BrowserWindow.getAllWindows()[0]
        // Host modal focus restoration can arrive after the React node disappears.
        // Settle focus in the actual fixture WV, never send to another window or URL.
        if (!wc || !win || wc.getURL() !== args.url) throw Error('Refusing to send keys outside the fixture')
        if (!win.isFocused()) win.focus()
        if (!wc.isFocused()) wc.focus()
        const view = win.contentView.children.find(child => 'webContents' in child && child.webContents === wc)
        if (!wc.isFocused() || !win.isFocused() || !view?.getVisible()) {
          return `window=${win.isFocused()} guest=${wc.isFocused()} visible=${view?.getVisible()}`
        }
        const stroke = { keyCode: args.keyCode, modifiers: args.modifiers }
        wc.sendInputEvent({ ...stroke, type: 'keyDown' })
        if (args.text) wc.sendInputEvent({ ...stroke, type: 'char' })
        wc.sendInputEvent({ ...stroke, type: 'keyUp' })
        return 'sent'
      }, { id: guestId, url: article, keyCode, modifiers, text })
      await expect.poll(deliverToFocusedTestView, { timeout: 4_000, message: 'focus must settle in the exact native reader fixture' }).toBe('sent')
      await expect.poll(async () => (await native()).length, { timeout: 4_000,
        message: 'Electron must observe actual before-input-event, not a simulated app handler' }).toBeGreaterThan(count)
    }
    const assertAction = async (key: string, action: string, modifiers: Array<'control' | 'shift'> = []) => {
      await focus('plain')
      const prior = await menu()
      const nativeKeys = (await native()).length
      const pageKeys = await readGuest<number>('keyTrace.length')
      await press(key, modifiers)
      const diag = await readGuest('({ element: document.activeElement?.tagName, docFocus: document.hasFocus(), bodyFocus: document.body.matches(":focus-within"), keys: keyTrace.slice(-4), composition: compositionTrace })')
      const mainDiag = await runner.evaluate(() => ({
        confirms: (globalThis as ElectronTrace).r29Confirms.slice(),
        preloadErrors: (globalThis as ElectronTrace).r29PreloadErrors.slice(),
      }))
      steps.push({ check: 'observed-' + action, detail: { guest: diag, main: mainDiag, native: (await native()).slice(nativeKeys) } })
      await expect.poll(menu).toEqual([...prior, 'reader-shortcut:' + action])
      expect(await readGuest<number>('keyTrace.length')).toBe(pageKeys)
      steps.push({ check: action, detail: 'exactly one host command, no fixture keydown/keyup' })
    }

    if (scenario === 'editable') {
      for (const field of ['#search', '#write', '#edit'] as const) {
        await focus(field)
        const before = await menu()
        const pageKeys = await readGuest<number>('keyTrace.length')
        await press('1', [], true)
        await press('K', ['control'])
        await expect.poll(() => readGuest<number>('keyTrace.length')).toBeGreaterThan(pageKeys)
        expect(await menu()).toEqual(before)
      }
      expect(await readGuest<string>('document.querySelector("#search").value')).toBe('1')
      expect(await readGuest<string>('document.querySelector("#write").value')).toBe('1')
      expect(await readGuest<string>('document.querySelector("#edit").textContent')).toContain('1')
      steps.push({ check: 'editable', detail: 'trusted native digit edits input, textarea and contenteditable; no host command' })
      return
    }
    if (scenario === 'search') {
      await assertAction('K', 'search', ['control'])
      await expect(page.getByRole('dialog', { name: '全站搜索与快速跳转面板' })).toBeVisible()
      return
    }
    if (scenario === 'settings') {
      await assertAction(',', 'settings')
      await expect(page.getByRole('region', { name: '设置', exact: true })).toBeVisible()
      return
    }
    if (scenario === 'sidebar') {
      await assertAction('\\', 'sidebar')
      await expect(page.getByRole('button', { name: '展开导航边栏' })).toBeVisible()
      return
    }
    if (scenario === 'watchlist') {
      await assertAction('4', 'watchlist')
      await expect(nav.getByRole('button', { name: /关注与收藏/ })).toHaveAttribute('aria-current', 'page')
      return
    }

    // Chromium CDP composition in a real editable field, not a physical Windows IME claim.
    // A separate window keeps the synthetic composition isolated to teardown.
    await focus('#search')
    const beforeIme = await menu()
    const beforeImeKeys = (await native()).length
    const ime = await runner.evaluate(async ({ webContents }, args) => {
      const wc = webContents.fromId(args.id)
      if (!wc || wc.getURL() !== args.url || !wc.isFocused()) throw Error('Focused IME fixture unavailable')
      let attached = false
      try {
        wc.debugger.attach('1.3')
        attached = true
        await wc.debugger.sendCommand('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 })
        const started = await wc.executeJavaScript('compositionTrace.includes("compositionstart")') === true
        wc.sendInputEvent({ type: 'keyDown', keyCode: '1' })
        wc.sendInputEvent({ type: 'keyUp', keyCode: '1' })
        await wc.debugger.sendCommand('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
        const ended = await wc.executeJavaScript('compositionTrace.includes("compositionend")') === true
        return { started, ended }
      } finally {
        if (attached) wc.debugger.detach()
      }
    }, { id: guestId, url: article })
    expect(ime.started).toBe(true)
    await expect.poll(async () => (await native()).length).toBeGreaterThan(beforeImeKeys)
    expect(await menu()).toEqual(beforeIme)
    steps.push({ check: 'ime', detail: {
      mode: 'Chromium composition and a native key in an editable field',
      chromiumTrace: ime,
      nativeEvents: (await native()).slice(beforeImeKeys),
      physicalWindowsIme: 'NOT_RUN',
    } })
  } finally {
    const evidence = testInfo.outputPath('r29-p25-reader-key-evidence.json')
    mkdirSync(dirname(evidence), { recursive: true })
    writeFileSync(evidence, JSON.stringify(steps, null, 2), 'utf8')
    await testInfo.attach('r29-p25-reader-key-evidence', { contentType: 'application/json', path: evidence })
    try { if (app) await app.close() } finally {
      if (server.listening) await new Promise<void>((done) => server.close(() => done()))
      const target = realpathSync(dir)
      if (dirname(target) === realpathSync(tmp) && basename(target).startsWith(prefix)) {
        rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
      }
    }
  }
})
