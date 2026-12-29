import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { parseHTML } from 'linkedom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    setAsDefaultProtocolClient: () => true,
    removeAsDefaultProtocolClient: () => true,
  },
}))

import {
  CLIP_INTENTS,
  CLIP_MAX_FEEDS,
  CLIP_MAX_URL_LENGTH,
  CLIP_QUOTE_MAX_LENGTH,
  CLIP_TITLE_MAX_LENGTH,
  CLIPPER_BRIDGE_DEFAULT_PORT,
  CLIPPER_BRIDGE_MAX_BODY_BYTES,
  CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES,
  CLIPPER_BRIDGE_PORT_MAX,
  CLIPPER_BRIDGE_PORT_MIN,
  CLIPPER_BRIDGE_TOKEN_HEADER,
} from '../../src/contracts/r37'
import { parseGlassNewsDeepLink } from '../../electron/deep-link-service'

const ROOT = resolve(__dirname, '../..')
const EXT_ROOT = resolve(ROOT, 'extensions/glassnews-clipper')
const EXT_SRC = resolve(EXT_ROOT, 'src')
const LOCALES = ['zh_CN', 'en', 'ja', 'ko'] as const
const ALLOWED_PERMISSIONS = ['activeTab', 'contextMenus', 'scripting', 'storage']
const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    try {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    } catch {
      // ignore cleanup race
    }
  }
})

function makeTempDir(prefix = 'gn-r37-ext-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function runClassicScript(name: string): Record<string, any> {
  const source = readFileSync(resolve(EXT_SRC, name), 'utf8')
  const sandbox: Record<string, any> = { URL, console }
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox, { filename: name })
  return sandbox
}

function loadBuilder(): any {
  return runClassicScript('clip-builder.js').GlassNewsClipBuilder
}

function loadExtractor(): any {
  return runClassicScript('extract.js').GlassNewsClipperExtract
}

async function loadBuildModule(): Promise<Record<string, any>> {
  const href = pathToFileURL(resolve(ROOT, 'scripts/build-clipper.mjs')).href
  return (await import(/* @vite-ignore */ href)) as Record<string, any>
}

function readManifest(fileName: string): Record<string, any> {
  return JSON.parse(readFileSync(resolve(EXT_SRC, fileName), 'utf8')) as Record<string, any>
}

function readMessages(locale: string): Record<string, { message: string; placeholders?: Record<string, { content: string }> }> {
  return JSON.parse(readFileSync(resolve(EXT_SRC, '_locales', locale, 'messages.json'), 'utf8')) as Record<
    string,
    { message: string; placeholders?: Record<string, { content: string }> }
  >
}

describe('R37 W2 · dual MV3 manifests and build audit', () => {
  it('requests exactly the four allowed permissions on both manifests with no host patterns or background access', () => {
    const rootVersion = (JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }).version
    for (const [file, target] of [
      ['manifest.chromium.json', 'chromium'],
      ['manifest.firefox.json', 'firefox'],
    ] as const) {
      const manifest = readManifest(file)
      expect(manifest.manifest_version, file).toBe(3)
      expect(manifest.version, file).toBe(rootVersion)
      expect(manifest.default_locale, file).toBe('zh_CN')
      expect([...manifest.permissions].sort(), file).toEqual([...ALLOWED_PERMISSIONS].sort())
      expect(manifest.permissions, file).toHaveLength(4)
      expect(manifest, file).not.toHaveProperty('host_permissions')
      expect(manifest, file).not.toHaveProperty('optional_permissions')
      expect(manifest, file).not.toHaveProperty('optional_host_permissions')
      expect(manifest, file).not.toHaveProperty('content_scripts')
      expect(manifest.name, file).toBe('__MSG_extName__')
      expect(manifest.description, file).toBe('__MSG_extDescription__')
      expect(manifest.action, file).toEqual({
        default_title: '__MSG_actionTitle__',
        default_popup: 'popup.html',
      })
      const raw = JSON.stringify(manifest)
      for (const forbidden of ['<all_urls>', '"tabs"', '"cookies"', '"webRequest"', '"nativeMessaging"', 'http://', 'https://']) {
        expect(raw, `${file} contains ${forbidden}`).not.toContain(forbidden)
      }
      if (target === 'chromium') {
        expect(manifest.background).toEqual({ service_worker: 'background.js' })
      } else {
        expect(manifest.background).toEqual({ scripts: ['clip-builder.js', 'background.js'] })
      }
      expect(Object.keys(manifest.commands).sort()).toEqual(['clip-dossier', 'clip-feed', 'clip-later', 'clip-read'])
      for (const command of Object.values(manifest.commands) as Array<Record<string, unknown>>) {
        expect(typeof command.description).toBe('string')
        expect(String(command.description).trim().length).toBeGreaterThan(0)
      }
    }
  })

  it('keeps all four locale key sets and placeholder declarations 100% equivalent and referenced keys defined', () => {
    const zh = readMessages('zh_CN')
    const baseKeys = Object.keys(zh).sort()
    expect(baseKeys.length).toBeGreaterThanOrEqual(80)
    expect(baseKeys).toContain('extName')
    expect(baseKeys).toContain('extDescription')
    expect(baseKeys).toContain('actionTitle')
    for (const locale of LOCALES) {
      const messages = readMessages(locale)
      expect(Object.keys(messages).sort(), locale).toEqual(baseKeys)
      for (const key of baseKeys) {
        const entry = messages[key]!
        expect(typeof entry.message, `${locale}.${key}`).toBe('string')
        expect(entry.message.trim().length, `${locale}.${key}`).toBeGreaterThan(0)
        const zhEntry = zh[key]!
        const zhPlaceholders = Object.keys(zhEntry.placeholders ?? {}).sort()
        const ownPlaceholders = Object.keys(entry.placeholders ?? {}).sort()
        expect(ownPlaceholders, `${locale}.${key}`).toEqual(zhPlaceholders)
        for (const name of zhPlaceholders) {
          expect(entry.placeholders?.[name]?.content, `${locale}.${key}.${name}`).toBe(zhEntry.placeholders?.[name]?.content)
        }
        const tokens = [...entry.message.matchAll(/\$([A-Za-z0-9_]+)\$/g)].map((m) => m[1]!.toLowerCase()).sort()
        expect(tokens, `${locale}.${key} tokens`).toEqual(ownPlaceholders.map((name) => name.toLowerCase()).sort())
      }
    }
    expect(readMessages('zh_CN').quoteTruncatedNotice?.message).toContain('$MAX$')
    expect(readMessages('en').quoteTruncatedNotice?.placeholders).toEqual({ max: { content: '$1' } })
    expect(readMessages('ja').quoteTruncatedNotice?.placeholders).toEqual({ max: { content: '$1' } })
    expect(readMessages('ko').quoteTruncatedNotice?.placeholders).toEqual({ max: { content: '$1' } })
    expect(zh.popupTitle?.message).not.toBe(readMessages('en').popupTitle?.message)
    expect(readMessages('ja').popupTitle?.message).not.toBe(readMessages('ko').popupTitle?.message)

    const used = new Set<string>()
    const popupHtml = readFileSync(resolve(EXT_SRC, 'popup.html'), 'utf8')
    for (const match of popupHtml.matchAll(/data-i18n(?:-placeholder|-title)?="([A-Za-z0-9_]+)"/g)) used.add(match[1]!)
    for (const file of ['manifest.chromium.json', 'manifest.firefox.json']) {
      const raw = readFileSync(resolve(EXT_SRC, file), 'utf8')
      for (const match of raw.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) used.add(match[1]!)
    }
    for (const file of ['popup.js', 'background.js']) {
      const source = readFileSync(resolve(EXT_SRC, file), 'utf8')
      for (const match of source.matchAll(/\bmsg\('([A-Za-z0-9_]+)'/g)) used.add(match[1]!)
    }
    expect(used.size).toBeGreaterThan(40)
    for (const key of used) {
      expect(zh[key], `missing locale key ${key}`).toBeTruthy()
      for (const locale of LOCALES) expect(readMessages(locale)[key], `${locale} missing ${key}`).toBeTruthy()
    }
  })

  it('builds both extension targets with Node builtins only and passes the emitted audit', async () => {
    const buildScript = readFileSync(resolve(ROOT, 'scripts/build-clipper.mjs'), 'utf8')
    const importSpecs = [...buildScript.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]!)
    expect(importSpecs.length).toBeGreaterThan(0)
    for (const spec of importSpecs) expect(spec.startsWith('node:')).toBe(true)

    const stdout = execFileSync(process.execPath, [resolve(ROOT, 'scripts/build-clipper.mjs')], {
      cwd: ROOT,
      encoding: 'utf8',
    })
    expect(stdout).toContain('[clipper] built')
    expect(stdout).toContain('[clipper] audit PASS')

    const mod = await loadBuildModule()
    expect(typeof mod.auditClipperManifest).toBe('function')
    expect(typeof mod.auditLocaleMessages).toBe('function')
    expect(typeof mod.auditExtensionOutput).toBe('function')
    for (const target of ['chromium', 'firefox'] as const) {
      const targetDir = resolve(ROOT, 'out/extensions', target)
      for (const file of ['manifest.json', 'background.js', 'clip-builder.js', 'extract.js', 'popup.html', 'popup.css', 'popup.js', 'LICENSE']) {
        expect(existsSync(resolve(targetDir, file)), `${target}/${file}`).toBe(true)
      }
      const builtManifest = JSON.parse(readFileSync(resolve(targetDir, 'manifest.json'), 'utf8')) as Record<string, any>
      expect([...builtManifest.permissions].sort()).toEqual([...ALLOWED_PERMISSIONS].sort())
      const localeDirs = readdirSync(resolve(targetDir, '_locales'), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
      expect(localeDirs).toEqual([...LOCALES].sort())
      expect(mod.auditClipperManifest(builtManifest, target)).toEqual([])
      expect(mod.auditLocaleMessages(resolve(targetDir, '_locales'))).toEqual([])
      expect(mod.auditExtensionOutput(targetDir, target)).toEqual([])
    }
  })

  it('fails the audit on extra permissions, forbidden keys, missing locale keys or placeholder drift', async () => {
    const mod = await loadBuildModule()
    const base = readManifest('manifest.chromium.json')
    const extraPermission = mod.auditClipperManifest(
      { ...base, permissions: [...base.permissions, 'cookies'] },
      'chromium',
    ) as string[]
    expect(extraPermission.join(' ')).toContain('permissions')
    expect(extraPermission.join(' ')).toContain('cookies')
    const swappedPermission = mod.auditClipperManifest(
      { ...base, permissions: ['activeTab', 'tabs', 'scripting', 'storage'] },
      'chromium',
    ) as string[]
    expect(swappedPermission.join(' ')).toContain('tabs')
    const hostPatterns = mod.auditClipperManifest(
      { ...base, host_permissions: ['https://*/*'] },
      'chromium',
    ) as string[]
    expect(hostPatterns.join(' ')).toContain('host_permissions')
    expect((mod.auditClipperManifest({ ...base, manifest_version: 2 }, 'chromium') as string[]).join(' ')).toContain('manifest_version')
    expect((mod.auditClipperManifest({ ...base, background: { scripts: ['background.js'] } }, 'chromium') as string[]).join(' ')).toContain('service_worker')

    const temp = makeTempDir('gn-r37-locales-')
    const localesDir = resolve(temp, '_locales')
    cpSync(resolve(EXT_SRC, '_locales'), localesDir, { recursive: true })
    const enPath = resolve(localesDir, 'en/messages.json')
    const en = JSON.parse(readFileSync(enPath, 'utf8')) as Record<string, any>
    delete en.popupTitle
    writeFileSync(enPath, JSON.stringify(en), 'utf8')
    expect((mod.auditLocaleMessages(localesDir) as string[]).join(' ')).toContain('popupTitle')

    cpSync(resolve(EXT_SRC, '_locales'), localesDir, { recursive: true, force: true })
    const enDrift = JSON.parse(readFileSync(enPath, 'utf8')) as Record<string, any>
    enDrift.quoteTruncatedNotice.placeholders.max.content = '$2'
    writeFileSync(enPath, JSON.stringify(enDrift), 'utf8')
    expect((mod.auditLocaleMessages(localesDir) as string[]).join(' ')).toContain('placeholder')
  })

  it('keeps popup and background free of inline code, cookies, remote loads and persistent page access', () => {
    for (const file of ['background.js', 'clip-builder.js', 'extract.js', 'popup.js']) {
      const source = readFileSync(resolve(EXT_SRC, file), 'utf8')
      expect(() => new vm.Script(source, { filename: file }), file).not.toThrow()
      expect(source, file).not.toMatch(/\bdocument\.cookie\b|\bchrome\.cookies\b/i)
      expect(source, file).not.toMatch(/<all_urls>/)
      expect(source, file).not.toMatch(/\beval\s*\(/)
      expect(source, file).not.toMatch(/\bnew\s+Function\s*\(/)
      expect(source, file).not.toMatch(/innerHTML\s*=/)
    }
    const popupHtml = readFileSync(resolve(EXT_SRC, 'popup.html'), 'utf8')
    expect(popupHtml).not.toMatch(/<script(?![^>]*\bsrc\s*=)[^>]*>/i)
    expect(popupHtml).not.toMatch(/\son[a-z]+\s*=/i)
    expect(popupHtml).not.toMatch(/(?:src|href)\s*=\s*["']\s*(?:https?:)?\/\//i)
    expect(popupHtml).toContain('<script src="clip-builder.js"></script>')
    expect(popupHtml).toContain('<script src="popup.js"></script>')
    for (const intent of ['read', 'later', 'dossier', 'feed']) {
      expect(popupHtml).toContain(`data-intent="${intent}"`)
    }
    for (const id of ['copy-package', 'download-html', 'bridge-port', 'bridge-token', 'bridge-save', 'bridge-test', 'bridge-clear', 'attach-snapshot']) {
      expect(popupHtml).toContain(`id="${id}"`)
    }
    const extractSrc = readFileSync(resolve(EXT_SRC, 'extract.js'), 'utf8')
    expect(extractSrc).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/)
    const backgroundSrc = readFileSync(resolve(EXT_SRC, 'background.js'), 'utf8')
    expect(backgroundSrc).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/)
    expect(backgroundSrc).toContain('chrome.contextMenus.onClicked')
    expect(backgroundSrc).toContain('chrome.commands.onCommand')
    expect(backgroundSrc).toContain('chrome.windows.create')
    expect(backgroundSrc).toContain('gnPendingContext')
    const popupSrc = readFileSync(resolve(EXT_SRC, 'popup.js'), 'utf8')
    expect(popupSrc).toContain('chrome.scripting.executeScript')
    expect(popupSrc).toContain("files: ['extract.js']")
    expect(popupSrc).toContain("'http://' + B.CLIPPER_BRIDGE_HOST")
    expect(popupSrc).not.toContain('https://')
    expect(popupSrc).not.toContain('127.0.0.2')
  })
})

describe('R37 W2 · clip-builder protocol link bounds and portable fallbacks', () => {
  it('keeps extension constants aligned with the shared R37 contract', () => {
    const B = loadBuilder()
    expect([...B.CLIP_INTENTS]).toEqual([...CLIP_INTENTS])
    expect(B.CLIP_MAX_URL_LENGTH).toBe(CLIP_MAX_URL_LENGTH)
    expect(B.CLIP_TITLE_MAX_LENGTH).toBe(CLIP_TITLE_MAX_LENGTH)
    expect(B.CLIP_QUOTE_MAX_LENGTH).toBe(CLIP_QUOTE_MAX_LENGTH)
    expect(B.CLIP_MAX_FEEDS).toBe(CLIP_MAX_FEEDS)
    expect(B.CLIPPER_BRIDGE_DEFAULT_PORT).toBe(CLIPPER_BRIDGE_DEFAULT_PORT)
    expect(B.CLIPPER_BRIDGE_PORT_MIN).toBe(CLIPPER_BRIDGE_PORT_MIN)
    expect(B.CLIPPER_BRIDGE_PORT_MAX).toBe(CLIPPER_BRIDGE_PORT_MAX)
    expect(B.CLIPPER_BRIDGE_TOKEN_HEADER).toBe(CLIPPER_BRIDGE_TOKEN_HEADER)
    expect(B.CLIPPER_BRIDGE_MAX_BODY_BYTES).toBe(CLIPPER_BRIDGE_MAX_BODY_BYTES)
    expect(B.CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES).toBe(CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES)
    expect(B.sanitizeClipperBridgePort(80)).toBe(CLIPPER_BRIDGE_DEFAULT_PORT)
    expect(B.sanitizeClipperBridgePort('50000')).toBe(50000)
    expect(B.sanitizeClipperBridgePort(65536, 50000)).toBe(50000)
    expect(B.sanitizeClipperBridgePort('abc')).toBe(CLIPPER_BRIDGE_DEFAULT_PORT)
    expect(B.utf8ByteLength('a汉')).toBe(4)
  })

  it('builds a sanitized bounded glassnews://clip link accepted by the desktop parser', () => {
    const B = loadBuilder()
    const built = B.buildClipProtocolUrl({
      url: 'https://example.com/post?x=1',
      title: '  标题  <b>  ',
      quote: '  line one\nline two\twith   spaces ',
      intent: 'later',
      feed: 'https://example.com/feed.xml',
    })
    expect(built.ok).toBe(true)
    expect(built.quoteTruncated).toBe(false)
    expect(built.title).toBe('标题 b')
    expect(built.quote).toBe('line one line two with spaces')
    expect(built.url.startsWith('glassnews://clip?')).toBe(true)
    expect(built.url.length).toBeLessThanOrEqual(CLIP_MAX_URL_LENGTH)
    expect(/[\s\u0000-\u001f\u007f]/.test(built.url)).toBe(false)
    expect(parseGlassNewsDeepLink(built.url)).toEqual({
      ok: true,
      route: {
        kind: 'clip',
        url: 'https://example.com/post?x=1',
        title: '标题 b',
        quote: 'line one line two with spaces',
        intent: 'later',
        feed: 'https://example.com/feed.xml',
      },
    })
    for (const intent of CLIP_INTENTS) {
      const perIntent = B.buildClipProtocolUrl({
        url: 'https://example.com/a',
        title: 'T',
        quote: 'Q',
        intent,
        feed: intent === 'feed' ? 'https://example.com/feed.xml' : undefined,
      })
      expect(perIntent.ok, intent).toBe(true)
      expect(parseGlassNewsDeepLink(perIntent.url).ok, intent).toBe(true)
    }
  })

  it('truncates quotes to 1,200 chars, marks truncation and keeps control-free links', () => {
    const B = loadBuilder()
    const exact = B.buildClipProtocolUrl({ url: 'https://example.com/a', quote: 'q'.repeat(CLIP_QUOTE_MAX_LENGTH), intent: 'read' })
    expect(exact.ok).toBe(true)
    expect(exact.quoteTruncated).toBe(false)
    expect(exact.quote).toHaveLength(CLIP_QUOTE_MAX_LENGTH)
    const over = B.buildClipProtocolUrl({ url: 'https://example.com/a', quote: 'q'.repeat(CLIP_QUOTE_MAX_LENGTH + 50), intent: 'read' })
    expect(over.ok).toBe(true)
    expect(over.quoteTruncated).toBe(true)
    expect(over.quote).toHaveLength(CLIP_QUOTE_MAX_LENGTH)
    expect(parseGlassNewsDeepLink(over.url).ok).toBe(true)
    const dirty = B.buildClipProtocolUrl({ url: 'https://example.com/a', quote: 'one\r\ntwo\u0000three\tfour' })
    expect(dirty.ok).toBe(true)
    expect(dirty.quote).toBe('one two three four')
    expect(parseGlassNewsDeepLink(dirty.url).ok).toBe(true)
    const longTitle = B.buildClipProtocolUrl({ url: 'https://example.com/a', title: 'T'.repeat(CLIP_TITLE_MAX_LENGTH + 30), intent: 'read' })
    expect(longTitle.ok).toBe(true)
    expect(longTitle.titleTruncated).toBe(true)
    expect(longTitle.title).toHaveLength(CLIP_TITLE_MAX_LENGTH)
  })

  it('enforces the 4,096-character budget by trimming quote/title/feed and fails honestly when still too long', () => {
    const B = loadBuilder()
    const longUrl = `https://example.com/${'a'.repeat(1500)}`
    const built = B.buildClipProtocolUrl({
      url: longUrl,
      title: 'T'.repeat(200),
      quote: '摘录'.repeat(400),
      intent: 'dossier',
      feed: 'https://example.com/feed.xml',
    })
    expect(built.ok).toBe(true)
    expect(built.url.length).toBeLessThanOrEqual(CLIP_MAX_URL_LENGTH)
    expect(built.quoteTruncated).toBe(true)
    expect(built.quote.length).toBeLessThan(800)
    const parsed = parseGlassNewsDeepLink(built.url)
    expect(parsed.ok).toBe(true)
    if (parsed.ok && parsed.route.kind === 'clip') {
      expect(parsed.route.intent).toBe('dossier')
      expect(parsed.route.feed).toBe('https://example.com/feed.xml')
      expect(parsed.route.quote!.length).toBeLessThan(800)
    }

    const crowdedUrl = `https://example.com/${'a'.repeat(2020)}`
    const crowdedFeed = `https://example.com/${'f'.repeat(2020)}`
    const dropped = B.buildClipProtocolUrl({ url: crowdedUrl, intent: 'read', feed: crowdedFeed })
    expect(dropped.ok).toBe(true)
    expect(dropped.feedDropped).toBe(true)
    expect(dropped.feed).toBeUndefined()
    expect(dropped.url.length).toBeLessThanOrEqual(CLIP_MAX_URL_LENGTH)
    const droppedParsed = parseGlassNewsDeepLink(dropped.url)
    expect(droppedParsed.ok).toBe(true)
    if (droppedParsed.ok && droppedParsed.route.kind === 'clip') {
      expect(droppedParsed.route.feed).toBeUndefined()
    }

    const hugeEncoded = B.buildClipProtocolUrl({
      url: `https://example.com/${'a'.repeat(1000)}${'汉'.repeat(300)}`,
      intent: 'read',
    })
    expect(hugeEncoded.ok).toBe(false)
    expect(hugeEncoded.error).toBe('link_too_long')
  })

  it('rejects non-public URLs, unknown intents and unsafe feeds before building links', () => {
    const B = loadBuilder()
    for (const url of [
      'chrome://extensions',
      'about:blank',
      'file:///C:/secret.txt',
      'javascript:alert(1)',
      'http://localhost:3000/a',
      'http://127.0.0.1/a',
      'http://192.168.1.5/a',
      'http://10.0.0.2/a',
      'http://169.254.169.254/latest',
      'http://[::1]/a',
      'http://intranet/a',
      'http://user:pass@example.com/a',
      'http://example.com:8080/a',
    ]) {
      const result = B.buildClipProtocolUrl({ url, intent: 'read' })
      expect(result.ok, url).toBe(false)
      expect(result.error, url).toBe('invalid_url')
    }
    expect(B.buildClipProtocolUrl({ url: 'https://example.com/a', intent: 'archive' }).error).toBe('invalid_intent')
    expect(B.buildClipProtocolUrl({ url: 'https://example.com/a', intent: 'read', feed: 'http://127.0.0.1/feed.xml' }).error).toBe('invalid_feed')
    expect(B.buildClipProtocolUrl({ url: 'https://example.com/a', feed: 'file:///etc/passwd' }).error).toBe('invalid_feed')
  })

  it('builds bounded loopback bridge payloads with dedupe, sanitization and snapshot limits', () => {
    const B = loadBuilder()
    const built = B.buildBridgeClipPayload({
      url: 'https://example.com/a',
      title: '  My title ',
      quote: 'q'.repeat(CLIP_QUOTE_MAX_LENGTH + 100),
      intent: 'dossier',
      feeds: ['https://example.com/feed.xml', 'https://example.com/feed.xml', 'https://example.com/atom.xml'],
      snapshotHtml: '<article><h1>Clean</h1><p>Body</p></article>',
    })
    expect(built.ok).toBe(true)
    expect(built.quoteTruncated).toBe(true)
    expect(built.payload).toMatchObject({
      url: 'https://example.com/a',
      title: 'My title',
      intent: 'dossier',
      feeds: ['https://example.com/feed.xml', 'https://example.com/atom.xml'],
      snapshotHtml: '<article><h1>Clean</h1><p>Body</p></article>',
    })
    expect(built.payload.quote).toHaveLength(CLIP_QUOTE_MAX_LENGTH)
    expect(built.payload).not.toHaveProperty('author')
    expect(B.buildBridgeClipPayload({ url: 'http://127.0.0.1/a' }).ok).toBe(false)
    expect(B.buildBridgeClipPayload({ url: 'https://example.com/a', intent: 'bad' }).error).toBe('invalid_intent')
    expect(B.buildBridgeClipPayload({ url: 'https://example.com/a', feeds: ['http://10.0.0.1/rss'] }).error).toBe('invalid_feed')
    expect(B.buildBridgeClipPayload({ url: 'https://example.com/a', feeds: 'not-array' }).error).toBe('invalid_feeds')
    expect(
      B.buildBridgeClipPayload({
        url: 'https://example.com/a',
        feeds: Array.from({ length: 11 }, (_, index) => `https://example.com/f${index}.xml`),
      }).error,
    ).toBe('too_many_feeds')
    expect(
      B.buildBridgeClipPayload({
        url: 'https://example.com/a',
        snapshotHtml: 'x'.repeat(CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES + 1),
      }).error,
    ).toBe('snapshot_too_large')
    expect(B.buildBridgeClipPayload({ url: 'https://example.com/a', snapshotHtml: '<p>\u0000</p>' }).error).toBe('invalid_snapshot')
    expect(B.buildBridgeClipPayload({ url: 'https://example.com/a', snapshotHtml: '<script>alert(1)</script>' }).error).toBe('unsafe_snapshot')
  })

  it('builds a localized portable clip package and an escaped offline clean HTML with safe file names', () => {
    const B = loadBuilder()
    const pkg = B.buildPortableClipPackage(
      {
        url: 'https://example.com/a',
        title: 'Title',
        quote: 'Quote line',
        author: 'Jane',
        publishedAt: '2026-12-01T00:00:00.000Z',
        feeds: ['https://example.com/feed.xml', 'http://127.0.0.1/bad.xml'],
      },
      { heading: 'H', title: 'Ti', url: 'U', author: 'A', publishedAt: 'P', quote: 'Q', feeds: 'F' },
    )
    expect(pkg.ok).toBe(true)
    expect(pkg.text).toContain('H')
    expect(pkg.text).toContain('Ti: Title')
    expect(pkg.text).toContain('U: https://example.com/a')
    expect(pkg.text).toContain('A: Jane')
    expect(pkg.text).toContain('P: 2026-12-01T00:00:00.000Z')
    expect(pkg.text).toContain('- https://example.com/feed.xml')
    expect(pkg.text).not.toContain('127.0.0.1')
    expect(pkg.text).toContain('> Quote line')
    expect(pkg.quoteTruncated).toBe(false)
    expect(B.buildPortableClipPackage({ url: 'http://127.0.0.1/a' }).ok).toBe(false)

    const offline = B.buildOfflineHtml({
      url: 'https://example.com/post',
      title: 'A & B <Title>',
      quote: 'Quote <b>safe</b> & more',
      author: 'Jane',
      publishedAt: '2026-12-01T00:00:00.000Z',
      bodyHtml: '<article><p>Clean body</p></article>',
      lang: 'en',
    })
    expect(offline.ok).toBe(true)
    expect(offline.html.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(offline.html).toContain('Content-Security-Policy')
    expect(offline.html).toContain('glassnews-source-url')
    expect(offline.html).toContain('A &amp; B Title')
    expect(offline.html).toContain('Quote &lt;b&gt;safe&lt;/b&gt; &amp; more')
    expect(offline.html).toContain('<p>Clean body</p>')
    expect(offline.html).toContain('lang="en"')
    expect(offline.html).not.toMatch(/<script\b/i)
    expect(offline.html).not.toMatch(/\son[a-z]+\s*=/i)
    expect(offline.fileName.startsWith('glassnews-clip-')).toBe(true)
    expect(offline.fileName.endsWith('.html')).toBe(true)
    expect(offline.fileName).not.toMatch(/[\\/:*?"<>|]/)
    expect(offline.fileName.length).toBeLessThanOrEqual(100)
    expect(B.buildOfflineHtml({ url: 'https://example.com/a', bodyHtml: '<script>alert(1)</script>' }).ok).toBe(false)
    expect(B.buildOfflineHtml({ url: 'https://example.com/a', bodyHtml: '<p onclick="x()">a</p>' }).ok).toBe(false)
    expect(B.buildOfflineHtml({ url: 'http://127.0.0.1/a' }).ok).toBe(false)
    const fileName = B.buildOfflineHtmlFileName('a/b\\c:d*e?f"g<h>i|j', 'https://example.com/a')
    expect(fileName).not.toMatch(/[\\/:*?"<>|]/)
    expect(fileName.endsWith('.html')).toBe(true)
  })
})

describe('R37 W2 · page extraction, metadata honesty and clean snapshot stripping', () => {
  const pageHtml = `<!doctype html><html><head>
    <title>  Research   Note  </title>
    <meta name="author" content="  Jane   Doe ">
    <meta property="article:published_time" content="2026-12-01T08:00:00+08:00">
    <link rel="alternate" type="application/rss+xml" title="Main Feed" href="/feed.xml">
    <link rel="alternate" type="application/atom+xml" href="https://example.com/atom.xml">
    <link rel="alternate" type="application/rss+xml" href="https://example.com/feed.xml">
    <link rel="alternate" type="application/json" href="https://example.com/app.json">
    <link rel="alternate" type="application/rss+xml" href="http://127.0.0.1/private.xml">
    <link rel="alternate" type="application/rss+xml" title="Second Feed" href="https://example.org/second.xml">
    <link rel="alternate" type="application/rss+xml" title="Second Feed" href="https://example.org/second.xml">
  </head><body><article>
    <h1>Headline</h1>
    <p>Hello <script>alert('x')</script><span onclick="evil()">world</span> <b style="color:red">bold</b></p>
    <form action="/submit"><input value="secret"><p>Form text survives</p></form>
    <svg><text>svg hidden</text></svg>
    <iframe src="https://evil.example/embed"></iframe>
    <style>.x{color:red}</style>
    <img src="https://example.com/pic.jpg" width="640" height="480" onerror="evil()" alt="Pic">
    <img src="https://example.com/pixel.gif" width="1" height="1" alt="tracker">
    <img src="https://example.com/beacon.png" style="width:1px;height:1px" alt="tracker2">
    <a href="javascript:alert(1)" onclick="x()">bad link</a>
    <a href="/next">next</a>
    <time datetime="2026-12-01T08:00:00+08:00">Dec 1</time>
  </article></body></html>`

  it('extracts a public page with normalized title, quote, author, explicit date and public RSS feeds', () => {
    const E = loadExtractor()
    const { document } = parseHTML(pageHtml)
    const result = E.extractPage(document, {
      url: 'https://example.com/posts/1',
      selectionText: '  selected\n sentence\twith control\u0000 ',
    })
    expect(result.supported).toBe(true)
    expect(result.url).toBe('https://example.com/posts/1')
    expect(result.title).toBe('Research Note')
    expect(result.quote).toBe('selected sentence with control')
    expect(result.quoteTruncated).toBe(false)
    expect(result.author).toBe('Jane Doe')
    expect(result.publishedAt).toBe('2026-12-01T00:00:00.000Z')
    expect(result.feeds).toEqual([
      { url: 'https://example.com/feed.xml', title: 'Main Feed', type: 'application/rss+xml' },
      { url: 'https://example.com/atom.xml', title: 'https://example.com/atom.xml', type: 'application/atom+xml' },
      { url: 'https://example.org/second.xml', title: 'Second Feed', type: 'application/rss+xml' },
    ])
    expect(result).not.toHaveProperty('snapshotHtml')
  })

  it('honestly omits author/publication time when absent or invalid and never fabricates dates', () => {
    const E = loadExtractor()
    const { document: bare } = parseHTML('<!doctype html><html><head><title>Bare</title></head><body><p>Body</p></body></html>')
    const bareResult = E.extractPage(bare, { url: 'https://example.com/bare' })
    expect(bareResult.supported).toBe(true)
    expect(bareResult).not.toHaveProperty('author')
    expect(bareResult).not.toHaveProperty('publishedAt')
    expect(bareResult.feeds).toEqual([])

    const { document: invalid } = parseHTML(
      '<!doctype html><html><head><title>T</title><meta property="article:published_time" content="2026-02-31"></head><body></body></html>',
    )
    expect(E.extractPage(invalid, { url: 'https://example.com/a' })).not.toHaveProperty('publishedAt')

    const { document: relativeDate } = parseHTML(
      '<!doctype html><html><head><title>T</title><meta name="date" content="2026-12-01"></head><body></body></html>',
    )
    expect(E.extractPage(relativeDate, { url: 'https://example.com/a' }).publishedAt).toBe('2026-12-01T00:00:00.000Z')

    expect(E.normalizeExplicitDate('yesterday')).toBeUndefined()
    expect(E.normalizeExplicitDate('2026-13-01')).toBeUndefined()
    expect(E.normalizeExplicitDate('2026-12-01T25:00')).toBeUndefined()
    expect(E.normalizeExplicitDate('2026-12-01T08:00:00+08:00')).toBe('2026-12-01T00:00:00.000Z')
    expect(E.normalizeExplicitDate('')).toBeUndefined()
  })

  it('builds a clean snapshot stripping scripts, forms, styles, frames, svg, event handlers and tracking pixels', () => {
    const E = loadExtractor()
    const { document } = parseHTML(pageHtml)
    const snap = E.buildCleanSnapshot(document, { url: 'https://example.com/posts/1', title: 'Research Note' })
    expect(snap.truncated).toBe(false)
    expect(snap.byteLength).toBeLessThanOrEqual(CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES)
    expect(snap.html).toContain('Hello')
    expect(snap.html).toContain('world')
    expect(snap.html).toContain('bold')
    expect(snap.html).toContain('Form text survives')
    expect(snap.html).toContain('next')
    expect(snap.html).toContain('pic.jpg')
    expect(snap.html).toContain('alt="Pic"')
    expect(snap.html).toContain('href="https://example.com/next"')
    expect(snap.html).not.toMatch(/<script/i)
    expect(snap.html).not.toMatch(/<style/i)
    expect(snap.html).not.toMatch(/<iframe/i)
    expect(snap.html).not.toMatch(/<form/i)
    expect(snap.html).not.toMatch(/<input/i)
    expect(snap.html).not.toMatch(/<svg/i)
    expect(snap.html).not.toMatch(/\son[a-z]+\s*=/i)
    expect(snap.html).not.toMatch(/javascript:/i)
    expect(snap.html).not.toContain('pixel.gif')
    expect(snap.html).not.toContain('beacon.png')
    expect(snap.html).not.toContain('svg hidden')
    expect(snap.html).not.toContain('alert(')

    const noImages = E.buildCleanSnapshot(document, {
      url: 'https://example.com/posts/1',
      title: 'Research Note',
      includeImages: false,
    })
    expect(noImages.html).not.toContain('pic.jpg')
    expect(noImages.html).toContain('world')

    const plain = E.buildCleanSnapshot(document, { url: 'https://example.com/posts/1' })
    expect(plain.html.length).toBeGreaterThan(0)

    const { document: noHeading } = parseHTML('<!doctype html><html><body><article><p>Only body text</p></article></body></html>')
    const noHeadingSnap = E.buildCleanSnapshot(noHeading, { url: 'https://example.com/x', title: 'Injected Title' })
    expect(noHeadingSnap.html).toContain('<h1>Injected Title</h1>')
  })

  it('caps oversized snapshots at the byte limit and marks truncation without breaking markup', () => {
    const E = loadExtractor()
    const huge = `<!doctype html><html><body><article><p>${'A'.repeat(2 * 1024 * 1024)}</p></article></body></html>`
    const { document } = parseHTML(huge)
    const snap = E.buildCleanSnapshot(document, { url: 'https://example.com/huge' })
    expect(snap.truncated).toBe(true)
    expect(snap.byteLength).toBeLessThanOrEqual(CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES)
    expect(snap.html).toContain('AAAA')
    expect(snap.html.endsWith('</article>') || !snap.html.includes('<article')).toBe(true)

    const many = `<!doctype html><html><body><article>${'<p>Paragraph body text here.</p>'.repeat(200)}</article></body></html>`
    const { document: manyDoc } = parseHTML(many)
    const limited = E.buildCleanSnapshot(manyDoc, { url: 'https://example.com/many', maxBytes: 512 })
    expect(limited.truncated).toBe(true)
    expect(limited.byteLength).toBeLessThanOrEqual(512)
    expect(limited.html).toContain('<p>')

    const { document: tinyDoc } = parseHTML(pageHtml)
    const extracted = E.extractPage(tinyDoc, { url: 'https://example.com/posts/1', includeSnapshot: true, maxBytes: 300 })
    expect(typeof extracted.snapshotHtml).toBe('string')
    expect(extracted.snapshotTruncated).toBe(true)
    expect(extracted.snapshotBytes).toBeLessThanOrEqual(300)
  })

  it('reports unsupported pages honestly and trims selection quotes at 1,200 chars', () => {
    const E = loadExtractor()
    const { document } = parseHTML('<!doctype html><html><head><title>Unsupported</title></head><body><p>x</p></body></html>')
    for (const url of [
      'chrome://extensions',
      'chrome-extension://abcdefghijklmnop/popup.html',
      'about:blank',
      'file:///C:/secret.txt',
      'javascript:alert(1)',
      'http://localhost:3000/a',
      'http://127.0.0.1/a',
      'http://192.168.1.5/a',
      'http://10.0.0.2/a',
      'http://172.16.0.1/a',
      'http://169.254.169.254/latest',
      'http://[::1]/a',
      'http://intranet/a',
      'http://user:pass@example.com/a',
      'http://example.com:8080/a',
    ]) {
      const result = E.extractPage(document, { url })
      expect(result.supported, url).toBe(false)
      expect(typeof result.reason, url).toBe('string')
      expect(result, url).not.toHaveProperty('snapshotHtml')
    }
    expect(E.extractPage(document, { url: 'chrome://extensions' }).reason).toBe('unsupported_scheme')
    expect(E.extractPage(document, { url: 'file:///C:/secret.txt' }).reason).toBe('unsupported_scheme')
    expect(E.extractPage(document, { url: 'about:blank' }).reason).toBe('unsupported_scheme')
    expect(E.extractPage(document, { url: 'http://localhost/a' }).reason).toBe('private_host')
    expect(E.extractPage(document, { url: 'http://localhost:3000/a' }).supported).toBe(false)
    expect(E.extractPage(document, { url: 'http://192.168.1.5/a' }).reason).toBe('private_host')

    const quote = E.extractSelectionQuote(document, 'x'.repeat(CLIP_QUOTE_MAX_LENGTH + 20))
    expect(quote.truncated).toBe(true)
    expect(quote.text).toHaveLength(CLIP_QUOTE_MAX_LENGTH)
    const fromSelection = E.extractSelectionQuote({ getSelection: () => ({ toString: () => '  picked\n quote  ' }) })
    expect(fromSelection).toEqual({ text: 'picked quote', truncated: false })
    expect(E.extractSelectionQuote(document, '')).toEqual({ text: '', truncated: false })
  })
})
