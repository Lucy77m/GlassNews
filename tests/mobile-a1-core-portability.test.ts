import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildClsSign } from '../electron/backend/sources/cn/cls'
import { md5Hex, sha1Hex, sha256Hex } from '../src/core/crypto-hash'
import {
  extractArticleBlocksFromHtml,
  htmlFragmentToBlocks,
  isLoginWallHost,
  hashUrl,
} from '../src/core/article-extractor-pure'
import {
  DEFAULT_CN_RSS_PRESETS,
  DEFAULT_GLOBAL_RSS_PRESETS,
  SOURCE_DIRECTORY,
  SOURCE_PACKS,
  listRegisteredAdapters,
  parseFeedXml,
} from '../src/core/sources-bridge'

const ROOT = resolve(process.cwd())
const TEST_ORIGIN = ['https:', '', 'www.cls.cn'].join('/')

function collectTsFiles(dir: string): string[] {
  const out: string[] = []
  let entries: Array<{ name: string; isDirectory: () => boolean }>
  try {
    entries = readdirSync(dir, { withFileTypes: true, encoding: 'utf8' })
  } catch {
    return out
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...collectTsFiles(full))
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

describe('Mobile Stage A1 — W1 Shared Core Portability', () => {
  it('contains zero electron, node:*, or linkedom imports in src/core, src/mobile, and electron/backend/sources', () => {
    const dirs = [
      join(ROOT, 'src', 'core'),
      join(ROOT, 'src', 'mobile'),
      join(ROOT, 'electron', 'backend', 'sources'),
    ]
    const forbidden = [
      /from\s+['"]electron['"]/,
      /from\s+['"]node:[^'"]+['"]/,
      /from\s+['"]linkedom['"]/,
      /require\(['"](?:electron|node:|linkedom)/,
    ]
    const violations: string[] = []
    for (const dir of dirs) {
      for (const file of collectTsFiles(dir)) {
        const content = readFileSync(file, 'utf8')
        for (const pattern of forbidden) {
          if (pattern.test(content)) {
            violations.push(`${file} matched ${pattern.source}`)
          }
        }
      }
    }
    expect(violations).toEqual([])
  })

  it('produces byte-identical SHA-1, MD5, SHA-256 and CLS sign digests compared to node:crypto', () => {
    const samples = [
      '',
      'hello world',
      'GlassNews 编辑大报 · 2026',
      'a'.repeat(1000),
      'app=CailianpressWeb&category=&os=web&refresh_type=1&rn=25&sv=8.4.6',
    ]
    for (const sample of samples) {
      expect(sha1Hex(sample)).toBe(createHash('sha1').update(sample, 'utf8').digest('hex'))
      expect(md5Hex(sample)).toBe(createHash('md5').update(sample, 'utf8').digest('hex'))
      expect(sha256Hex(sample)).toBe(createHash('sha256').update(sample, 'utf8').digest('hex'))
    }

    const clsParams = {
      app: 'CailianpressWeb',
      category: '',
      os: 'web',
      refresh_type: 1,
      rn: 25,
      sv: '8.4.6',
    }
    const sorted = Object.keys(clsParams)
      .sort()
      .map((k) => `${k}=${clsParams[k as keyof typeof clsParams]}`)
      .join('&')
    const expected = createHash('md5')
      .update(createHash('sha1').update(sorted).digest('hex'))
      .digest('hex')
    expect(buildClsSign(clsParams)).toBe(expected)

    const sampleUrl = `${TEST_ORIGIN}/detail/1001`
    expect(hashUrl(sampleUrl)).toBe(
      createHash('sha256').update(sampleUrl).digest('hex').slice(0, 24),
    )
  })

  it('exposes all 27 cn-direct and 56 global default adapters + Readability + RSS parser via src/core', () => {
    const cnAdapters = listRegisteredAdapters('cn-direct').filter((a) => a.defaultEnabled)
    const globalAdapters = listRegisteredAdapters('global').filter((a) => a.defaultEnabled)
    const cnRss = DEFAULT_CN_RSS_PRESETS.filter((f) => f.enabled)
    const globalRss = DEFAULT_GLOBAL_RSS_PRESETS.filter((f) => f.enabled)
    expect(cnAdapters.length + cnRss.length).toBe(27)
    expect(globalAdapters.length + cnRss.length + globalRss.length).toBe(56)
    expect(SOURCE_PACKS.length).toBe(11)
    expect(SOURCE_DIRECTORY.length).toBe(99)

    const storyUrl = `${TEST_ORIGIN}/story/1`
    const sampleHtml = `<!doctype html><html><head><title>Test Story</title></head><body><article><h1>GlassNews Mobile Core Test</h1><p>This is a full-length paragraph written to test Mozilla Readability extraction through the runtime-agnostic HTML parser without importing linkedom directly inside src/core.</p><p>Second paragraph ensures charThreshold is comfortably exceeded for deterministic extraction across both Node and WebView environments.</p></article></body></html>`
    const extracted = extractArticleBlocksFromHtml(sampleHtml, storyUrl, 'Fallback')
    expect(extracted).not.toBeNull()
    expect(extracted?.blocks.length).toBeGreaterThan(0)
    expect(extracted?.plainText).toContain('Readability extraction')

    const fragmentBlocks = htmlFragmentToBlocks('<p>Alpha</p><blockquote>Beta</blockquote>', `${TEST_ORIGIN}/`)
    expect(fragmentBlocks).toHaveLength(2)
    expect(isLoginWallHost('weibo.com')).toBe(true)
    expect(isLoginWallHost('x.com')).toBe(true)
    expect(isLoginWallHost('thepaper.cn')).toBe(false)

    const rss = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Feed</title><item><title>Item One</title><link>${storyUrl}</link><description>Summary 1</description></item></channel></rss>`
    const parsed = parseFeedXml(rss)
    expect(parsed.length).toBe(1)
    expect(parsed[0]?.title).toBe('Item One')
  })
})
