import { EventEmitter } from 'node:events'
import type { BrowserWindow, Task } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { createAppMenuCommandRouter, readWindowsJumpTask } from '@/core/windows-shell-pure'
import { cloneDefaultSettings } from '@/settings/constants'
import { migrateSettings } from '@/settings/defaults'
import { setWindowsTrayAutoSyncPaused, toggleWindowsTrayPaper } from '@/settings/windows-tray-settings'
import { translateMain } from '../../electron/i18n-main'
import { registerSettingsIpc } from '../../electron/ipc/settings-ipc'
import type { MainIpcContext } from '../../electron/ipc/types'
import { createWindowsJumpTaskQueue, handleSecondInstanceActivation, postWindowsShellCommand } from '../../electron/stability/second-instance'
import { buildTrayMenuTemplate, type TrayServiceCallbacks } from '../../electron/tray-service'
import { syncWindowsJumpList } from '../../electron/windows-shell'

const mocks = vi.hoisted(() => ({
  settingsHandlers: new Map<string, (...args: unknown[]) => unknown>(),
  writeSettings: vi.fn<(next: unknown) => Promise<void>>(),
  prohibitedRealShell: vi.fn(() => { throw Error('No OS registration is allowed in this test') }),
}))
vi.mock('electron', () => ({
  app: { isPackaged: false, getLocale: () => 'zh-CN', getPath: () => '.', setUserTasks: mocks.prohibitedRealShell },
  ipcMain: { handle: (channel: string, cb: (...args: unknown[]) => unknown) => mocks.settingsHandlers.set(channel, cb) },
  shell: {},
}))
vi.mock('electron-updater', () => ({ default: { autoUpdater: null } }))
vi.mock('../../electron/settings-service', async (load) => ({
  ...await load<typeof import('../../electron/settings-service')>(), writeStoredSettings: mocks.writeSettings,
}))

const project = 'D:\\Test Workspace\\GlassNews'
const devExe = project + '\\node_modules\\electron\\dist\\electron.exe'
const installed = 'C:\\Program Files\\GlassNews\\GlassNews.exe'
const portable = 'D:\\Apps\\GlassNews Portable.exe'
const testTemp = 'C:\\Fixture\\Temp'
function shellFixture() {
  const setUserTasks = vi.fn<(tasks: Task[]) => boolean>(() => true)
  const exists = vi.fn(() => true)
  const logger = { info: vi.fn(), warn: vi.fn() }
  return { setUserTasks, exists, logger, env: {}, argv: [devExe, project],
    execPath: devExe, appPath: project, platform: 'win32' as const,
    isPackaged: false, isPortable: false, tempRoots: [testTemp] }
}

describe('R30 Windows JumpList: fixed app actions and isolation', () => {
  it('registers exactly three localized tasks for the current app, with no shell or custom payload', () => {
    const f = shellFixture()
    expect(syncWindowsJumpList({ ...f, settings: { appearance: { language: 'zh-CN' } } })).toBe(true)
    const tasks = f.setUserTasks.mock.calls[0][0]
    expect(tasks.map(task => [task.program, task.arguments, task.title, task.workingDirectory])).toEqual([
      [devExe, `"${project}" --glassnews-jump-task=refresh`, '刷新热点', project],
      [devExe, `"${project}" --glassnews-jump-task=briefing`, '今日速览', project],
      [devExe, `"${project}" --glassnews-jump-task=capture`, '快速捕获', project],
    ])
    const ini = { ...f, isPackaged: true, execPath: installed, settings: { appearance: { language: 'en-US' } } }
    expect(syncWindowsJumpList(ini)).toBe(true)
    expect(f.setUserTasks.mock.calls[1][0][0]).toMatchObject({
      program: installed, iconPath: installed, arguments: '--glassnews-jump-task=refresh', title: 'Refresh headlines',
    })
    expect(syncWindowsJumpList({ ...ini, isPortable: true, env: { PORTABLE_EXECUTABLE_FILE: portable } })).toBe(true)
    expect(f.setUserTasks.mock.calls[2][0].every(task => task.program === portable)).toBe(true)
    expect(mocks.prohibitedRealShell).not.toHaveBeenCalled()
  })

  it('skips non-Windows, isolated data, flags and bad/missing local paths before touching the registry', () => {
    const f = shellFixture()
    for (const guard of [
      { platform: 'linux' as const }, { env: { VITEST: '1' } }, { env: { PLAYWRIGHT_TEST: '1' } },
      { env: { GLASSNEWS_DISABLE_SHELL_SHORTCUT: '1' } }, { argv: [`--user-data-dir=${testTemp}\\sample`] },
    ]) expect(syncWindowsJumpList({ ...f, ...guard })).toBe(false)
    expect(f.exists).not.toHaveBeenCalled()
    expect(syncWindowsJumpList({ ...f, appPath: 'relative' })).toBe(false)
    expect(syncWindowsJumpList({ ...f, isPackaged: true, isPortable: true })).toBe(false)
    expect(syncWindowsJumpList({ ...f, isPackaged: true, isPortable: true,
      env: { PORTABLE_EXECUTABLE_FILE: testTemp + '\\extracted.exe' } })).toBe(false)
    expect(f.setUserTasks).not.toHaveBeenCalled()
    expect(mocks.prohibitedRealShell).not.toHaveBeenCalled()
  })

  it('exposes registration failures without claiming success', () => {
    const f = shellFixture()
    f.setUserTasks.mockReturnValueOnce(false).mockImplementationOnce(() => { throw Error('mock registration failed') })
    expect(syncWindowsJumpList(f)).toBe(false)
    expect(syncWindowsJumpList(f)).toBe(false)
    expect(f.logger.warn).toHaveBeenCalledTimes(2)
  })

  it('queues once while the first instance starts, dispatches warm tasks and preserves focus/links', () => {
    const handlers = { refresh: vi.fn(), briefing: vi.fn(), capture: vi.fn() }
    const queue = createWindowsJumpTaskQueue(handlers, 'win32')
    const activation = { isReady: () => true, isQuitting: () => false, handleWindowsJumpTask: queue.accept,
      markActivation: vi.fn(), handleDeepLink: vi.fn(() => null), focusMainWindow: vi.fn() }
    expect(queue.accept(['--glassnews-jump-task=briefing'])).toBe(true)
    handleSecondInstanceActivation(['--glassnews-jump-task=briefing'], activation)
    expect(handlers.briefing).not.toHaveBeenCalled()
    expect(activation.focusMainWindow).not.toHaveBeenCalled()
    queue.activate()
    queue.activate()
    expect(handlers.briefing).toHaveBeenCalledOnce()
    handleSecondInstanceActivation(['--glassnews-jump-task=capture'], activation)
    expect(handlers.capture).toHaveBeenCalledOnce()
    handleSecondInstanceActivation(['glassnews://topic/example'], activation)
    expect(activation.handleDeepLink).toHaveBeenCalledExactlyOnceWith(['glassnews://topic/example'])
    expect(activation.focusMainWindow).toHaveBeenCalledOnce()
    handleSecondInstanceActivation(['--glassnews-jump-task=refresh'], { ...activation, isQuitting: () => true })
    expect(handlers.refresh).not.toHaveBeenCalled()
    expect(createWindowsJumpTaskQueue(handlers, 'darwin').accept(['--glassnews-jump-task=refresh'])).toBe(false)
    for (const argv of [[], ['--glassnews-jump-task'], ['--glassnews-jump-task=unknown'],
      ['--glassnews-jump-task=refresh', '--glassnews-jump-task=briefing'],
      ['--glassnews-jump-task=refresh', 'glassnews://topic/example']]) expect(readWindowsJumpTask(argv)).toBeUndefined()
  })
})

describe('R30 tray state, four languages and existing IPC', () => {
  const callbacks: TrayServiceCallbacks = { onShowMainWindow: vi.fn(), onRefreshNow: vi.fn(),
    onOpenQuickCapture: vi.fn(), onCheckForUpdates: vi.fn(), onQuit: vi.fn(),
    windows: { openBriefing: vi.fn(), setAutoSyncPaused: vi.fn(), togglePaper: vi.fn() } }
  it('uses committed localized pause/resume labels; manual refresh and other platforms are unchanged', () => {
    for (const locale of ['zh-CN', 'en-US', 'ja-JP', 'ko-KR'] as const) {
      const appearance = { language: locale }
      for (const [key, interval] of [['tray.pauseAutoSync', 60], ['tray.resumeAutoSync', 0]] as const) {
        const settings = { appearance, sources: { refreshIntervalMin: interval } }
        const items = buildTrayMenuTemplate(callbacks, settings, 'win32')
        expect(items.map(item => item.label)).toEqual(expect.arrayContaining([translateMain(locale, key),
          translateMain(locale, 'tray.openBriefing'), translateMain(locale, 'tray.togglePaper')]))
        const click = items.find(item => item.label === translateMain(locale, key))?.click as (() => void) | undefined
        click?.()
        expect(callbacks.windows?.setAutoSyncPaused).toHaveBeenLastCalledWith(interval !== 0)
        expect(items.find(item => item.label === translateMain(locale, 'tray.refresh'))?.click).toBe(callbacks.onRefreshNow)
      }
      expect(buildTrayMenuTemplate(callbacks, { appearance }, 'linux').filter(item => item.label)).toHaveLength(5)
    }
  })

  it('round trips the former interval after a cold reload and restores the last light paper', () => {
    const ws = cloneDefaultSettings()
    ws.sources.refreshIntervalMin = 60
    ws.appearance.paperTheme = 'stone-pine'
    const paused = setWindowsTrayAutoSyncPaused(ws, true)
    expect(paused.sources.refreshIntervalMin).toBe(0)
    expect(paused.desktop.trayResumeIntervalMin).toBe(60)
    const cold = migrateSettings(JSON.parse(JSON.stringify(paused)))
    expect(setWindowsTrayAutoSyncPaused(cold, true)).toBe(cold)
    expect(setWindowsTrayAutoSyncPaused(cold, false).sources.refreshIntervalMin).toBe(60)
    const invalid = migrateSettings({ ...paused, desktop: { ...paused.desktop, trayResumeIntervalMin: 15 } })
    expect(setWindowsTrayAutoSyncPaused(invalid, false).sources.refreshIntervalMin).toBe(30)
    expect(migrateSettings(ws).desktop).not.toHaveProperty('trayResumeIntervalMin')
    const dark = toggleWindowsTrayPaper(ws, 'stone-pine')
    expect(dark.appearance).toMatchObject({ paperTheme: 'charcoal-ink', preferredLightTheme: 'stone-pine', followSystemDark: false })
    expect(toggleWindowsTrayPaper(dark, 'charcoal-ink').appearance.paperTheme).toBe('stone-pine')
    expect(dark.sources).toBe(ws.sources)
  })

  it('does not change scheduler or the native menu when the settings IPC cannot save', async () => {
    const syncDesktopBehaviorFlags = vi.fn()
    const configureBackgroundSyncScheduler = vi.fn()
    registerSettingsIpc({ currentTrayHintShown: false, syncDesktopBehaviorFlags, configureBackgroundSyncScheduler } as unknown as MainIpcContext)
    const attempt = setWindowsTrayAutoSyncPaused(cloneDefaultSettings(), true)
    mocks.writeSettings.mockRejectedValueOnce(Error('fixture storage unavailable'))
    await expect(mocks.settingsHandlers.get('settings:set')!({}, attempt)).rejects.toThrow('fixture storage unavailable')
    expect(syncDesktopBehaviorFlags).not.toHaveBeenCalled()
    expect(configureBackgroundSyncScheduler).not.toHaveBeenCalled()
  })

  it('buffers only fixed native actions until the owner is ready on the existing menu channel', () => {
    const router = createAppMenuCommandRouter()
    router.receive('windows-shell:briefing')
    router.receive('windows-shell:unknown')
    const unrelated = vi.fn()
    router.subscribe(unrelated)
    const owner = vi.fn(() => true)
    router.subscribe(owner)
    expect(owner).toHaveBeenCalledExactlyOnceWith('windows-shell:briefing')
    router.receive('windows-shell:unknown')
    expect(unrelated).not.toHaveBeenCalledWith('windows-shell:unknown')
    expect(owner).not.toHaveBeenCalledWith('windows-shell:unknown')
    owner.mockClear()
    router.receive('reader-shortcut:search')
    expect(unrelated).toHaveBeenLastCalledWith('reader-shortcut:search')
    expect(owner).toHaveBeenCalledExactlyOnceWith('reader-shortcut:search')
    const web = Object.assign(new EventEmitter(), { isDestroyed: () => false,
      getURL: () => '', isLoadingMainFrame: () => true, send: vi.fn() })
    const window = { isDestroyed: () => false, webContents: web } as unknown as BrowserWindow
    postWindowsShellCommand(window, 'windows-shell:briefing')
    expect(web.send).not.toHaveBeenCalled()
    web.emit('did-finish-load')
    web.emit('did-finish-load')
    expect(web.send).toHaveBeenCalledExactlyOnceWith('app:menu-command', 'windows-shell:briefing')
  })
})
