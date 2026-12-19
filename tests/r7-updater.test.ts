import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getVersion: () => '0.1.0',
  },
  shell: {
    openExternal: vi.fn(async () => undefined),
  },
}))

vi.mock('electron-updater', () => ({
  default: {
    autoUpdater: null,
  },
}))

import { shell } from 'electron'
import { isPortableBuild, resolveReleaseConfig } from '../electron/release-config'
import {
  applyUpdaterProxyConfig,
  createUpdaterService,
  type AppUpdaterState,
  type AutoUpdaterLike,
} from '../electron/updater-service'

class FakeAutoUpdater extends EventEmitter {
  autoDownload = true
  autoInstallOnAppQuit = false
  allowDowngrade = true
  allowPrerelease = false
  forceDevUpdateConfig = false
  feedConfig: unknown = null
  checkCount = 0
  downloadCount = 0
  quitAndInstallArgs: unknown[] | null = null
  shouldFailCheck = false
  netSession = {
    setProxy: vi.fn(async () => undefined),
    closeAllConnections: vi.fn(async () => undefined),
  }

  setFeedURL(config: unknown) {
    this.feedConfig = config
  }

  async checkForUpdates() {
    this.checkCount += 1
    this.emit('checking-for-update')
    if (this.shouldFailCheck) {
      throw new Error('ECONNREFUSED')
    }
    return null
  }

  async downloadUpdate() {
    this.downloadCount += 1
    return []
  }

  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean) {
    this.quitAndInstallArgs = [isSilent, isForceRunAfter]
  }
}

describe('R7 release config & updater service', () => {
  beforeEach(() => {
    vi.useRealTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('resolves GitHub channel by default, honors loopback override and explicit disable switch', () => {
    const def = resolveReleaseConfig({})
    expect(def.configured).toBe(true)
    expect(def.provider).toBe('github')
    expect(def.owner).toBe('Lucy77m')
    expect(def.repo).toBe('GlassNews')
    expect(def.downloadPageUrl).toBe('https://github.com/Lucy77m/GlassNews/releases/latest')
    expect(def.forceDevUpdateConfig).toBe(false)

    const invalid = resolveReleaseConfig({ GLASSNEWS_UPDATE_FEED_URL: 'file:///tmp/feed' })
    expect(invalid.configured).toBe(true)
    expect(invalid.provider).toBe('github')

    const override = resolveReleaseConfig({
      GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates///',
    })
    expect(override.configured).toBe(true)
    expect(override.provider).toBe('generic')
    expect(override.feedUrl).toBe('http://127.0.0.1:43123/updates')
    expect(override.forceDevUpdateConfig).toBe(true)

    const blockedRemoteInPackaged = resolveReleaseConfig(
      { GLASSNEWS_UPDATE_FEED_URL: 'https://evil.example.com/updates' },
      true,
    )
    expect(blockedRemoteInPackaged.configured).toBe(true)
    expect(blockedRemoteInPackaged.provider).toBe('github')
    expect(blockedRemoteInPackaged.owner).toBe('Lucy77m')
    expect(blockedRemoteInPackaged.repo).toBe('GlassNews')

    const allowedLoopbackInPackaged = resolveReleaseConfig(
      { GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates' },
      true,
    )
    expect(allowedLoopbackInPackaged.configured).toBe(true)
    expect(allowedLoopbackInPackaged.provider).toBe('generic')

    const disabled = resolveReleaseConfig({ GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1' }, true)
    expect(disabled).toEqual({
      configured: false,
      provider: 'none',
      forceDevUpdateConfig: false,
    })
  })

  it('detects portable builds via PORTABLE_EXECUTABLE_DIR', () => {
    expect(isPortableBuild({})).toBe(false)
    expect(isPortableBuild({ PORTABLE_EXECUTABLE_DIR: '   ' })).toBe(false)
    expect(isPortableBuild({ PORTABLE_EXECUTABLE_DIR: 'D:\\Portable\\GlassNews' })).toBe(true)
  })

  it('syncs custom proxy and system proxy fallback to autoUpdater.netSession', async () => {
    const fake = new FakeAutoUpdater()
    await applyUpdaterProxyConfig('http://127.0.0.1:7890', fake as unknown as AutoUpdaterLike)
    expect(fake.netSession.setProxy).toHaveBeenCalledWith({
      mode: 'fixed_servers',
      proxyRules: 'http://127.0.0.1:7890',
      proxyBypassRules: '<local>',
    })
    expect(fake.netSession.closeAllConnections).toHaveBeenCalledTimes(1)

    await applyUpdaterProxyConfig('', fake as unknown as AutoUpdaterLike)
    expect(fake.netSession.setProxy).toHaveBeenLastCalledWith({ mode: 'system' })
  })

  it('returns friendly unconfigured message when the update channel is explicitly disabled', async () => {
    const states: AppUpdaterState[] = []
    const service = createUpdaterService({
      emitState: (s) => states.push(s),
      prepareForInstall: () => {},
      env: { GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1' },
      isPackaged: true,
      currentVersion: '0.1.0',
    })

    expect(service.getState().status).toBe('unconfigured')
    expect(service.getState().message).toContain('更新通道已关闭')
    expect(service.getState().message).toContain('GLASSNEWS_DISABLE_UPDATE_CHANNEL')

    const afterCheck = await service.checkForUpdates()
    expect(afterCheck.status).toBe('unconfigured')
    expect(afterCheck.message).toContain('更新通道已关闭')
    service.dispose()
  })

  it('binds provider github in ensureUpdaterBound and opens the GitHub releases page', async () => {
    const fake = new FakeAutoUpdater()
    const openExternal = shell.openExternal as unknown as ReturnType<typeof vi.fn>
    openExternal.mockClear()

    const service = createUpdaterService({
      platform: 'win32',
      emitState: () => {},
      prepareForInstall: () => {},
      autoUpdater: fake as unknown as AutoUpdaterLike,
      env: {},
      isPackaged: true,
      currentVersion: '0.1.0',
    })

    await service.checkForUpdates()
    expect(fake.feedConfig).toEqual({
      provider: 'github',
      owner: 'Lucy77m',
      repo: 'GlassNews',
      releaseType: 'release',
    })
    expect(service.getState().downloadUrl).toBe('https://github.com/Lucy77m/GlassNews/releases/latest')

    expect(await service.openDownloadPage()).toBe(true)
    expect(openExternal).toHaveBeenCalledWith('https://github.com/Lucy77m/GlassNews/releases/latest')
    service.dispose()
  })

  it('checks official Linux release metadata only on demand, refusing Windows assets', async () => {
    vi.useFakeTimers()
    const fake = new FakeAutoUpdater()
    const prepare = vi.fn()
    const linuxReleaseFetch = vi.fn(async () => Response.json([{
      draft: false, prerelease: false, tag_name: 'v0.2.0', assets: [{
        name: 'GlassNews-Setup-0.2.0-x64.exe',
        browser_download_url: 'https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-Setup-0.2.0-x64.exe',
        size: 120_000_000, state: 'uploaded',
      }],
    }]))
    const service = createUpdaterService({
      platform: 'linux', isPackaged: true, arch: 'x64',
      env: { GLASSNEWS_UPDATE_FEED_URL: 'https://example.org/not-allowed' },
      emitState: vi.fn(), prepareForInstall: prepare, linuxReleaseFetch,
      autoUpdater: fake as unknown as AutoUpdaterLike,
    })
    expect(service.getState()).toMatchObject({
      status: 'idle', configured: true, manualOnly: true, downloadUrl: undefined,
    })
    service.scheduleStartupCheck({ autoCheckOnStartup: true, includePrerelease: true })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(linuxReleaseFetch).not.toHaveBeenCalled()
    expect((await service.checkForUpdates()).message).toContain('没有适用于当前安装方式')
    expect(linuxReleaseFetch).toHaveBeenCalledTimes(1)
    expect((await service.downloadUpdate()).status).toBe('not-available')
    expect(await service.installUpdate()).toBe(false)
    expect(fake.feedConfig).toBeNull()
    expect(fake.checkCount).toBe(0)
    expect(fake.downloadCount).toBe(0)
    expect(prepare).not.toHaveBeenCalled()
    expect(await service.openDownloadPage()).toBe(false)
    expect(service.getState().downloadUrl).toBeUndefined()
    service.dispose()
  })

  it('permits Linux loopback discovery without allowing in-place updates', async () => {
    const fake = new FakeAutoUpdater()
    const service = createUpdaterService({
      platform: 'linux', isPackaged: true,
      env: { GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates' },
      emitState: vi.fn(), prepareForInstall: vi.fn(),
      autoUpdater: fake as unknown as AutoUpdaterLike,
    })
    await service.checkForUpdates()
    expect(fake.feedConfig).toEqual({ provider: 'generic', url: 'http://127.0.0.1:43123/updates' })
    expect(fake.checkCount).toBe(1)
    fake.emit('update-available', { version: '9.9.9' })
    expect(service.getState()).toMatchObject({ status: 'available', latestVersion: '9.9.9' })
    await service.downloadUpdate()
    expect(fake.downloadCount).toBe(0)
    expect(fake.autoInstallOnAppQuit).toBe(false)
    fake.emit('update-downloaded', { version: '9.9.9' })
    expect(await service.installUpdate()).toBe(false)
    expect(fake.quitAndInstallArgs).toBeNull()
    service.dispose()
  })

  it('coalesces checks, identifies a portable Linux release and clears a stale link on failure', async () => {
    const url = 'https://github.com/Lucy77m/GlassNews/releases'
    const name = 'GlassNews-0.2.0-x86_64.AppImage'
    const prepareForInstall = vi.fn()
    const fetchImpl = vi.fn(async () => Response.json([{
      tag_name: 'v0.2.0', draft: false, prerelease: false,
      assets: [{ name, browser_download_url: url + '/download/v0.2.0/' + name, state: 'uploaded', size: 1000 }],
    }]))
    const service = createUpdaterService({
      platform: 'linux', arch: 'x64', isPackaged: true, currentVersion: '0.1.0',
      env: { APPIMAGE: '/tmp/path with spaces/GlassNews.AppImage', APPDIR: '/tmp/.mount_GlassNews' },
      execPath: '/tmp/.mount_GlassNews/glassnews',
      linuxReleaseFetch: fetchImpl, prepareForInstall, emitState: vi.fn(),
    })
    expect(service.getState().portable).toBe(true)
    const [result, sameResult] = await Promise.all([service.checkForUpdates(), service.checkForUpdates()])
    expect(sameResult).toEqual(result)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ status: 'available', latestVersion: '0.2.0', downloadUrl: url + '/tag/v0.2.0' })
    expect(await service.installUpdate()).toBe(false)
    expect(await service.downloadUpdate()).toEqual(result)
    expect(prepareForInstall).not.toHaveBeenCalled()
    expect(await service.openDownloadPage()).toBe(true)
    expect(shell.openExternal).toHaveBeenLastCalledWith(url + '/tag/v0.2.0')
    fetchImpl.mockRejectedValueOnce(Error('network unavailable'))
    expect(await service.checkForUpdates()).toMatchObject({ status: 'error', latestVersion: undefined, downloadUrl: undefined })
    expect(await service.openDownloadPage()).toBe(false)
    service.dispose()
  })

  it('does not query any release on unsupported Linux architecture or with the channel disabled', async () => {
    const fetchImpl = vi.fn()
    for (const [arch, env] of [
      ['arm64', {}], ['x64', { GLASSNEWS_DISABLE_UPDATE_CHANNEL: '1' }],
    ] as const) {
      const service = createUpdaterService({
        platform: 'linux', isPackaged: true, arch, env,
        linuxReleaseFetch: fetchImpl, emitState: vi.fn(), prepareForInstall: vi.fn(),
      })
      expect(await service.checkForUpdates()).toMatchObject({ status: 'unconfigured', configured: false })
      expect(await service.openDownloadPage()).toBe(false)
      service.dispose()
    }
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('keeps dev mode parked without calling GitHub API in unpackaged runs', async () => {
    const fake = new FakeAutoUpdater()
    const service = createUpdaterService({
      emitState: () => {},
      prepareForInstall: () => {},
      autoUpdater: fake as unknown as AutoUpdaterLike,
      env: {},
      isPackaged: false,
      currentVersion: '0.1.0',
    })

    expect(service.getState().status).toBe('dev')
    expect(service.getState().configured).toBe(true)
    const checked = await service.checkForUpdates()
    expect(checked.status).toBe('dev')
    expect(fake.checkCount).toBe(0)
    expect(fake.feedConfig).toBeNull()
    service.dispose()
  })

  it('blocks in-place download and install on portable builds while allowing version checks', async () => {
    const fake = new FakeAutoUpdater()
    const service = createUpdaterService({
      platform: 'win32',
      emitState: () => {},
      prepareForInstall: () => {},
      autoUpdater: fake as unknown as AutoUpdaterLike,
      env: {
        GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates',
        PORTABLE_EXECUTABLE_DIR: 'D:\\Portable\\GlassNews',
      },
      isPackaged: true,
      currentVersion: '0.1.0',
    })

    expect(service.getState().portable).toBe(true)
    expect(service.getState().status).toBe('portable')

    await service.checkForUpdates()
    fake.emit('update-available', { version: '0.2.0', releaseDate: '2026-12-14' })
    expect(service.getState().status).toBe('available')
    expect(service.getState().latestVersion).toBe('0.2.0')

    const dlState = await service.downloadUpdate()
    expect(dlState.status).toBe('portable')
    expect(fake.downloadCount).toBe(0)
    expect(await service.installUpdate()).toBe(false)
    service.dispose()
  })

  it('runs full check -> available -> download -> downloaded -> install lifecycle with prepareForInstall', async () => {
    const fake = new FakeAutoUpdater()
    const events: string[] = []
    const states: AppUpdaterState[] = []

    const service = createUpdaterService({
      platform: 'win32',
      emitState: (s) => states.push(s),
      prepareForInstall: () => {
        events.push('prepareForInstall')
      },
      autoUpdater: fake as unknown as AutoUpdaterLike,
      env: {
        GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates',
      },
      isPackaged: false,
      currentVersion: '0.1.0',
    })

    const origQuit = fake.quitAndInstall.bind(fake)
    fake.quitAndInstall = (isSilent?: boolean, isForceRunAfter?: boolean) => {
      events.push('quitAndInstall')
      origQuit(isSilent, isForceRunAfter)
    }

    await service.checkForUpdates()
    expect(fake.autoDownload).toBe(false)
    expect(fake.autoInstallOnAppQuit).toBe(false)
    expect(fake.allowDowngrade).toBe(false)
    expect(fake.forceDevUpdateConfig).toBe(true)
    expect(fake.feedConfig).toEqual({
      provider: 'generic',
      url: 'http://127.0.0.1:43123/updates',
    })

    fake.emit('update-available', {
      version: '0.2.0',
      releaseDate: '2026-12-14',
      releaseNotes: '桌面化正式版更新',
    })
    expect(service.getState().status).toBe('available')
    expect(service.getState().releaseNotes).toBe('桌面化正式版更新')

    await service.downloadUpdate()
    fake.emit('download-progress', { percent: 54.6 })
    expect(service.getState().status).toBe('downloading')
    expect(service.getState().downloadPercent).toBe(55)

    fake.emit('update-downloaded', { version: '0.2.0' })
    expect(service.getState().status).toBe('downloaded')
    expect(service.getState().downloadPercent).toBe(100)

    const installed = await service.installUpdate()
    expect(installed).toBe(true)
    expect(events).toEqual(['prepareForInstall', 'quitAndInstall'])
    expect(fake.quitAndInstallArgs).toEqual([false, true])
    expect(states.length).toBeGreaterThanOrEqual(4)
    service.dispose()
  })

  it('schedules delayed silent startup check and suppresses transient error banners', async () => {
    vi.useFakeTimers()
    const fake = new FakeAutoUpdater()
    fake.shouldFailCheck = true
    const warnings: string[] = []

    const service = createUpdaterService({
      emitState: () => {},
      prepareForInstall: () => {},
      autoUpdater: fake as unknown as AutoUpdaterLike,
      logger: {
        logsDir: '',
        logFilePath: '',
        info: () => {},
        warn: (msg) => warnings.push(msg),
        error: () => {},
      },
      env: {
        GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates',
      },
      isPackaged: true,
      currentVersion: '0.1.0',
      startupDelayMs: 15_000,
    })

    service.scheduleStartupCheck({ autoCheckOnStartup: true, includePrerelease: false })
    expect(fake.checkCount).toBe(0)

    await vi.advanceTimersByTimeAsync(15_000)
    expect(fake.checkCount).toBe(1)
    expect(warnings.length).toBe(1)
    // Silent startup error should not leave an intrusive error banner
    expect(service.getState().status).toBe('idle')
    service.dispose()
  })

  it('suppresses error events during silent check and deduplicates concurrent checks', async () => {
    const fake = new FakeAutoUpdater()
    const emittedStatuses: AppUpdaterState['status'][] = []
    let resolveCheck!: () => void
    fake.checkForUpdates = async () => {
      fake.checkCount += 1
      fake.emit('checking-for-update')
      await new Promise<void>((resolve) => {
        resolveCheck = resolve
      })
      fake.emit('error', new Error('ETIMEDOUT'))
      throw new Error('ETIMEDOUT')
    }

    const service = createUpdaterService({
      emitState: (s) => emittedStatuses.push(s.status),
      prepareForInstall: () => {},
      autoUpdater: fake as unknown as AutoUpdaterLike,
      env: { GLASSNEWS_UPDATE_FEED_URL: 'http://127.0.0.1:43123/updates' },
      isPackaged: true,
      currentVersion: '0.1.0',
    })

    const p1 = service.checkForUpdates({ silent: true })
    const p2 = service.checkForUpdates({ silent: true })
    expect(fake.checkCount).toBe(1)
    resolveCheck()
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1.status).toBe('idle')
    expect(r2.status).toBe('idle')
    expect(emittedStatuses).not.toContain('error')
    service.dispose()
  })
})
