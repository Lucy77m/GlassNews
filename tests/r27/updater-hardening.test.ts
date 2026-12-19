import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '0.1.1',
  },
  shell: { openExternal: vi.fn(async () => undefined) },
}))

vi.mock('electron-updater', () => ({
  default: { autoUpdater: null },
}))

import { resolveReleaseConfig } from '../../electron/release-config'
import { createUpdaterService, type AutoUpdaterLike } from '../../electron/updater-service'

class HardeningFakeUpdater extends EventEmitter {
  autoDownload = true
  autoInstallOnAppQuit = true
  allowDowngrade = true
  allowPrerelease = true
  forceDevUpdateConfig = false
  feedConfig: unknown = null
  setFeedURL(config: unknown) { this.feedConfig = config }
  async checkForUpdates() { return null }
  async downloadUpdate() { return [] }
  quitAndInstall() {}
}

describe('R27 U-01 · updater hardening (signature verification remains WARN_NOT_MET)', () => {
  it('forces autoDownload, autoInstallOnAppQuit and allowDowngrade off on every platform', async () => {
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      const fake = new HardeningFakeUpdater()
      const service = createUpdaterService({
        platform,
        emitState: () => {},
        prepareForInstall: () => {},
        autoUpdater: fake as unknown as AutoUpdaterLike,
        env: platform === 'linux'
          ? { GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates' }
          : { GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates' },
        isPackaged: true,
        currentVersion: '0.1.1',
      })
      await service.checkForUpdates()
      expect(fake.autoDownload, platform).toBe(false)
      expect(fake.autoInstallOnAppQuit, platform).toBe(false)
      expect(fake.allowDowngrade, platform).toBe(false)
      service.dispose()
    }
  })

  it('allows only the loopback update override or the Lucy77m/GlassNews GitHub channel', () => {
    expect(resolveReleaseConfig({})).toMatchObject({
      configured: true,
      provider: 'github',
      owner: 'Lucy77m',
      repo: 'GlassNews',
    })
    expect(resolveReleaseConfig({}, true)).toMatchObject({
      configured: true,
      provider: 'github',
      owner: 'Lucy77m',
      repo: 'GlassNews',
    })
    expect(resolveReleaseConfig({ GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates' }, true))
      .toMatchObject({ configured: true, provider: 'generic', feedUrl: 'http://127.0.0.1:43123/updates' })
    expect(resolveReleaseConfig({ GLASSNEWS_UPDATE_FEED_URL: 'https://evil.example.com/updates' }, true))
      .toMatchObject({ provider: 'github', owner: 'Lucy77m', repo: 'GlassNews' })
    expect(resolveReleaseConfig({ GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1' }, true))
      .toMatchObject({ configured: false, provider: 'none' })
  })

  it('does not report a rejected checksum as downloaded or invoke installation', async () => {
    const fake = new HardeningFakeUpdater()
    const install = vi.spyOn(fake, 'quitAndInstall')
    const download = vi.spyOn(fake, 'downloadUpdate').mockRejectedValue(
      Object.assign(new Error('sha512 checksum mismatch'), { code: 'ERR_CHECKSUM_MISMATCH' }),
    )
    const states: string[] = []
    const service = createUpdaterService({
      platform: 'win32',
      isPackaged: true,
      currentVersion: '0.1.1',
      env: { GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates' },
      autoUpdater: fake as unknown as AutoUpdaterLike,
      emitState: (state) => states.push(state.status),
      prepareForInstall: () => {},
    })
    try {
      await service.checkForUpdates()
      fake.emit('update-available', { version: '0.2.0' })
      expect(download).not.toHaveBeenCalled()
      expect(await service.downloadUpdate()).toMatchObject({
        status: 'error', message: expect.stringContaining('checksum mismatch'),
      })
      expect(download).toHaveBeenCalledTimes(1)
      expect(states).not.toContain('downloaded')
      expect(install).not.toHaveBeenCalled()
    } finally {
      service.dispose()
    }
  })

  it('never enables automatic installs or downgrades in updater-service', () => {
    const source = readFileSync(resolve(__dirname, '..', '..', 'electron', 'updater-service.ts'), 'utf8')
    expect(source).toContain('autoUpdater.autoDownload = false')
    expect(source).toContain('autoUpdater.autoInstallOnAppQuit = false')
    expect(source).toContain('autoUpdater.allowDowngrade = false')
    expect(source).not.toMatch(/autoDownload\s*=\s*true/)
    expect(source).not.toMatch(/autoInstallOnAppQuit\s*=\s*true/)
    expect(source).not.toMatch(/allowDowngrade\s*=\s*true/)
    expect(source).not.toMatch(/verifyUpdateCodeSignature/)
  })
})
