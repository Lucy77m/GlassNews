import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'

// The .deb installs a stable executable; neither an AppImage mount nor an
// unpacked build is a suitable target for a persistent login item.
const INSTALLED_EXECUTABLE = '/opt/GlassNews/glassnews'
type LoginMode = 'off' | 'visible' | 'hidden'

export function isInstalledLinuxApp(packaged: boolean, portable: boolean, execPath: string): boolean {
  return packaged && !portable && execPath === INSTALLED_EXECUTABLE
}

function loginPath(configHome: string): string {
  if (!isAbsolute(configHome)) throw Error('Invalid appData directory')
  return join(configHome, 'autostart', 'com.glassnews.app.desktop')
}

function desktopEntry(hidden: boolean): string {
  return [
    '[Desktop Entry]', 'Type=Application', 'Name=GlassNews',
    `TryExec=${INSTALLED_EXECUTABLE}`,
    `Exec=${INSTALLED_EXECUTABLE}${hidden ? ' --hidden' : ''}`,
    'Terminal=false', '',
  ].join('\n')
}

/** Read actual XDG state, not a preference imported from a different machine. */
export function readLinuxLogin(configHome: string): LoginMode | null {
  try {
    const path = loginPath(configHome)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat) return 'off'
    if (!stat.isFile() || stat.size > 1024) return null
    const entry = readFileSync(path, 'utf8')
    if (entry === desktopEntry(false)) return 'visible'
    if (entry === desktopEntry(true)) return 'hidden'
  } catch { /* A locked or user-managed item must be left alone. */ }
  return null
}

/** Called only for a user action in desktop settings. No shell or arbitrary Exec string. */
export function setLinuxLogin(configHome: string, mode: LoginMode): boolean {
  const previous = readLinuxLogin(configHome)
  if (previous === null) return false
  if (previous === mode) return true
  try {
    const path = loginPath(configHome)
    if (mode === 'off') {
      unlinkSync(path)
    } else {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
      const tmpPath = path + '.tmp.' + randomUUID()
      writeFileSync(tmpPath, desktopEntry(mode === 'hidden'), { mode: 0o600, flag: 'wx' })
      try {
        renameSync(tmpPath, path)
      } catch (error) {
        unlinkSync(tmpPath)
        throw error
      }
    }
    return readLinuxLogin(configHome) === mode
  } catch {
    return false
  }
}
