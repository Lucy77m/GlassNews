import type { RssPreset } from '@/settings/schema'
import { tr } from '@/i18n/runtime'
import { decodeOpmlEntities, escapeOpmlXmlAttr, isSafeOpmlHttpUrl, readOpmlAttr } from './opml-tree'

export {
  buildOpmlDocumentV2,
  buildOpmlMigrationPack,
  parseOpmlMigrationPack,
  parseOpmlTree,
  type OpmlBuildInput,
  type OpmlMigrationPack,
} from './opml-tree'

function isSafeHttpUrl(raw: string): boolean {
  return isSafeOpmlHttpUrl(raw)
}

export function parseOpmlUrls(xml: string): Array<{ title: string; url: string }> {
  const seen = new Set<string>()
  const results: Array<{ title: string; url: string }> = []

  for (const match of xml.matchAll(/<outline\b([^>]*?)\/?>/gi)) {
    const attrs = match[1] ?? ''
    const url = readOpmlAttr(attrs, 'xmlUrl')
    if (!url || !isSafeHttpUrl(url) || seen.has(url)) continue
    seen.add(url)
    const title = readOpmlAttr(attrs, 'title') || readOpmlAttr(attrs, 'text') || url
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
    `      <outline type="rss" text="${escapeOpmlXmlAttr(title)}" title="${escapeOpmlXmlAttr(title)}" xmlUrl="${escapeOpmlXmlAttr(xmlUrl)}" />`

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
    groups.push(tr('common.outlineTextDomesticAndAi', { v0: cnLines.join('\n') }))
  }
  if (globalLines.length > 0) {
    groups.push(tr('common.outlineTextOverseasAndGlobal', { v0: globalLines.join('\n') }))
  }
  if (customLines.length > 0) {
    groups.push(tr('common.outlineTextCustomSubscriptionTitle', { v0: customLines.join('\n') }))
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

void decodeOpmlEntities
