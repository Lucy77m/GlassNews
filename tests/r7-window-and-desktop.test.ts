import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

let currentTempDir = ''

vi.mock('electron', () => ({
  app: {
    getPath: () => currentTempDir,
  },
  screen: {
    getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }],
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
  },
}))

import { createFileLogger, redactSensitiveText } from '../electron/logger'
import {
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  resolveSafeWindowState,
} from '../electron/window-state'

const ROOT_DIR = resolve(__dirname, '..')

describe('R7 Wave 6: window state, rotating redacted logger & Windows packaging config', () => {
  const dirsToCleanup: string[] = []

  afterEach(() => {
    while (dirsToCleanup.length > 0) {
      const dir = dirsToCleanup.pop()
      if (dir) {
        try {
          rmSync(dir, { recursive: true, force: true })
        } catch {
          // Ignore Windows handle timing
        }
      }
    }
  })

  it('restores valid saved window geometry and clamps below minimum dimensions', () => {
    const primary = { workArea: { x: 0, y: 0, width: 1920, height: 1080 } }

    const valid = resolveSafeWindowState(
      { x: 120, y: 80, width: 1360, height: 860, isMaximized: false },
      [primary],
      primary,
    )
    expect(valid).toEqual({ x: 120, y: 80, width: 1360, height: 860, isMaximized: false })

    const tooSmall = resolveSafeWindowState(
      { x: 100, y: 100, width: 640, height: 480, isMaximized: true },
      [primary],
      primary,
    )
    expect(tooSmall.width).toBe(MIN_WINDOW_WIDTH)
    expect(tooSmall.height).toBe(MIN_WINDOW_HEIGHT)
    expect(tooSmall.isMaximized).toBe(true)
  })

  it('falls back to primary centered bounds when saved display is unplugged/off-screen', () => {
    const primary = { workArea: { x: 0, y: 0, width: 1920, height: 1080 } }

    const offscreen = resolveSafeWindowState(
      { x: 3200, y: 200, width: 1400, height: 900, isMaximized: false },
      [primary],
      primary,
    )
    expect(offscreen.width).toBe(1400)
    expect(offscreen.height).toBe(900)
    expect(offscreen.x).toBe(Math.round((1920 - 1400) / 2))
    expect(offscreen.y).toBe(Math.round((1080 - 900) / 2))

    const empty = resolveSafeWindowState(null, [primary], primary)
    expect(empty.width).toBe(DEFAULT_WINDOW_WIDTH)
    expect(empty.height).toBe(DEFAULT_WINDOW_HEIGHT)

    // Secondary display larger than primary should clamp against secondary workArea, not primary
    const largeSecondary = { workArea: { x: 1920, y: 0, width: 2560, height: 1440 } }
    const onLargeSecondary = resolveSafeWindowState(
      { x: 2000, y: 100, width: 2200, height: 1200, isMaximized: false },
      [primary, largeSecondary],
      primary,
    )
    expect(onLargeSecondary).toEqual({ x: 2000, y: 100, width: 2200, height: 1200, isMaximized: false })
  })

  it('redacts sensitive tokens and rotates main.log beyond threshold', () => {
    const redacted = redactSensitiveText(
      'Authorization: Bearer secret_token_abcdef12345 sk-live123456789 ghp_abcdefgh12345678 github_pat_1234567890_abcdef',
    )
    expect(redacted).not.toContain('secret_token_abcdef12345')
    expect(redacted).not.toContain('sk-live123456789')
    expect(redacted).not.toContain('ghp_abcdefgh12345678')
    expect(redacted).not.toContain('github_pat_1234567890_abcdef')

    const redactedExtra = redactSensitiveText(
      'x-goog-api-key: AIzaSyD1234567890abcdefghijk\nCookie: sid=verysecretcookie\nSet-Cookie: auth=topsecret',
    )
    expect(redactedExtra).not.toContain('AIzaSyD1234567890abcdefghijk')
    expect(redactedExtra).not.toContain('verysecretcookie')
    expect(redactedExtra).not.toContain('topsecret')

    const dir = mkdtempSync(join(tmpdir(), 'glassnews-r7-logger-'))
    dirsToCleanup.push(dir)
    currentTempDir = dir
    const logPath = join(dir, 'logs', 'main.log')
    const logger = createFileLogger({ logFilePath: logPath, maxBytes: 120, maxBackups: 2 })

    logger.info('line-1 ' + 'a'.repeat(80))
    logger.info('line-2 ' + 'b'.repeat(80))
    logger.info('line-3 ' + 'c'.repeat(80))

    expect(existsSync(logPath)).toBe(true)
    expect(existsSync(`${logPath}.1`)).toBe(true)
    const content = readFileSync(logPath, 'utf8')
    expect(content).toContain('line-3')
  })

  it('locks Windows NSIS + Portable packaging configuration in electron-builder.yml and package.json', () => {
    const builderYml = readFileSync(join(ROOT_DIR, 'electron-builder.yml'), 'utf8')
    expect(builderYml).toContain('appId: com.glassnews.app')
    expect(builderYml).toContain('productName: GlassNews')
    expect(builderYml).toContain('asar: true')
    expect(builderYml).toContain('output: release')
    expect(builderYml).toContain('build/icon.ico')
    expect(builderYml).toContain('build/icon.png')
    expect(builderYml).toContain('verifyUpdateCodeSignature: false')
    expect(builderYml).toContain('oneClick: false')
    expect(builderYml).toContain('perMachine: false')
    expect(builderYml).toContain('allowElevation: false')
    expect(builderYml).toContain('deleteAppDataOnUninstall: false')
    expect(builderYml).toContain('target: nsis')
    expect(builderYml).toContain('target: portable')

    const pkg = JSON.parse(readFileSync(join(ROOT_DIR, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>
    }
    expect(pkg.scripts?.['package:win:dir']).toBe('pnpm build && electron-builder --win --dir')
    expect(pkg.scripts?.['package:win']).toBe('pnpm build && electron-builder --win nsis portable --publish never')
  })
})
