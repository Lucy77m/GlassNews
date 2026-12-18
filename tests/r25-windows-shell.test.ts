import { join, resolve, win32 } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  shell: { readShortcutLink: vi.fn(), writeShortcutLink: vi.fn() },
}))

import {
  applyWindowsWindowAppDetails,
  ensureDevStartMenuShortcut,
  isIsolatedTestUserData,
  migrateStaleDevElectronShortcut,
  syncWindowsShellIdentity,
  type DevStartMenuOptions,
} from '../electron/windows-shell'

const root = resolve(__dirname, '..')
const knownIcon = join(root, 'build', 'icon.ico')
const appPath = 'D:\\Example Workspace\\GlassNews'
const execPath = win32.join(appPath, 'node_modules', 'electron', 'dist', 'electron.exe')
const appData = 'C:\\Fixture\\Roaming'
const temp = 'C:\\Fixture\\Temp'
const programs = win32.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
const devLink = win32.join(programs, 'GlassNews (Dev).lnk')
const oldLink = win32.join(programs, 'Electron.lnk')
const icon = win32.join(appPath, 'build', 'icon.ico')
const appId = 'com.glassnews.app.dev'

function fakeStartMenu(initial: Array<[string, Partial<Electron.ShortcutDetails>]> = []) {
  const links = new Map(initial)
  const unsafe = new Set<string>()
  const inspectShortcut = vi.fn((path: string) =>
    unsafe.has(path) ? 'unsafe' as const : links.has(path) ? 'file' as const : 'missing' as const)
  const readShortcutLink = vi.fn((path: string) => {
    const detail = links.get(path)
    if (!detail) throw new Error('missing link')
    return detail
  })
  const writeShortcutLink = vi.fn((path: string, operation: 'create' | 'replace', detail: Electron.ShortcutDetails) => {
    if (operation === 'replace' && !links.has(path)) return false
    links.set(path, { ...detail })
    return true
  })
  const exists = vi.fn((path: string) => links.has(path) || [appPath, execPath, icon].includes(path))
  const unlink = vi.fn((path: string) => { links.delete(path) })
  const options: DevStartMenuOptions = {
    isPackaged: false, isPortable: false, platform: 'win32',
    argv: [execPath, appPath], env: { APPDATA: appData }, tempRoots: [temp],
    iconPath: icon, appPath, execPath, exists, inspectShortcut, readShortcutLink,
    writeShortcutLink, unlink, logger: { info: vi.fn(), warn: vi.fn() },
  }
  return { options, links, unsafe, exists, inspectShortcut, writeShortcutLink, readShortcutLink, unlink }
}

describe('R25 window AppUserModel details', () => {
  it('writes a complete dev identity and quotes both parts of relaunch', () => {
    const setAppDetails = vi.fn()
    expect(applyWindowsWindowAppDetails({ setAppDetails }, {
      isPackaged: false, isPortable: false, platform: 'win32', appPath, execPath, iconPath: knownIcon,
    })).toBe(true)
    expect(setAppDetails).toHaveBeenCalledExactlyOnceWith({
      appId, appIconPath: knownIcon, appIconIndex: 0,
      relaunchCommand: '"' + execPath + '" "' + appPath + '"',
      relaunchDisplayName: 'GlassNews',
    })
  })

  it('still pairs a fallback command with its display name', () => {
    const setAppDetails = vi.fn()
    applyWindowsWindowAppDetails({ setAppDetails }, {
      isPackaged: false, isPortable: false, platform: 'win32', execPath,
    })
    expect(setAppDetails).toHaveBeenCalledExactlyOnceWith({
      appId, relaunchCommand: '"' + execPath + '"', relaunchDisplayName: 'GlassNews',
    })
  })

  it('keeps the packaged installer/unpacked identity and owns the relaunch icon', () => {
    const setAppDetails = vi.fn()
    const packagedExe = win32.join(appPath, 'GlassNews.exe')
    expect(applyWindowsWindowAppDetails({ setAppDetails }, {
      isPackaged: true, isPortable: false, platform: 'win32', execPath: packagedExe, iconPath: knownIcon,
    })).toBe(true)
    expect(setAppDetails).toHaveBeenCalledExactlyOnceWith({
      appId: 'com.glassnews.app', appIconPath: knownIcon, appIconIndex: 0,
      relaunchCommand: '"' + packagedExe + '"', relaunchDisplayName: 'GlassNews',
    })
  })

  it('uses the original portable wrapper, not the currently running extracted executable', () => {
    const setAppDetails = vi.fn()
    // The helper's existence check applies even in the mock: use an existing fixture path.
    const wrapper = join(root, 'package.json')
    const extracted = win32.join(temp, 'GlassNews.exe')
    expect(applyWindowsWindowAppDetails({ setAppDetails }, {
      isPackaged: true, isPortable: true, platform: 'win32', execPath: extracted,
      env: { PORTABLE_EXECUTABLE_FILE: wrapper }, iconPath: knownIcon,
    })).toBe(true)
    expect(setAppDetails).toHaveBeenCalledExactlyOnceWith({
      appId: 'com.glassnews.app.portable', appIconPath: wrapper, appIconIndex: 0,
      relaunchCommand: '"' + wrapper + '"', relaunchDisplayName: 'GlassNews',
    })
  })
})

describe('R25 shortcut isolation', () => {
  it.each<NodeJS.ProcessEnv>([
    { VITEST: 'true' },
    { PLAYWRIGHT_TEST: '1' },
    { GLASSNEWS_DISABLE_SHELL_SHORTCUT: '1' },
  ])('does not touch the Start Menu under test flag %j', (env) => {
    const mock = fakeStartMenu([[oldLink, { target: execPath }]])
    const options = { ...mock.options, env: { APPDATA: appData, ...env } }
    expect(isIsolatedTestUserData(options.argv, options.env, options.tempRoots)).toBe(true)
    syncWindowsShellIdentity(options)
    expect(mock.exists).not.toHaveBeenCalled()
    expect(mock.inspectShortcut).not.toHaveBeenCalled()
    expect(mock.readShortcutLink).not.toHaveBeenCalled()
    expect(mock.writeShortcutLink).not.toHaveBeenCalled()
    expect(mock.unlink).not.toHaveBeenCalled()
  })

  it.each([
    ['--user-data-dir=C:\\Fixture\\Temp\\gn-test'],
    ['--user-data-dir', 'c:/fixture/temp/gn-test'],
    ['--user-data-dir="C:\\Fixture\\Temp\\with space"'],
    ['--user-data-dir=C:\\Fixture\\Temp'],
    ['--user-data-dir=C:\\Fixture\\other\\..\\Temp\\gn-test'],
    ['--user-data-dir=C:\\Fixture\\AppData\\Local\\Temp\\gn-test'],
    ['--user-data-dir='],
  ])('identifies both temporary profile argument forms (%j %j)', (...argv) => {
    expect(isIsolatedTestUserData(argv, {}, [temp])).toBe(true)
    const mock = fakeStartMenu()
    expect(ensureDevStartMenuShortcut({ ...mock.options, argv }).ready).toBe(false)
    expect(mock.exists).not.toHaveBeenCalled()
    expect(mock.writeShortcutLink).not.toHaveBeenCalled()
  })

  it('distinguishes a permanent directory whose name merely starts with Temp', () => {
    expect(isIsolatedTestUserData(['--user-data-dir=C:\\Fixture\\TempStorage\\gn'], {}, [temp])).toBe(false)
  })

  it('does not create or migrate dev links on packaged Windows or another platform', () => {
    const mock = fakeStartMenu()
    expect(ensureDevStartMenuShortcut({ ...mock.options, isPackaged: true }).ready).toBe(false)
    expect(migrateStaleDevElectronShortcut({ ...mock.options, platform: 'linux' }).removed).toBe(false)
    expect(mock.inspectShortcut).not.toHaveBeenCalled()
    expect(mock.writeShortcutLink).not.toHaveBeenCalled()
  })
})

describe('R25 Start Menu identity and migration', () => {
  it('creates a verified link with icon and AUMID, then does not rewrite it', () => {
    const mock = fakeStartMenu()
    expect(ensureDevStartMenuShortcut(mock.options)).toEqual({ ready: true, changed: true, reason: 'written' })
    expect(mock.writeShortcutLink).toHaveBeenCalledExactlyOnceWith(devLink, 'create', {
      target: execPath, args: '"' + appPath + '"', cwd: appPath,
      icon, iconIndex: 0, appUserModelId: appId, description: 'GlassNews (Dev)',
    })
    expect(ensureDevStartMenuShortcut(mock.options)).toEqual({ ready: true, changed: false, reason: 'up-to-date' })
    expect(mock.writeShortcutLink).toHaveBeenCalledTimes(1)
  })

  it('updates a known old link even when its launch arguments or icon are wrong', () => {
    const mock = fakeStartMenu([[devLink, { target: execPath.toUpperCase(), appUserModelId: appId, iconIndex: 1 }]])
    expect(ensureDevStartMenuShortcut(mock.options).ready).toBe(true)
    expect(mock.writeShortcutLink).toHaveBeenCalledWith(devLink, 'replace', expect.objectContaining({
      args: '"' + appPath + '"', icon, iconIndex: 0,
    }))
  })

  it.each([
    { target: execPath.toUpperCase().replace(/\\/g, '/') },
    { target: 'D:\\Old Checkout\\electron.exe', appUserModelId: appId },
  ])('migrates only a link with verified ownership (%j)', (before) => {
    const mock = fakeStartMenu([[oldLink, before]])
    syncWindowsShellIdentity(mock.options)
    expect(mock.links.has(devLink)).toBe(true)
    expect(mock.unlink).toHaveBeenCalledExactlyOnceWith(oldLink)
    expect(mock.links.has(oldLink)).toBe(false)
    expect(mock.readShortcutLink.mock.invocationCallOrder[0]!).toBeLessThan(mock.unlink.mock.invocationCallOrder[0]!)
  })

  it('preserves unrelated Electron links and does not confuse a path suffix for the repo executable', () => {
    const other = { target: execPath + '.unrelated', appUserModelId: 'org.other.app' }
    const mock = fakeStartMenu([[oldLink, other]])
    expect(migrateStaleDevElectronShortcut(mock.options)).toEqual({
      inspected: true, removed: false, reason: 'unrelated-shortcut',
    })
    expect(mock.unlink).not.toHaveBeenCalled()
    expect(mock.links.get(oldLink)).toEqual(other)
  })

  it('preserves an unrelated shortcut that happens to use the reserved filename', () => {
    const other = { target: 'D:\\A Different Program\\app.exe', appUserModelId: 'org.other.app' }
    const mock = fakeStartMenu([[devLink, other], [oldLink, { target: execPath }]])
    syncWindowsShellIdentity(mock.options)
    expect(mock.writeShortcutLink).not.toHaveBeenCalled()
    expect(mock.unlink).not.toHaveBeenCalled()
    expect(mock.links.get(devLink)).toEqual(other)
    expect(mock.links.has(oldLink)).toBe(true)
  })

  it('keeps old Electron when the replacement write or its readback fails', () => {
    const mock = fakeStartMenu([[oldLink, { target: execPath }]])
    mock.writeShortcutLink.mockReturnValueOnce(false).mockReturnValueOnce(true)
    syncWindowsShellIdentity(mock.options)
    syncWindowsShellIdentity(mock.options)
    expect(mock.unlink).not.toHaveBeenCalled()
    expect(mock.links.has(oldLink)).toBe(true)
  })

  it('leaves non-regular .lnk entries untouched', () => {
    const mock = fakeStartMenu([[oldLink, { target: execPath }]])
    mock.unsafe.add(devLink)
    mock.unsafe.add(oldLink)
    expect(ensureDevStartMenuShortcut(mock.options).reason).toBe('unsafe-shortcut')
    expect(migrateStaleDevElectronShortcut(mock.options).reason).toBe('unsafe')
    expect(mock.readShortcutLink).not.toHaveBeenCalled()
    expect(mock.writeShortcutLink).not.toHaveBeenCalled()
    expect(mock.unlink).not.toHaveBeenCalled()
  })
})
