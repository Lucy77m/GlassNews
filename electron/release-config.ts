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

export function resolveReleaseConfig(env: NodeJS.ProcessEnv = process.env): ReleaseChannelConfig {
  const overrideFeed = env.GLASSNEWS_UPDATE_FEED_URL?.trim()
  if (overrideFeed && /^https?:\/\//i.test(overrideFeed)) {
    return {
      configured: true,
      provider: 'generic',
      feedUrl: overrideFeed.replace(/\/+$/, ''),
      downloadPageUrl: overrideFeed,
      forceDevUpdateConfig: true,
    }
  }

  // Default local build: no remote release repository bound yet.
  return {
    configured: false,
    provider: 'none',
    forceDevUpdateConfig: false,
  }
}
