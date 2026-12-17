#!/usr/bin/env node
/**
 * R20 read-only network probe for zero-key public search feed providers
 * (Bing News RSS / Google News RSS). Writes artifacts/r20/search-probe.json.
 * Never fetches authenticated or private endpoints and never mutates source tables.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const targets = [
  {
    id: 'bing-news-rss',
    scope: 'cn-direct + global',
    url: 'https://www.bing.com/news/search?q=OpenAI&format=rss',
    headers: { accept: 'application/rss+xml, application/xml, text/xml' },
  },
  {
    id: 'google-news-rss',
    scope: 'cn-direct',
    url: 'https://news.google.com/rss/search?q=OpenAI&hl=zh-CN&gl=CN&ceid=CN:zh-Hans',
    headers: { accept: 'application/rss+xml, application/xml, text/xml' },
  },
  {
    id: 'google-news-rss-global',
    scope: 'global',
    url: 'https://news.google.com/rss/search?q=OpenAI&hl=en-US&gl=US&ceid=US:en',
    headers: { accept: 'application/rss+xml, application/xml, text/xml' },
  },
]

function pickTag(item, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i')
  const m = item.match(re)
  if (!m) return ''
  return m[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim().slice(0, 240)
}

const out = {
  schema: 'glassnews-r20-search-probe-v1',
  probedAt: new Date().toISOString(),
  platform: process.platform,
  readOnly: true,
  providers: [],
}

for (const target of targets) {
  const started = Date.now()
  const record = {
    id: target.id,
    scope: target.scope,
    urlTemplate: target.url.replace(/q=OpenAI/, 'q={query}'),
    ok: false,
    httpStatus: 0,
    latencyMs: 0,
    bytes: 0,
    contentType: '',
    itemCount: 0,
    fields: {},
    note: '',
  }
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 12_000)
    const response = await fetch(target.url, {
      headers: { ...target.headers, 'user-agent': 'GlassNews/0.1.1 (+search-probe)' },
      signal: controller.signal,
    })
    clearTimeout(timer)
    record.httpStatus = response.status
    record.contentType = response.headers.get('content-type') || ''
    const text = await response.text()
    record.bytes = Buffer.byteLength(text, 'utf8')
    const items = Array.from(text.matchAll(/<item\b[\s\S]*?<\/item>/gi), (m) => m[0])
    record.itemCount = items.length
    const first = items[0] || ''
    const link = pickTag(first, 'link')
    let linkHost = ''
    try {
      linkHost = new URL(link).hostname
    } catch {
      linkHost = ''
    }
    record.fields = {
      title: Boolean(pickTag(first, 'title')),
      link: Boolean(link),
      pubDate: Boolean(pickTag(first, 'pubDate')),
      description: Boolean(pickTag(first, 'description')),
      source: Boolean(pickTag(first, 'source') || /<source\b/i.test(first)),
    }
    record.sample = {
      title: pickTag(first, 'title'),
      pubDate: pickTag(first, 'pubDate'),
      linkHost,
    }
    record.ok = response.ok && items.length > 0 && record.fields.title && record.fields.link
  } catch (error) {
    record.note = error instanceof Error ? error.message : String(error)
  }
  record.latencyMs = Date.now() - started
  out.providers.push(record)
  console.log(`${record.id}: ok=${record.ok} status=${record.httpStatus} items=${record.itemCount} latency=${record.latencyMs}ms ${record.note}`)
}

const dir = resolve('artifacts/r20')
mkdirSync(dir, { recursive: true })
writeFileSync(resolve(dir, 'search-probe.json'), `${JSON.stringify(out, null, 2)}\n`, 'utf8')
console.log('wrote artifacts/r20/search-probe.json')
