// Zero-login, zero-cookie, read-only live probe for the 12 public comment providers (R23 W5).
// Standalone ESM so it runs in plain Node without pulling Electron/database modules.
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const wantJson = process.argv.includes('--json')
const TIMEOUT_MS = 8000
const MAX_BYTES = 1_500_000

// The 12 public read-only comment endpoints (mirrors electron/backend/comments providers).
const PROVIDERS = [
  { id: 'v2ex', label: 'V2EX', tier: 'cn-direct', sample: 'https://www.v2ex.com/t/1', method: 'GET', url: 'https://www.v2ex.com/api/replies/show.json?topic_id=1' },
  { id: 'sspai', label: '少数派 SSPai', tier: 'cn-direct', sample: 'https://sspai.com/post/1', method: 'GET', url: 'https://sspai.com/api/v1/comment/user/article/hot/page/get?article_id=1&limit=20&offset=0' },
  { id: 'juejin', label: '掘金 Juejin', tier: 'cn-direct', sample: 'https://juejin.cn/post/70000000000000000001', method: 'POST', url: 'https://api.juejin.cn/interact_api/v1/comment/list', body: { item_id: '70000000000000000001', cursor: '0', limit: 20 } },
  { id: 'thepaper', label: '澎湃新闻 ThePaper', tier: 'cn-direct', sample: 'https://www.thepaper.cn/newsDetail_forward_1', method: 'GET', url: 'https://cache.thepaper.cn/comment/news/comment/talkList?contId=1&pageSize=20&pageNum=1' },
  { id: 'dongqiudi', label: '懂球帝 Dongqiudi', tier: 'cn-direct', sample: 'https://www.dongqiudi.com/articles/1', method: 'GET', url: 'https://api.dongqiudi.com/v2/article/1/comment?size=20&page=1' },
  { id: 'bilibili', label: 'B站热门', tier: 'cn-direct', sample: 'https://www.bilibili.com/video/BV1xx411c7mD', method: 'GET', url: 'https://api.bilibili.com/x/v2/reply?type=1&oid=1&sort=2&pn=1&ps=20' },
  { id: 'hackernews', label: 'Hacker News', tier: 'standard', sample: 'https://news.ycombinator.com/item?id=1', method: 'GET', url: 'https://hn.algolia.com/api/v1/items/1' },
  { id: 'lobsters', label: 'Lobsters', tier: 'global', sample: 'https://lobste.rs/s/abc123', method: 'GET', url: 'https://lobste.rs/s/abc123.json' },
  { id: 'devto', label: 'DEV.to', tier: 'global', sample: 'https://dev.to/user/some-slug-12345', method: 'GET', url: 'https://dev.to/api/comments?a_id=1' },
  { id: 'lemmy', label: 'Lemmy', tier: 'global', sample: 'https://lemmy.ml/post/1', method: 'GET', url: 'https://lemmy.ml/api/v3/comment/list?post_id=1&sort=Top&max_depth=3&limit=50' },
  { id: 'github', label: 'GitHub Issues', tier: 'standard', sample: 'https://github.com/octocat/Hello-World/issues/1', method: 'GET', url: 'https://api.github.com/repos/octocat/Hello-World/issues/1/comments?per_page=50' },
  { id: 'commentrss', label: '评论 RSS', tier: 'standard', sample: 'https://github.blog/', method: 'GET', url: 'https://github.blog/feed/' },
]

const LOGIN_WALL_HOSTS = ['weibo.com', 'zhihu.com', 'douyin.com', 'xiaohongshu.com', 'x.com', 'twitter.com', 'reddit.com']
const LOGIN_WALL_SAMPLES = [
  { platform: 'weibo', url: 'https://weibo.com/detail/1234567890' },
  { platform: 'zhihu', url: 'https://www.zhihu.com/question/12345678' },
  { platform: 'douyin', url: 'https://www.douyin.com/video/1234567890' },
  { platform: 'xiaohongshu', url: 'https://www.xiaohongshu.com/explore/1234567890' },
  { platform: 'x', url: 'https://x.com/user/status/1234567890' },
  { platform: 'reddit', url: 'https://www.reddit.com/r/popular/comments/abc123/post/' },
]

function isPrivateHost(host) {
  const h = String(host || '').toLowerCase()
  if (!h) return true
  if (h === 'localhost' || h.endsWith('.localhost')) return true
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split('.').map(Number)
    if (a === 10 || a === 127 || a === 0) return true
    if (a === 169 && b === 254) return true
    if (a === 192 && b === 168) return true
    if (a === 172 && b >= 16 && b <= 31) return true
  }
  if (h.startsWith('[') || h.includes(':')) return true
  return false
}

function assertSafePublicUrl(raw) {
  const url = new URL(raw)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('non_http_protocol')
  if (url.username || url.password) throw new Error('credentials_in_url')
  if (isPrivateHost(url.hostname)) throw new Error('private_or_reserved_host')
  if (url.port && url.port !== '80' && url.port !== '443') throw new Error('non_standard_port')
  return url
}

function countItems(text, contentType) {
  try {
    const parsed = JSON.parse(text)
    if (Array.isArray(parsed)) return parsed.length
    if (parsed && typeof parsed === 'object') {
      for (const key of ['comments', 'replies', 'data', 'children', 'items', 'list']) {
        if (Array.isArray(parsed[key])) return parsed[key].length
      }
    }
    return 0
  } catch {
    // XML / comment RSS: count <item> or <entry> occurrences.
    const items = text.match(/<(?:item|entry)[\s>]/gi)
    return items ? items.length : 0
  }
}

async function probeProvider(provider) {
  const record = {
    id: provider.id,
    label: provider.label,
    tier: provider.tier,
    endpoint: provider.url,
    ok: false,
    httpStatus: 0,
    commentCount: 0,
    bytes: 0,
    latencyMs: 0,
    note: '',
    error: '',
  }
  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    assertSafePublicUrl(provider.url)
    const init = {
      method: provider.method,
      signal: controller.signal,
      redirect: 'manual',
      headers: { 'user-agent': 'GlassNews-R23-Probe/1.0 (read-only)', accept: 'application/json,application/xml,text/xml,*/*' },
    }
    if (provider.method === 'POST') {
      init.headers['content-type'] = 'application/json'
      init.body = JSON.stringify(provider.body ?? {})
    }
    const res = await fetch(provider.url, init)
    record.httpStatus = res.status
    const contentType = res.headers.get('content-type') || ''
    const buf = await res.arrayBuffer()
    record.bytes = Math.min(buf.byteLength, MAX_BYTES)
    const text = Buffer.from(buf).slice(0, MAX_BYTES).toString('utf8')
    record.commentCount = countItems(text, contentType)
    record.ok = res.status >= 200 && res.status < 400
    if (res.status >= 300 && res.status < 400) record.note = 'redirect_manual'
  } catch (error) {
    record.error = error instanceof Error ? error.message : String(error)
  } finally {
    clearTimeout(timer)
    record.latencyMs = Date.now() - started
  }
  return record
}

const out = {
  schema: 'glassnews-r23-comments-probe-v1',
  probedAt: new Date().toISOString(),
  readOnly: true,
  zeroLogin: true,
  zeroCookie: true,
  providers: [],
  loginWall: [],
}

for (const provider of PROVIDERS) {
  const record = await probeProvider(provider)
  out.providers.push(record)
  if (!wantJson) {
    console.log(`${record.id}: ok=${record.ok} status=${record.httpStatus} n=${record.commentCount} ${record.latencyMs}ms ${record.error || record.note}`)
  }
}

// Login-wall honesty: local host detection only, never sends a request.
for (const sample of LOGIN_WALL_SAMPLES) {
  const host = new URL(sample.url).hostname.toLowerCase()
  const detected = LOGIN_WALL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))
  out.loginWall.push({ platform: sample.platform, detected, sendsRequest: false })
}

const dir = fileURLToPath(new URL('../artifacts/r23/', import.meta.url))
mkdirSync(dir, { recursive: true })
writeFileSync(`${dir}/probe-comments.json`, `${JSON.stringify(out, null, 2)}\n`, 'utf8')
if (wantJson) console.log(JSON.stringify(out, null, 2))
console.log('wrote artifacts/r23/probe-comments.json')
