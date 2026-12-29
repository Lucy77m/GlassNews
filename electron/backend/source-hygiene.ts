import { canonicalizeArticleUrl } from './source-canonical'

const names: Record<string, string> = {
  qqnews: '腾讯新闻', thepaper: '澎湃新闻', weibo: '微博热搜', wallstreetcn: '华尔街见闻',
  dongqiudi: '懂球帝', baidu: '百度热搜', toutiao: '今日头条', douyin: '抖音热榜',
}
type Incoming = { title: string; url: string; excerpt?: string }

export function cleanIncomingItem<T extends Incoming>(raw: T, platform: string): T | null {
  let title = raw.title.replace(/[\p{Cc}\u200b\ufeff]/gu, ' ').replace(/\s+/g, ' ').trim()
  const name = names[platform]
  if (name) title = title.replace(new RegExp('^【' + name + '】|^' + name + ' *[：:|丨-] *| *[|丨_-] *' + name + '$', 'g'), '').trim()
  if ((title.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 4) return null
  if (/^(?:[【\[](广告|推广|招商|赞助)[】\]]|(?:广告|推广|招商)[:：]|广告位招租|虚位以待$|sponsored[: ])/i.test(title)) return null
  return { ...raw, title }
}

export function cleanBatch<T extends Incoming>(items: T[], platform: string): T[] {
  const seen = new Set<string>()
  const result: T[] = []
  for (const raw of items) {
    const item = cleanIncomingItem(raw, platform)
    if (!item) continue
    let key: string
    try { key = canonicalizeArticleUrl(item.url) } catch { continue }
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ ...item, url: key })
  }
  return result
}

export function resolveSourceContentProfile(platform: string, url = '', label = '') {
  if (/^(weibo|douyin|baidu|toutiao|tieba|googletrends)$/.test(platform) || /trends\.google\.com|Google Trends/.test(url + label)) return 'hotboard'
  if (/^(zhihu|v2ex|juejin|reddit|hackernews|github|bilibili)$/.test(platform) || /v2ex\.com|reddit\.com|news\.ycombinator\.com/.test(url)) return 'community'
  if (/^(cls|wallstreetcn|jin10)$/.test(platform) || /快讯|\/livenews\//.test(label + url)) return 'wire'
  return 'editorial'
}

export function resolvePaywallHint(urlOrDomain: string) {
  try {
    const host = new URL(urlOrDomain.includes('://') ? urlOrDomain : 'https://' + urlOrDomain).hostname
    if (/(^|\.)(wsj|ft|bloomberg|economist|caixin)\.com$/.test(host)) return 'hard'
    if (/(^|\.)(nytimes|washingtonpost|wired|technologyreview)\.com$/.test(host)) return 'metered'
  } catch { /* No known publisher. */ }
  return 'free'
}
