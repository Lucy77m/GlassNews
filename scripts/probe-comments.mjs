// Zero-login, zero-cookie, read-only live probe for the 12 public comment providers (R26 W3).
// Standalone ESM so it runs in plain Node without pulling Electron/database modules.
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const wantJson = process.argv.includes('--json')
const TIMEOUT_MS = 12_000
const MAX_BYTES = 2_000_000
const USER_AGENT = 'GlassNews-R26-Probe/1.0 (read-only)'
const ACCEPT_JSON = 'application/json'
const ACCEPT_XML = 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.8'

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

function asRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function asArray(value) {
  return Array.isArray(value) ? value : []
}

function text(value) {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function positiveNumber(value) {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function parseJson(textValue) {
  try {
    return JSON.parse(textValue)
  } catch {
    return null
  }
}

async function fetchSafeText(rawUrl, { method = 'GET', headers = {}, body, timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES, maxRedirects = 3 } = {}) {
  let current = rawUrl
  const started = Date.now()
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    assertSafePublicUrl(current)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const init = {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'user-agent': USER_AGENT, accept: `${ACCEPT_JSON},${ACCEPT_XML}`, ...headers },
      }
      if (body !== undefined) init.body = body
      const res = await fetch(current, init)
      const buf = await res.arrayBuffer()
      const textValue = Buffer.from(buf).slice(0, maxBytes).toString('utf8')
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location')
        if (!location || hop === maxRedirects) throw new Error(`redirect_${res.status}`)
        current = new URL(location, current).toString()
        continue
      }
      return {
        status: res.status,
        finalUrl: current,
        headers: res.headers,
        text: textValue,
        bytes: Math.min(buf.byteLength, maxBytes),
        latencyMs: Date.now() - started,
      }
    } finally {
      clearTimeout(timer)
    }
  }
  throw new Error('too_many_redirects')
}

async function requestWithRetry(url, init = {}, { rateLimitRetries = 0 } = {}) {
  let response = null
  for (let attempt = 0; attempt <= rateLimitRetries; attempt += 1) {
    response = await fetchSafeText(url, init)
    const rateLimited = (response.status === 403 || response.status === 429) && /rate limit/i.test(response.text)
    if (!rateLimited || attempt === rateLimitRetries) {
      return { ...response, retriedOnRateLimit: attempt > 0 }
    }
    await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)))
  }
  return { ...response, retriedOnRateLimit: false }
}

function decodeXmlText(value) {
  return String(value ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim()
}

function firstFeedItem(xml) {
  const block = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/i)?.[0]
  if (!block) return null
  const title = decodeXmlText(block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '')
  const linkTag = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i)?.[1]
  const linkHref = block.match(/<link\b[^>]*\bhref=["']([^"']+)["']/i)?.[1]
  const link = decodeXmlText(linkTag || linkHref || '')
  const guid = decodeXmlText(block.match(/<guid\b[^>]*>([\s\S]*?)<\/guid>/i)?.[1] ?? '')
  const id = decodeXmlText(block.match(/<id\b[^>]*>([\s\S]*?)<\/id>/i)?.[1] ?? '')
  return { title, link, id: guid || id || link }
}

function countXmlItems(xml) {
  return (xml.match(/<(?:item|entry)\b/gi) ?? []).length
}

function countBilibiliReplies(rows) {
  let total = 0
  for (const item of asArray(rows)) {
    const row = asRecord(item)
    if (text(asRecord(row.content).message)) total += 1
    total += countBilibiliReplies(row.replies)
  }
  return total
}

function countHackerNewsChildren(rows) {
  let total = 0
  for (const item of asArray(rows)) {
    const row = asRecord(item)
    const body = text(row.text)
    if (body && body !== '[deleted]' && body !== '[dead]') total += 1
    total += countHackerNewsChildren(row.children)
  }
  return total
}

const PROVIDERS = [
  {
    id: 'v2ex',
    label: 'V2EX',
    tier: 'cn-direct',
    fallback: { sampleId: '1', sampleUrl: 'https://www.v2ex.com/t/1', sampleTitle: 'fallback_sample' },
    async discover() {
      const endpoints = [
        'https://www.v2ex.com/api/topics/latest.json',
        'https://www.v2ex.com/api/topics/hot.json',
      ]
      let lastStatus = 0
      for (const endpoint of endpoints) {
        const res = await requestWithRetry(endpoint, { headers: { referer: 'https://www.v2ex.com/', accept: ACCEPT_JSON } })
        lastStatus = res.status
        const rows = asArray(parseJson(res.text))
        const row = rows.find((item) => positiveNumber(asRecord(item).replies) > 0 && text(asRecord(item).id))
        if (row) {
          const id = text(row.id)
          return {
            discoveryUrl: endpoint,
            discoveryStatus: res.status,
            sampleId: id,
            sampleUrl: `https://www.v2ex.com/t/${id}`,
            sampleTitle: text(row.title),
            note: `latest topics with replies`,
          }
        }
      }
      throw new Error(`no_commented_topic status=${lastStatus}`)
    },
    async probe(sample) {
      const endpoint = `https://www.v2ex.com/api/replies/show.json?topic_id=${encodeURIComponent(sample.sampleId)}`
      const res = await requestWithRetry(endpoint, { headers: { referer: sample.sampleUrl, accept: ACCEPT_JSON } })
      const payload = parseJson(res.text)
      const rows = Array.isArray(payload) ? payload : asArray(asRecord(payload).replies)
      return {
        endpoint,
        method: 'GET',
        httpStatus: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        commentCount: rows.length,
        ok: res.status >= 200 && res.status < 300 && rows.length >= 0,
      }
    },
  },
  {
    id: 'sspai',
    label: '少数派 SSPai',
    tier: 'cn-direct',
    fallback: { sampleId: '1', sampleUrl: 'https://sspai.com/post/1', sampleTitle: 'fallback_sample' },
    async discover() {
      const endpoint = 'https://sspai.com/api/v1/article/hot/page/get?limit=20&offset=0'
      const res = await requestWithRetry(endpoint, { headers: { referer: 'https://sspai.com/', accept: ACCEPT_JSON } })
      const payload = parseJson(res.text)
      const rows = asArray(Array.isArray(asRecord(payload).data) ? payload.data : asRecord(asRecord(payload).data).list)
      const row = rows.find((item) => positiveNumber(asRecord(item).comment_count) > 0 && text(asRecord(item).id))
      if (!row) throw new Error(`no_commented_article status=${res.status}`)
      const id = text(row.id)
      return {
        discoveryUrl: endpoint,
        discoveryStatus: res.status,
        sampleId: id,
        sampleUrl: `https://sspai.com/post/${id}`,
        sampleTitle: text(row.title),
      }
    },
    async probe(sample) {
      const endpoint = `https://sspai.com/api/v1/comment/user/article/hot/page/get?article_id=${encodeURIComponent(sample.sampleId)}&limit=20&offset=0`
      const res = await requestWithRetry(endpoint, { headers: { referer: sample.sampleUrl, accept: ACCEPT_JSON } })
      const payload = asRecord(parseJson(res.text))
      const data = asRecord(payload.data)
      const rows = Array.isArray(payload.data)
        ? payload.data
        : asArray(data.list ?? data.comments ?? payload.list)
      return {
        endpoint,
        method: 'GET',
        httpStatus: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        commentCount: rows.length,
        ok: res.status >= 200 && res.status < 300 && Boolean(parseJson(res.text)),
      }
    },
  },
  {
    id: 'juejin',
    label: '掘金 Juejin',
    tier: 'cn-direct',
    fallback: { sampleId: '70000000000000000001', sampleUrl: 'https://juejin.cn/post/70000000000000000001', sampleTitle: 'fallback_sample' },
    async discover() {
      const endpoint = 'https://api.juejin.cn/content_api/v1/content/article_rank?category_id=1&type=hot&aid=2608'
      const res = await requestWithRetry(endpoint, { headers: { referer: 'https://juejin.cn/', accept: ACCEPT_JSON } })
      const payload = asRecord(parseJson(res.text))
      const rows = asArray(payload.data)
      const row = rows.find((item) => {
        const content = asRecord(asRecord(item).content)
        const counter = asRecord(asRecord(item).content_counter)
        return positiveNumber(counter.comment_count) > 0 && text(content.content_id)
      })
      if (!row) throw new Error(`no_commented_article status=${res.status}`)
      const content = asRecord(row.content)
      const id = text(content.content_id)
      return {
        discoveryUrl: endpoint,
        discoveryStatus: res.status,
        sampleId: id,
        sampleUrl: `https://juejin.cn/post/${id}`,
        sampleTitle: text(content.title),
      }
    },
    async probe(sample) {
      const endpoint = 'https://api.juejin.cn/interact_api/v1/comment/list'
      const res = await requestWithRetry(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://juejin.cn',
          referer: sample.sampleUrl,
          accept: ACCEPT_JSON,
        },
        body: JSON.stringify({
          item_id: sample.sampleId,
          item_type: 2,
          cursor: '0',
          limit: 20,
          sort: 0,
          client_type: 2608,
        }),
      })
      const payload = asRecord(parseJson(res.text))
      const rows = Array.isArray(payload.data) ? payload.data : asArray(asRecord(payload.data).comments)
      const errNo = Number(payload.err_no ?? 0)
      return {
        endpoint,
        method: 'POST',
        httpStatus: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        commentCount: rows.length,
        ok: res.status >= 200 && res.status < 300 && Number.isFinite(errNo) && errNo === 0,
        ...(Number.isFinite(errNo) && errNo !== 0 ? { error: `api_err_no_${errNo}` } : {}),
      }
    },
  },
  {
    id: 'thepaper',
    label: '澎湃新闻 ThePaper',
    tier: 'cn-direct',
    fallback: { sampleId: '1', sampleUrl: 'https://www.thepaper.cn/newsDetail_forward_1', sampleTitle: 'fallback_sample' },
    async discover() {
      const discoveryUrl = 'https://api.thepaper.cn/contentapi/wwwIndex/rightSidebar'
      const sidebarRes = await requestWithRetry(discoveryUrl, { headers: { referer: 'https://www.thepaper.cn/', accept: ACCEPT_JSON } })
      const root = asRecord(parseJson(sidebarRes.text))
      const data = asRecord(root.data)
      const candidates = []
      const seen = new Set()
      for (const value of Object.values(data)) {
        if (!Array.isArray(value)) continue
        for (const item of value.slice(0, 12)) {
          const row = asRecord(item)
          const id = text(row.contId)
          if (!id || seen.has(id)) continue
          seen.add(id)
          candidates.push({ id, title: text(row.name) })
        }
      }
      const endpoint = 'https://api.thepaper.cn/comment/news/comment/talkList'
      let scanned = 0
      let lastError = ''
      for (const candidate of candidates.slice(0, 10)) {
        scanned += 1
        try {
          const res = await requestWithRetry(endpoint, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: 'https://www.thepaper.cn', referer: 'https://www.thepaper.cn/', accept: ACCEPT_JSON },
            body: JSON.stringify({ contId: candidate.id, pageSize: 20, pageNum: 1 }),
            timeoutMs: 8000,
          })
          const payload = asRecord(parseJson(res.text))
          const talk = asRecord(payload.data)
          if (Number(payload.code) === 200 && asArray(talk.list).length > 0) {
            return {
              discoveryUrl,
              discoveryStatus: sidebarRes.status,
              sampleId: candidate.id,
              sampleUrl: `https://www.thepaper.cn/newsDetail_forward_${candidate.id}`,
              sampleTitle: candidate.title,
              note: `scanned ${scanned} latest sidebar items`,
            }
          }
        } catch (error) {
          lastError = error instanceof Error ? error.message : String(error)
        }
      }
      throw new Error(`no_recent_article_with_comments scanned=${scanned} status=${sidebarRes.status} ${lastError}`.trim())
    },
    async probe(sample) {
      const endpoint = 'https://api.thepaper.cn/comment/news/comment/talkList'
      const res = await requestWithRetry(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://www.thepaper.cn', referer: sample.sampleUrl, accept: ACCEPT_JSON },
        body: JSON.stringify({ contId: sample.sampleId, pageSize: 20, pageNum: 1 }),
      })
      const payload = asRecord(parseJson(res.text))
      const data = asRecord(payload.data)
      const rows = asArray(data.list ?? data.comments ?? data.talkList)
      const code = Number(payload.code)
      return {
        endpoint,
        method: 'POST',
        httpStatus: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        commentCount: rows.length,
        ok: res.status >= 200 && res.status < 300 && code === 200,
        ...(code !== 200 ? { error: `api_code_${Number.isFinite(code) ? code : 'unknown'}` } : {}),
      }
    },
  },
  {
    id: 'dongqiudi',
    label: '懂球帝 Dongqiudi',
    tier: 'cn-direct',
    fallback: { sampleId: '1', sampleUrl: 'https://www.dongqiudi.com/articles/1', sampleTitle: 'fallback_sample' },
    async discover() {
      const endpoint = 'https://api.dongqiudi.com/app/tabs/android/1.json'
      const res = await requestWithRetry(endpoint, { headers: { referer: 'https://www.dongqiudi.com/', accept: ACCEPT_JSON } })
      const payload = asRecord(parseJson(res.text))
      const rows = [...asArray(payload.articles), ...asArray(payload.recommend)]
      const row = rows.find((item) => positiveNumber(asRecord(item).comments_total) > 0 && text(asRecord(item).id))
      if (!row) throw new Error(`no_commented_article status=${res.status}`)
      const id = text(row.id)
      return {
        discoveryUrl: endpoint,
        discoveryStatus: res.status,
        sampleId: id,
        sampleUrl: `https://www.dongqiudi.com/articles/${id}`,
        sampleTitle: text(row.title),
      }
    },
    async probe(sample) {
      const endpoint = `https://api.dongqiudi.com/v2/article/${encodeURIComponent(sample.sampleId)}/comment?size=20&page=1`
      const res = await requestWithRetry(endpoint, { headers: { referer: 'https://www.dongqiudi.com/', accept: ACCEPT_JSON } })
      const payload = asRecord(parseJson(res.text))
      const data = asRecord(payload.data)
      const rows = asArray(data.comment_list ?? data.comments ?? data.list)
      return {
        endpoint,
        method: 'GET',
        httpStatus: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        commentCount: rows.length,
        ok: res.status >= 200 && res.status < 300 && Boolean(parseJson(res.text)),
      }
    },
  },
  {
    id: 'bilibili',
    label: 'B站热门',
    tier: 'cn-direct',
    fallback: { sampleId: '1', sampleUrl: 'https://www.bilibili.com/video/av1', sampleTitle: 'fallback_sample' },
    async discover() {
      const endpoint = 'https://api.bilibili.com/x/web-interface/popular?ps=20&pn=1'
      const res = await requestWithRetry(endpoint, { headers: { referer: 'https://www.bilibili.com/', accept: ACCEPT_JSON } })
      const payload = asRecord(parseJson(res.text))
      const data = asRecord(payload.data)
      const rows = asArray(data.list)
      const row = rows.find((item) => positiveNumber(asRecord(asRecord(item).stat).reply) > 0 && text(asRecord(item).aid))
      if (!row) throw new Error(`no_commented_video status=${res.status} code=${payload.code}`)
      const aid = text(row.aid)
      const bvid = text(row.bvid)
      return {
        discoveryUrl: endpoint,
        discoveryStatus: res.status,
        sampleId: aid,
        sampleUrl: bvid ? `https://www.bilibili.com/video/${bvid}` : `https://www.bilibili.com/video/av${aid}`,
        sampleTitle: text(row.title),
      }
    },
    async probe(sample) {
      const endpoint = `https://api.bilibili.com/x/v2/reply?type=1&oid=${encodeURIComponent(sample.sampleId)}&sort=2&pn=1&ps=20`
      const res = await requestWithRetry(endpoint, { headers: { referer: sample.sampleUrl, accept: ACCEPT_JSON } })
      const payload = asRecord(parseJson(res.text))
      const code = Number(payload.code)
      const data = asRecord(payload.data)
      const commentCount = countBilibiliReplies(data.replies)
      return {
        endpoint,
        method: 'GET',
        httpStatus: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        commentCount,
        ok: res.status >= 200 && res.status < 300 && code === 0,
        ...(code !== 0 ? { error: `api_code_${Number.isFinite(code) ? code : 'unknown'}` } : {}),
      }
    },
  },
  {
    id: 'hackernews',
    label: 'Hacker News',
    tier: 'standard',
    fallback: { sampleId: '1', sampleUrl: 'https://news.ycombinator.com/item?id=1', sampleTitle: 'fallback_sample' },
    async discover() {
      const endpoint = 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=20'
      const res = await requestWithRetry(endpoint, { headers: { referer: 'https://news.ycombinator.com/', accept: ACCEPT_JSON } })
      const payload = asRecord(parseJson(res.text))
      const hits = asArray(payload.hits)
      const row = hits.find((item) => positiveNumber(asRecord(item).num_comments) > 0 && text(asRecord(item).objectID))
      if (!row) throw new Error(`no_commented_story status=${res.status}`)
      const id = text(row.objectID)
      return {
        discoveryUrl: endpoint,
        discoveryStatus: res.status,
        sampleId: id,
        sampleUrl: `https://news.ycombinator.com/item?id=${id}`,
        sampleTitle: text(row.title),
      }
    },
    async probe(sample) {
      const endpoint = `https://hn.algolia.com/api/v1/items/${encodeURIComponent(sample.sampleId)}`
      const res = await requestWithRetry(endpoint, { headers: { referer: sample.sampleUrl, accept: ACCEPT_JSON } })
      const payload = asRecord(parseJson(res.text))
      const commentCount = countHackerNewsChildren(payload.children)
      return {
        endpoint,
        method: 'GET',
        httpStatus: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        commentCount,
        ok: res.status >= 200 && res.status < 300 && Boolean(parseJson(res.text)),
      }
    },
  },
  {
    id: 'lobsters',
    label: 'Lobsters',
    tier: 'global',
    fallback: { sampleId: 'abc123', sampleUrl: 'https://lobste.rs/s/abc123', sampleTitle: 'fallback_sample' },
    async discover() {
      const endpoint = 'https://lobste.rs/hottest.json'
      const res = await requestWithRetry(endpoint, { headers: { referer: 'https://lobste.rs/', accept: ACCEPT_JSON } })
      const rows = asArray(parseJson(res.text))
      const row = rows.find((item) => positiveNumber(asRecord(item).comment_count) > 0 && text(asRecord(item).short_id))
      if (!row) throw new Error(`no_commented_story status=${res.status}`)
      const id = text(row.short_id)
      return {
        discoveryUrl: endpoint,
        discoveryStatus: res.status,
        sampleId: id,
        sampleUrl: `https://lobste.rs/s/${id}`,
        sampleTitle: text(row.title),
      }
    },
    async probe(sample) {
      const endpoint = `https://lobste.rs/s/${encodeURIComponent(sample.sampleId)}.json`
      const res = await requestWithRetry(endpoint, { headers: { referer: sample.sampleUrl, accept: ACCEPT_JSON } })
      const payload = asRecord(parseJson(res.text))
      const rows = asArray(payload.comments)
      return {
        endpoint,
        method: 'GET',
        httpStatus: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        commentCount: rows.length,
        ok: res.status >= 200 && res.status < 300 && Boolean(parseJson(res.text)),
      }
    },
  },
  {
    id: 'devto',
    label: 'DEV.to',
    tier: 'global',
    fallback: { sampleId: '1', sampleUrl: 'https://dev.to/', sampleTitle: 'fallback_sample' },
    async discover() {
      const endpoint = 'https://dev.to/api/articles?top=1&per_page=20'
      const res = await requestWithRetry(endpoint, { headers: { accept: ACCEPT_JSON } })
      const rows = asArray(parseJson(res.text))
      const row = rows.find((item) => positiveNumber(asRecord(item).comments_count) > 0 && text(asRecord(item).id))
      if (!row) throw new Error(`no_commented_article status=${res.status}`)
      const id = text(row.id)
      return {
        discoveryUrl: endpoint,
        discoveryStatus: res.status,
        sampleId: id,
        sampleUrl: text(row.url) || `https://dev.to/`,
        sampleTitle: text(row.title),
      }
    },
    async probe(sample) {
      const endpoint = `https://dev.to/api/comments?a_id=${encodeURIComponent(sample.sampleId)}`
      const res = await requestWithRetry(endpoint, { headers: { referer: sample.sampleUrl, accept: ACCEPT_JSON } })
      const rows = asArray(parseJson(res.text))
      return {
        endpoint,
        method: 'GET',
        httpStatus: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        commentCount: rows.length,
        ok: res.status >= 200 && res.status < 300 && Array.isArray(parseJson(res.text)),
      }
    },
  },
  {
    id: 'lemmy',
    label: 'Lemmy',
    tier: 'global',
    fallback: { sampleId: '1', sampleUrl: 'https://lemmy.ml/post/1', sampleTitle: 'fallback_sample' },
    async discover() {
      const endpoint = 'https://lemmy.ml/api/v3/post/list?sort=TopDay&limit=20'
      const res = await requestWithRetry(endpoint, { headers: { referer: 'https://lemmy.ml/', accept: ACCEPT_JSON } })
      const payload = asRecord(parseJson(res.text))
      const rows = asArray(payload.posts)
      const row = rows.find((item) => positiveNumber(asRecord(asRecord(item).counts).comments) > 0 && text(asRecord(asRecord(item).post).id))
      if (!row) throw new Error(`no_commented_post status=${res.status}`)
      const post = asRecord(row.post)
      const id = text(post.id)
      return {
        discoveryUrl: endpoint,
        discoveryStatus: res.status,
        sampleId: id,
        sampleUrl: `https://lemmy.ml/post/${id}`,
        sampleTitle: text(post.name),
      }
    },
    async probe(sample) {
      const endpoint = `https://lemmy.ml/api/v3/comment/list?post_id=${encodeURIComponent(sample.sampleId)}&sort=Top&max_depth=3&limit=50`
      const res = await requestWithRetry(endpoint, { headers: { referer: sample.sampleUrl, accept: ACCEPT_JSON } })
      const payload = asRecord(parseJson(res.text))
      const rows = asArray(payload.comments)
      return {
        endpoint,
        method: 'GET',
        httpStatus: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        commentCount: rows.length,
        ok: res.status >= 200 && res.status < 300 && Boolean(parseJson(res.text)),
      }
    },
  },
  {
    id: 'github',
    label: 'GitHub Issues',
    tier: 'standard',
    fallback: { sampleId: 'octocat/Hello-World#1', sampleUrl: 'https://github.com/octocat/Hello-World/issues/1', sampleTitle: 'fallback_sample' },
    async discover() {
      const endpoint = 'https://api.github.com/repos/microsoft/vscode/issues?state=all&sort=comments&direction=desc&per_page=20'
      const res = await requestWithRetry(endpoint, {
        headers: {
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          referer: 'https://github.com/microsoft/vscode',
        },
      }, { rateLimitRetries: 4 })
      if (res.status === 403 || res.status === 429) throw new Error(`rate_limited status=${res.status}`)
      const rows = asArray(parseJson(res.text))
      const row = rows.find((item) => !asRecord(item).pull_request && positiveNumber(asRecord(item).comments) > 0 && text(asRecord(item).number))
      if (!row) throw new Error(`no_commented_issue status=${res.status}`)
      const number = text(row.number)
      return {
        discoveryUrl: endpoint,
        discoveryStatus: res.status,
        sampleId: `microsoft/vscode#${number}`,
        sampleUrl: `https://github.com/microsoft/vscode/issues/${number}`,
        sampleTitle: text(row.title),
        ...(res.retriedOnRateLimit ? { note: 'retried_on_rate_limit' } : {}),
      }
    },
    async probe(sample) {
      const match = sample.sampleId.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d+)$/)
      if (!match) throw new Error('invalid_sample_id')
      const [, owner, repo, number] = match
      const endpoint = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${number}/comments?per_page=50`
      const res = await requestWithRetry(endpoint, {
        headers: {
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          referer: `https://github.com/${owner}/${repo}`,
        },
      }, { rateLimitRetries: 4 })
      const rows = Array.isArray(parseJson(res.text)) ? parseJson(res.text) : []
      const rateLimited = (res.status === 403 || res.status === 429) && /rate limit/i.test(res.text)
      return {
        endpoint,
        method: 'GET',
        httpStatus: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        commentCount: rows.length,
        ok: res.status >= 200 && res.status < 300 && Array.isArray(parseJson(res.text)),
        ...(rateLimited ? { error: 'rate_limited' } : {}),
        ...(res.retriedOnRateLimit ? { note: 'retried_on_rate_limit' } : {}),
      }
    },
  },
  {
    id: 'commentrss',
    label: '评论 RSS',
    tier: 'standard',
    fallback: { sampleId: 'fallback_sample', sampleUrl: 'https://ma.tt/', sampleTitle: 'fallback_sample', commentFeedUrl: 'https://ma.tt/comments/feed/' },
    async discover() {
      const endpoint = 'https://ma.tt/feed/'
      const res = await requestWithRetry(endpoint, { headers: { accept: ACCEPT_XML } })
      const item = firstFeedItem(res.text)
      if (!item) throw new Error(`empty_discovery_feed status=${res.status}`)
      return {
        discoveryUrl: endpoint,
        discoveryStatus: res.status,
        sampleId: item.id || 'latest',
        sampleUrl: item.link || 'https://ma.tt/',
        sampleTitle: item.title,
        commentFeedUrl: 'https://ma.tt/comments/feed/',
      }
    },
    async probe(sample) {
      const endpoint = sample.commentFeedUrl || 'https://ma.tt/comments/feed/'
      const res = await requestWithRetry(endpoint, { headers: { accept: ACCEPT_XML } })
      const commentCount = countXmlItems(res.text)
      const latest = firstFeedItem(res.text)
      return {
        endpoint,
        method: 'GET',
        httpStatus: res.status,
        bytes: res.bytes,
        latencyMs: res.latencyMs,
        commentCount,
        ok: res.status >= 200 && res.status < 300 && commentCount >= 0,
        ...(latest?.id ? { note: `latest_feed_item=${latest.id.slice(0, 80)}` } : {}),
      }
    },
  },
]

async function probeProvider(provider) {
  const record = {
    id: provider.id,
    label: provider.label,
    tier: provider.tier,
    discoveryUrl: '',
    discoveryStatus: 0,
    sampleId: '',
    sampleUrl: '',
    sampleTitle: '',
    sampleSource: 'discovered',
    fallbackSample: false,
    endpoint: '',
    method: '',
    httpStatus: 0,
    ok: false,
    pass: false,
    commentCount: 0,
    bytes: 0,
    latencyMs: 0,
    note: '',
    error: '',
  }
  let sample = null
  try {
    const discovered = await provider.discover()
    record.discoveryUrl = discovered.discoveryUrl ?? ''
    record.discoveryStatus = discovered.discoveryStatus ?? 0
    sample = { ...discovered }
    record.sampleId = discovered.sampleId ?? ''
    record.sampleUrl = discovered.sampleUrl ?? ''
    record.sampleTitle = discovered.sampleTitle ?? ''
    if (discovered.note) record.note = discovered.note
  } catch (error) {
    record.sampleSource = 'fallback_sample'
    record.fallbackSample = true
    record.note = `fallback_sample: ${error instanceof Error ? error.message : String(error)}`
    sample = { ...provider.fallback }
    record.sampleId = sample.sampleId ?? ''
    record.sampleUrl = sample.sampleUrl ?? ''
    record.sampleTitle = sample.sampleTitle ?? ''
  }
  try {
    const result = await provider.probe(sample)
    record.endpoint = result.endpoint ?? ''
    record.method = result.method ?? ''
    record.httpStatus = result.httpStatus ?? 0
    record.ok = Boolean(result.ok)
    record.commentCount = result.commentCount ?? 0
    record.bytes = result.bytes ?? 0
    record.latencyMs = result.latencyMs ?? 0
    if (result.note) record.note = record.note ? `${record.note}; ${result.note}` : result.note
    if (result.error) record.error = result.error
    if (result.ok === false && !record.error) record.error = `http_${record.httpStatus}`
  } catch (error) {
    record.error = error instanceof Error ? error.message : String(error)
  }
  // R26 W3: zero comments are NOT a pass, and fallback samples are never counted as real discovery passes.
  record.pass = record.ok && record.commentCount > 0 && record.sampleSource === 'discovered'
  return record
}

const out = {
  schema: 'glassnews-r26-comments-probe-v1',
  probedAt: new Date().toISOString(),
  readOnly: true,
  zeroLogin: true,
  zeroCookie: true,
  summary: {
    total: 0,
    passed: 0,
    failed: 0,
    fallbackSamples: 0,
    zeroCommentProviders: [],
  },
  providers: [],
  loginWall: [],
}

for (const provider of PROVIDERS) {
  const record = await probeProvider(provider)
  out.providers.push(record)
  if (!wantJson) {
    console.log(
      `${record.id}: ${record.pass ? 'PASS' : 'FAIL'} status=${record.httpStatus} n=${record.commentCount} ` +
      `source=${record.sampleSource} id=${record.sampleId} ${record.latencyMs}ms ${record.error || record.note}`,
    )
  }
}

out.summary.total = out.providers.length
out.summary.passed = out.providers.filter((item) => item.pass).length
out.summary.failed = out.summary.total - out.summary.passed
out.summary.fallbackSamples = out.providers.filter((item) => item.fallbackSample).length
out.summary.zeroCommentProviders = out.providers.filter((item) => item.commentCount === 0).map((item) => item.id)

// Login-wall honesty: local host detection only, never sends a request.
for (const sample of LOGIN_WALL_SAMPLES) {
  const host = new URL(sample.url).hostname.toLowerCase()
  const detected = LOGIN_WALL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))
  out.loginWall.push({ platform: sample.platform, detected, sendsRequest: false })
}

const dir = fileURLToPath(new URL('../artifacts/r26/', import.meta.url))
mkdirSync(dir, { recursive: true })
writeFileSync(`${dir}/probe-comments-r26.json`, `${JSON.stringify(out, null, 2)}\n`, 'utf8')
if (wantJson) console.log(JSON.stringify(out, null, 2))
console.log(`wrote artifacts/r26/probe-comments-r26.json (passed ${out.summary.passed}/${out.summary.total}, fallback_samples ${out.summary.fallbackSamples})`)
