export interface ReleaseChannelConfig {
  configured: boolean
  provider: 'generic' | 'github' | 'none'
  feedUrl?: string
  owner?: string
  repo?: string
  downloadPageUrl?: string
  forceDevUpdateConfig: boolean
}

export function isPortableBuild(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.PORTABLE_EXECUTABLE_DIR && env.PORTABLE_EXECUTABLE_DIR.trim())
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

  // Default local build: no remote release repository bound yet.
  return {
    configured: false,
    provider: 'none',
    forceDevUpdateConfig: false,
  }
}
