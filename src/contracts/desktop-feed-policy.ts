// Desktop-only decisions from the two R41 verification rounds.
const retired = new Set(
  [
    'https://www.leiphone.com/feed',
    'https://www.dgtle.com/rss/dgtle.xml',
    'https://www.pcgamer.com/rss/',
    'https://www.ftchinese.com/rss/news'
  ],
)
const redirects: Record<string, string> = {
  'https://abcnews.go.com/abcnews/internationalheadlines': 'https://abcnews.com/abcnews/internationalheadlines',
  'https://www.cyzone.cn/rss/': 'https://special.cyzone.cn/rss/',
  'https://github.blog/feed/': 'https://blog.github.com/feed/',
  'https://feeds.bloomberg.com/markets/news.rss': 'https://www.bloomberg.com/feeds/markets/news.rss',
  'https://feeds.bloomberg.com/technology/news.rss': 'https://www.bloomberg.com/feeds/technology/news.rss',
  'https://www.archdaily.com/rss': 'https://feeds.feedburner.com/Archdaily',
  'https://feeds.99percentinvisible.org/99percentinvisible': 'https://feeds.simplecast.com/BqbsxVfO'
}

export function desktopFeeds<T extends { url: string }>(feeds: T[]): T[] {
  return feeds.filter(feed => !retired.has(feed.url)).map(feed =>
    redirects[feed.url] ? { ...feed, url: redirects[feed.url] } : feed)
}

export function desktopEnabled(id: string, fallback: boolean) {
  if (['tieba', 'tmz', 'pitchfork', 'billboard', 'wsj-markets', 'economic-times-markets'].includes(id)) return false
  if (['chinanews', 'geekpark', 'v2ex', 'ruanyifeng', 'arstechnica', 'simonwillison', 'mit-tr-ai', 'the-decoder', 'dw-world'].includes(id)) return true
  return fallback
}
