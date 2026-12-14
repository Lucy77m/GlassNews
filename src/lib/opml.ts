import type { RssPreset } from '@/settings/schema'

function decodeXmlEntities(value: string): string {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&#39;', "'")
}

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim())
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function readAttr(attrs: string, name: string): string {
  const match = attrs.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))
  return decodeXmlEntities((match?.[1] ?? match?.[2] ?? '').trim())
}

export function parseOpmlUrls(xml: string): Array<{ title: string; url: string }> {
  const seen = new Set<string>()
  const results: Array<{ title: string; url: string }> = []

  for (const match of xml.matchAll(/<outline\b([^>]*?)\/?>/gi)) {
    const attrs = match[1] ?? ''
    const url = readAttr(attrs, 'xmlUrl')
    if (!url || !isSafeHttpUrl(url) || seen.has(url)) continue
    seen.add(url)
    const title = readAttr(attrs, 'title') || readAttr(attrs, 'text') || url
    results.push({ title: title.slice(0, 80), url })
  }

  return results
}

export function buildOpmlDocument(input: {
  cnRssPresets: RssPreset[]
  globalRssPresets: RssPreset[]
  customRssUrls: string[]
}): string {
  const renderOutline = (title: string, xmlUrl: string) =>
    `      <outline type="rss" text="${escapeXmlAttr(title)}" title="${escapeXmlAttr(title)}" xmlUrl="${escapeXmlAttr(xmlUrl)}" />`

  const seen = new Set<string>()
  const cnLines: string[] = []
  for (const item of input.cnRssPresets) {
    if (!item.enabled || !isSafeHttpUrl(item.url) || seen.has(item.url)) continue
    seen.add(item.url)
    cnLines.push(renderOutline(item.label, item.url))
  }

  const globalLines: string[] = []
  for (const item of input.globalRssPresets) {
    if (!item.enabled || !isSafeHttpUrl(item.url) || seen.has(item.url)) continue
    seen.add(item.url)
    globalLines.push(renderOutline(item.label, item.url))
  }

  const customLines: string[] = []
  for (const url of input.customRssUrls) {
    const trimmed = url.trim()
    if (!trimmed || !isSafeHttpUrl(trimmed) || seen.has(trimmed)) continue
    seen.add(trimmed)
    customLines.push(renderOutline(trimmed, trimmed))
  }

  const groups: string[] = []
  if (cnLines.length > 0) {
    groups.push(`    <outline text="国内与 AI 精选" title="国内与 AI 精选">\n${cnLines.join('\n')}\n    </outline>`)
  }
  if (globalLines.length > 0) {
    groups.push(`    <outline text="海外与全球 AI" title="海外与全球 AI">\n${globalLines.join('\n')}\n    </outline>`)
  }
  if (customLines.length > 0) {
    groups.push(`    <outline text="自定义订阅" title="自定义订阅">\n${customLines.join('\n')}\n    </outline>`)
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    '    <title>GlassNews Subscriptions</title>',
    `    <dateCreated>${new Date().toUTCString()}</dateCreated>`,
    '  </head>',
    '  <body>',
    ...groups,
    '  </body>',
    '</opml>',
    '',
  ].join('\n')
}
