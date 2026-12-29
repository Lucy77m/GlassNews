#!/usr/bin/env node
/**
 * R24 跨语同题聚合 · 真实公开数据集采集脚本（开发期一次性，可由用户本机运行）。
 *
 * 用途：从公开免登录 RSS 源抓取真实中英文报道（标题 + 导语 + URL + 发布时间），
 *   生成 en-zh 跨语候选对（同题候选 + 难负例候选），供人工逐对审阅标注。
 * 红线：
 *   - 只读公开 RSS，零登录、零 Key、零 Cookie；
 *   - 严禁合成/伪造样本，严禁从冻结 600 对集拷贝；
 *   - 采集产物先落 artifacts/r24/xlingual-raw/（原始池 + 候选对），
 *     人工标注后才进入 tests/fixtures/r24-xlingual/ 并以 SHA256SUMS 锁定。
 *
 * 运行：node scripts/archive/collect-r24-xlingual.mjs [--out=artifacts/r24/xlingual-raw]
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const outDir = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? 'artifacts/r24/xlingual-raw'

/** 公开免登录 RSS 源（https、无 Key、无登录墙）。 */
const FEEDS = [
  // 英文
  { id: 'bbc-world', lang: 'en', publisher: 'BBC News', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { id: 'bbc-tech', lang: 'en', publisher: 'BBC News', url: 'https://feeds.bbci.co.uk/news/technology/rss.xml' },
  { id: 'bbc-business', lang: 'en', publisher: 'BBC News', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' },
  { id: 'npr-news', lang: 'en', publisher: 'NPR', url: 'https://feeds.npr.org/1001/rss.xml' },
  { id: 'cnbc-world', lang: 'en', publisher: 'CNBC', url: 'https://www.cnbc.com/id/100727362/device/rss/rss.html' },
  { id: 'techcrunch', lang: 'en', publisher: 'TechCrunch', url: 'https://techcrunch.com/feed/' },
  { id: 'arstechnica', lang: 'en', publisher: 'Ars Technica', url: 'https://arstechnica.com/feed/' },
  // 中文
  { id: 'bbc-zh', lang: 'zh', publisher: 'BBC 中文', url: 'https://feeds.bbci.co.uk/zhongwen/simp/rss.xml' },
  { id: 'ithome', lang: 'zh', publisher: 'IT之家', url: 'https://www.ithome.com/rss/' },
  { id: 'ifanr', lang: 'zh', publisher: '爱范儿', url: 'https://www.ifanr.com/feed' },
  { id: 'solidot', lang: 'zh', publisher: 'Solidot', url: 'https://www.solidot.org/index.rss' },
]

/**
 * Google News RSS 按实体双语查询：同一实体的英文与简体中文报道天然构成
 * 同题候选与难负例候选（同实体不同事件），全部为真实公开报道。
 */
const GN_ENTITIES = [
  'OpenAI', 'Apple', 'Tesla', 'Nvidia', 'Google', 'Microsoft', 'Meta', 'Amazon',
  'SpaceX', 'NASA', 'ChatGPT', 'iPhone', 'Samsung', 'Intel', 'Qualcomm',
  '美联储', '国际货币基金组织', '世界银行', '比特币', '黄金',
  '联合国', '加沙', '乌克兰', '俄罗斯', '欧盟', '北约',
  '台风', '地震', '世界杯', '英超', 'NBA', '诺贝尔奖',
]

function googleNewsFeed(entity, lang) {
  const q = encodeURIComponent(lang === 'zh' ? entity : entity)
  if (lang === 'zh') {
    return `https://news.google.com/rss/search?q=${q}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`
  }
  return `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`
}

const WINDOW_MS = 48 * 3_600_000
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) GlassNewsDatasetCollector/0.1 (contact: local dev)'

function detectLang(text) {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja'
  if (/[\uac00-\ud7af]/.test(text)) return 'ko'
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh'
  return 'en'
}

function decodeEntities(s) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
}

function stripHtml(s) {
  return decodeEntities(String(s ?? ''))
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function pick(block, tag) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'))
  return m ? m[1] : null
}

function parseFeed(xml, feed) {
  const items = []
  const blocks = xml.match(/<item[\s\S]*?<\/item>/gi) ?? []
  for (const block of blocks) {
    let titleRaw = pick(block, 'title')
    const linkRaw = pick(block, 'link')
    const descRaw = pick(block, 'description') ?? pick(block, 'summary') ?? pick(block, 'content:encoded')
    const dateRaw = pick(block, 'pubDate') ?? pick(block, 'published') ?? pick(block, 'updated') ?? pick(block, 'dc:date')
    if (!titleRaw || !linkRaw) continue
    let title = stripHtml(titleRaw)
    const excerpt = stripHtml(descRaw).slice(0, 600)
    const publishedAtRaw = dateRaw ? stripHtml(dateRaw) : ''
    const ts = publishedAtRaw ? Date.parse(publishedAtRaw) : NaN
    if (!title || title.length < 6) continue
    // Google News RSS：title 形如 "Publisher: Headline"，source 标签给出真实媒体名
    let publisher = feed.publisher
    const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)
    if (sourceMatch) {
      const sourceName = stripHtml(sourceMatch[1])
      if (sourceName) {
        publisher = sourceName
        title = title.replace(new RegExp(`^${sourceName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:：]\\s*`), '')
      }
    }
    items.push({
      feedId: feed.id,
      publisher,
      feedLang: feed.lang,
      lang: detectLang(title),
      title,
      excerpt,
      url: stripHtml(linkRaw),
      publishedAt: Number.isFinite(ts) ? new Date(ts).toISOString() : '',
    })
  }
  return items
}

async function fetchFeed(feed) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 20_000)
  try {
    const res = await fetch(feed.url, {
      headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml, */*' },
      signal: ctrl.signal,
      redirect: 'follow',
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const xml = await res.text()
    return parseFeed(xml, feed)
  } finally {
    clearTimeout(timer)
  }
}

/** 显著拉丁 token（≥3 字符、非停用词、含大写或数字），用于跨语锚点。 */
const LATIN_STOP = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'new', 'how', 'why', 'what', 'who',
  'says', 'said', 'will', 'can', 'may', 'not', 'are', 'was', 'has', 'had', 'his', 'her',
  'its', 'their', 'after', 'before', 'over', 'into', 'amid', 'about', 'video', 'live',
  'news', 'report', 'update', 'first', 'two', 'one', 'three', 'top', 'best', 'big',
  'app', 'apps', 'web', 'ai', 'uk', 'us', 'usa', 'eu', 'un', 'covid',
])

function latinTokens(title) {
  const out = new Set()
  for (const m of title.matchAll(/[A-Za-z][A-Za-z0-9.+-]{2,}/g)) {
    const raw = m[0].replace(/[.+-]+$/, '')
    const lower = raw.toLowerCase()
    if (raw.length < 3) continue
    if (LATIN_STOP.has(lower)) continue
    if (/[A-Z]/.test(raw) || /\d/.test(raw)) out.add(lower)
  }
  return out
}

/** 数字锚点（非年份）：金额/百分比/数量。 */
function numberAnchors(title) {
  const out = new Set()
  for (const m of title.matchAll(/(?:[$£€¥]\s*)?(\d+(?:\.\d+)?)(?:\s*(?:%|percent|bn|billion|m|million|k|people|dead|killed|years?|岁|人|名|亿美元|亿美元|万|亿|美元|英镑))?(?=\b|$|[^0-9])/gi)) {
    const v = m[1]
    if (/^(?:19|20)\d{2}$/.test(v)) continue
    out.add(v)
  }
  return out
}

async function main() {
  if (['items.json', 'candidates.json'].some(name => existsSync(join(outDir, name)))) {
    throw new Error('Snapshot already exists. Use --out=<new-directory> for a new collection.')
  }
  mkdirSync(outDir, { recursive: true })
  const collectedAt = new Date().toISOString()
  const all = []
  const failures = []
  for (const feed of FEEDS) {
    try {
      const items = await fetchFeed(feed)
      all.push(...items)
      console.log(`[ok] ${feed.id}: ${items.length} items`)
    } catch (err) {
      failures.push({ feedId: feed.id, url: feed.url, error: String(err.message ?? err) })
      console.log(`[fail] ${feed.id}: ${err.message}`)
    }
    await new Promise((r) => setTimeout(r, 400))
  }

  // Google News RSS 按实体双语查询（真实公开报道；同实体 en/zh 报道构成同题与难负例候选）
  const gnMeta = []
  for (const entity of GN_ENTITIES) {
    for (const lang of ['en', 'zh']) {
      const feed = {
        id: `gn-${lang}-${entity}`,
        lang,
        publisher: lang === 'zh' ? 'Google News 中文' : 'Google News',
        url: googleNewsFeed(entity, lang),
      }
      try {
        const items = await fetchFeed(feed)
        for (const item of items.slice(0, 12)) {
          item.gnEntity = entity
          all.push(item)
        }
        gnMeta.push({ entity, lang, items: Math.min(items.length, 12) })
        console.log(`[ok] ${feed.id}: ${Math.min(items.length, 12)} items`)
      } catch (err) {
        failures.push({ feedId: feed.id, url: feed.url, error: String(err.message ?? err) })
        console.log(`[fail] ${feed.id}: ${err.message}`)
      }
      await new Promise((r) => setTimeout(r, 500))
    }
  }

  // 去重（按 URL）
  const seen = new Set()
  const items = []
  for (const it of all) {
    let key
    try { key = new URL(it.url).hostname + new URL(it.url).pathname } catch { key = it.url }
    if (seen.has(key)) continue
    seen.add(key)
    items.push({ id: `r24x-${String(items.length + 1).padStart(4, '0')}`, ...it })
  }

  const en = items.filter((i) => i.lang === 'en')
  const zh = items.filter((i) => i.lang === 'zh')
  console.log(`pool: ${items.length} items (en=${en.length}, zh=${zh.length})`)

  // 候选对生成：跨语（en↔zh）、48h 窗口内、共享显著拉丁 token 或数字锚点
  const candidates = []
  for (const a of en) {
    const ta = latinTokens(a.title)
    const na = numberAnchors(a.title)
    if (!ta.size && !na.size) continue
    for (const b of zh) {
      if (a.publishedAt && b.publishedAt && Math.abs(Date.parse(a.publishedAt) - Date.parse(b.publishedAt)) > WINDOW_MS) continue
      const tb = latinTokens(b.title)
      const nb = numberAnchors(b.title)
      const sharedLatin = [...ta].filter((t) => tb.has(t))
      const sharedNums = [...na].filter((n) => nb.has(n))
      const latinScore = sharedLatin.length
      const numScore = sharedNums.length
      if (latinScore >= 2 || (latinScore >= 1 && numScore >= 1)) {
        candidates.push({
          kind: 'same_event_candidate',
          itemA: a.id, itemB: b.id,
          sharedLatin, sharedNums,
          strength: latinScore * 2 + numScore,
          aTitle: a.title, bTitle: b.title,
          aUrl: a.url, bUrl: b.url,
          aPublisher: a.publisher, bPublisher: b.publisher,
          aPublishedAt: a.publishedAt, bPublishedAt: b.publishedAt,
        })
      } else if (latinScore === 1 && sharedLatin[0].length >= 4) {
        // 难负例候选：仅共享单一实体（同公司/人物/主题不同事件）
        candidates.push({
          kind: 'hard_negative_candidate',
          itemA: a.id, itemB: b.id,
          sharedLatin, sharedNums,
          strength: latinScore * 2 + numScore,
          aTitle: a.title, bTitle: b.title,
          aUrl: a.url, bUrl: b.url,
          aPublisher: a.publisher, bPublisher: b.publisher,
          aPublishedAt: a.publishedAt, bPublishedAt: b.publishedAt,
        })
      }
    }
  }
  candidates.sort((x, y) => y.strength - x.strength)
  console.log(`candidates: ${candidates.length} (${candidates.filter((c) => c.kind === 'same_event_candidate').length} same-event candidates, ${candidates.filter((c) => c.kind === 'hard_negative_candidate').length} hard-negative candidates)`)

  writeFileSync(join(outDir, 'items.json'), JSON.stringify({ collectedAt, sources: FEEDS.map((f) => ({ id: f.id, publisher: f.publisher, url: f.url })), gnEntities: GN_ENTITIES, failures, items }, null, 1), 'utf8')
  writeFileSync(join(outDir, 'candidates.json'), JSON.stringify({ collectedAt, candidates }, null, 1), 'utf8')
  console.log(`written: ${outDir}/items.json, ${outDir}/candidates.json`)
  process.exit(0)
}

main().catch((err) => { console.error(err); process.exit(1) })
