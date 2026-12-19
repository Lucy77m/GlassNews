import { isAbsolute, join } from 'node:path'
import { GLASSNEWS_RELEASE_REPOSITORY, GLASSNEWS_RELEASES_WEB_URL } from '../src/contracts/release-repository'

export { GLASSNEWS_RELEASE_REPOSITORY, GLASSNEWS_RELEASES_WEB_URL } from '../src/contracts/release-repository'

export interface ReleaseChannelConfig {
  configured: boolean
  provider: 'generic' | 'github' | 'none'
  feedUrl?: string
  owner?: string
  repo?: string
  downloadPageUrl?: string
  forceDevUpdateConfig: boolean
}

export function appImageExecutable(env: NodeJS.ProcessEnv = process.env, executable = process.execPath): string | undefined {
  // A child started by a different AppImage may inherit its APPIMAGE variable.
  const { APPIMAGE, APPDIR } = env
  // AppImage paths are POSIX on Linux; normalize separators so the same check
  // also works when simulated Linux fixtures run on Windows.
  const slash = (value: string): string => value.replace(/\\/g, '/')
  if (!APPDIR || !isAbsolute(APPDIR) || slash(join(APPDIR, 'glassnews')) !== slash(executable)) return undefined
  return APPIMAGE && isAbsolute(APPIMAGE) && !APPIMAGE.includes('\0') ? APPIMAGE : undefined
}

export function isPortableBuild(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.PORTABLE_EXECUTABLE_DIR?.trim() || (process.platform === 'linux' && appImageExecutable(env)))
}

function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.toLowerCase()
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]'
  } catch {
    return false
  }
}

export function resolveReleaseConfig(
  env: NodeJS.ProcessEnv = process.env,
  isPackaged = false,
): ReleaseChannelConfig {
  const overrideFeed = env.GLASSNEWS_UPDATE_FEED_URL?.trim()
  if (overrideFeed && /^https?:\/\//i.test(overrideFeed)) {
    // In packaged builds, only allow local loopback overrides to prevent env-based feed hijacking.
    if (!isPackaged || isLoopbackUrl(overrideFeed)) {
      return {
        configured: true,
        provider: 'generic',
        feedUrl: overrideFeed.replace(/\/+$/, ''),
        downloadPageUrl: overrideFeed,
        forceDevUpdateConfig: true,
      }
    }
  }

  // Explicit offline/test kill switch: never touch any remote update channel.
  if (env.GLASSNEWS_DISABLE_UPDATE_CHANNEL === '1') {
    return {
      configured: false,
      provider: 'none',
      forceDevUpdateConfig: false,
    }
  }

  // Default public release channel: GitHub Releases for Lucy77m/GlassNews.
  return {
    configured: true,
    provider: 'github',
    ...GLASSNEWS_RELEASE_REPOSITORY,
    downloadPageUrl: `${GLASSNEWS_RELEASES_WEB_URL}/latest`,
    forceDevUpdateConfig: false,
  }
}
