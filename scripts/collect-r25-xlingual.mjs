#!/usr/bin/env node
/** Collect bounded metadata from a reviewed public news catalog; never scores or labels.
 * Catalog: [{ url, lang:"en"|"zh", publisher, kind?:"article"|"rss" }]
 * Usage: node scripts/collect-r25-xlingual.mjs --catalog inputs.json --allow-host publisher.org --out artifacts/r25/source-metadata.json
 * Bilingual Google News RSS URL can be provided as an RSS entry on news.google.com.
 * Feed hits are leads only; verify canonical publisher pages and event identities before annotation.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { DOMParser, parseHTML } from 'linkedom'

const { values } = parseArgs({ options: {
  catalog: { type: 'string' }, out: { type: 'string' }, 'allow-host': { type: 'string', multiple: true },
} })
if (!values.catalog || !values.out || !values['allow-host']?.length) throw new Error('Require --catalog, --out and explicit --allow-host')
const hosts = new Set(values['allow-host'].map((host) => host.toLowerCase()))
const catalog = JSON.parse(readFileSync(values.catalog, 'utf8').replace(/^\uFEFF/, ''))
if (!Array.isArray(catalog) || !catalog.length || catalog.length > 400) throw new Error('Catalog must contain 1 to 400 reviewed entries')
const MAX_BYTES = 2_000_000
const compact = (value) => String(value ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/\s+/gu, ' ').trim()
function known(raw, base) {
  const url = new URL(raw, base)
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !hosts.has(url.hostname) ||
      !/^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+$/i.test(url.hostname) || /\.(?:local|internal|localhost)$/i.test(url.hostname)) {
    throw new Error('Catalog host must be explicitly enabled public HTTPS: ' + url.hostname)
  }
  url.hash = ''
  return url
}
async function get(input) {
  let url = known(input)
  for (let hops = 0; hops < 5; hops++) {
    const response = await fetch(url, {
      redirect: 'manual', signal: AbortSignal.timeout(12_000),
      headers: { 'User-Agent': 'GlassNews research metadata verifier; one pass, public articles only', Accept: 'text/html, application/rss+xml, application/xml' },
    })
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      await response.body?.cancel()
      url = known(response.headers.get('location'), url)
      continue
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      throw new Error('HTTP ' + response.status)
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8')
    let bytes = 0
    let text = ''
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.length
        if (bytes > MAX_BYTES) throw new Error('Response exceeds metadata inspection budget')
        text += decoder.decode(value, { stream: true })
      }
      text += decoder.decode()
    } finally {
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
    return { url, text }
  }
  throw new Error('Excess redirects')
}
function text(element) {
  return compact(element?.textContent)
}
function feed(raw, feedUrl) {
  const doc = new DOMParser().parseFromString(raw, 'text/xml')
  return [...doc.querySelectorAll('item,entry')].slice(0, 80).flatMap((item) => {
    const title = text(item.querySelector('title'))
    const link = item.querySelector('link')
    const url = link?.getAttribute('href') || text(link)
    if (!title || !url) return []
    let resolved
    try { resolved = new URL(url, feedUrl) } catch { return [] }
    if (resolved.protocol !== 'https:' || resolved.username || resolved.password) return []
    return [{ title, url: resolved.href, publishedAt: text(item.querySelector('pubDate,published,updated')), verification: 'feed-candidate-not-article' }]
  })
}
function article(raw, finalURL) {
  const { document: doc } = parseHTML(raw)
  const title = compact(doc.querySelector('meta[property="og:title"]')?.getAttribute('content')) ||
    text(doc.querySelector('article h1, main h1, h1')) || text(doc.querySelector('title'))
  if (!title) throw new Error('No source headline')
  const publishedAt = compact(doc.querySelector('meta[property="article:published_time"],meta[name="date"],meta[itemprop="datePublished"]')?.getAttribute('content')) ||
    compact(doc.querySelector('article time[datetime],main time[datetime]')?.getAttribute('datetime'))
  const alternate = [...doc.querySelectorAll('link[rel="alternate"][hreflang]')].flatMap((el) => {
    try {
      const url = new URL(el.getAttribute('href'), finalURL).href
      return [{ lang: el.getAttribute('hreflang'), url }]
    } catch { return [] }
  })
  return {
    url: finalURL.href, title, ...(publishedAt && Number.isFinite(Date.parse(publishedAt)) ? { publishedAt } : {}),
    alternate, verification: 'publisher-html-metadata',
  }
}
const metadata = []
const failures = []
// Sequential small groups so a catalog never floods a publisher.
for (let i = 0; i < catalog.length; i += 4) {
  const group = catalog.slice(i, i + 4)
  await Promise.all(group.map(async (entry) => {
    try {
      if (!['en', 'zh'].includes(entry.lang) || typeof entry.publisher !== 'string') throw new Error('Require language and publisher')
      const data = await get(entry.url)
      const row = entry.kind === 'rss'
        ? { url: data.url.href, candidates: feed(data.text, data.url) }
        : article(data.text, data.url)
      metadata.push({ lang: entry.lang, publisher: entry.publisher, ...row })
    } catch (error) {
      failures.push({ url: entry.url, reason: String(error?.message ?? error) })
    }
  }))
}
mkdirSync(dirname(values.out), { recursive: true })
writeFileSync(values.out, JSON.stringify({
  retrievedAt: new Date().toISOString(), metadata: metadata.sort((a, b) => a.url.localeCompare(b.url)),
  failures: failures.sort((a, b) => String(a.url).localeCompare(String(b.url))),
}, null, 2) + '\n', { flag: 'wx' })
console.log('Metadata fetched: ' + metadata.length + '/' + catalog.length + '; failed: ' + failures.length)
if (failures.length) process.exitCode = 1
