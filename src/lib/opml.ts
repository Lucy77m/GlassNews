import type { RssPreset } from '@/settings/schema'
import { tr } from '@/i18n/runtime'
import type {
  OpmlFeedNode,
  OpmlFolderNode,
  OpmlParseTreeResult,
  OpmlTreeNode,
} from '@/contracts/r21'

function decodeXmlEntities(value: string): string {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&#39;', "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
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

/**
 * R21：解析 OPML 2.0 嵌套文件夹树（任意深度 `<outline>` 文件夹），保留安全校验与去重，
 * 同时与 `parseOpmlUrls()` 保持向后兼容（旧调用方不受影响）。
 */
export function parseOpmlTree(xml: string): OpmlParseTreeResult {
  const source = String(xml ?? '')
  const headTitle = source.match(/<head\b[^>]*>[\s\S]*?<title\b[^>]*>([\s\S]*?)<\/title>/i)
  const headDate = source.match(/<head\b[^>]*>[\s\S]*?<dateCreated\b[^>]*>([\s\S]*?)<\/dateCreated>/i)
  const bodyMatch = source.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)
  const body = bodyMatch?.[1] ?? source
  const result: OpmlParseTreeResult = {
    title: headTitle ? decodeXmlEntities(headTitle[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim()) : 'GlassNews Subscriptions',
    ...(headDate ? { dateCreated: decodeXmlEntities(headDate[1].trim()) } : {}),
    folders: [],
    feeds: [],
    totalFeeds: 0,
    skipped: 0,
  }
  const seen = new Set<string>()
  const stack: OpmlFolderNode[] = []
  const tokenRe = /<outline\b([^>]*?)(\/?)>|<\/outline\s*>/gi
  for (const match of body.matchAll(tokenRe)) {
    const token = match[0]
    if (/^<\/outline/i.test(token)) {
      stack.pop()
      continue
    }
    const attrs = match[1] ?? ''
    const selfClosing = match[2] === '/' || /\/\s*$/.test(attrs)
    const xmlUrl = readAttr(attrs, 'xmlUrl')
    const title = (readAttr(attrs, 'title') || readAttr(attrs, 'text') || '').slice(0, 120)
    const parent = stack[stack.length - 1]
    if (xmlUrl) {
      if (!isSafeHttpUrl(xmlUrl) || seen.has(xmlUrl)) {
        result.skipped += 1
        continue
      }
      seen.add(xmlUrl)
      const feed: OpmlFeedNode = {
        kind: 'feed',
        title: title || xmlUrl,
        url: xmlUrl,
        ...(readAttr(attrs, 'htmlUrl') ? { htmlUrl: readAttr(attrs, 'htmlUrl') } : {}),
        ...(readAttr(attrs, 'category') ? { category: readAttr(attrs, 'category').slice(0, 40) } : {}),
        ...(readAttr(attrs, 'description') ? { description: readAttr(attrs, 'description').slice(0, 300) } : {}),
      }
      if (parent) parent.children.push(feed)
      else result.feeds.push(feed)
      result.totalFeeds += 1
      continue
    }
    // 无 xmlUrl 的 outline 视为文件夹；自闭合文件夹也保留为空文件夹节点
    const folder: OpmlFolderNode = {
      kind: 'folder',
      title: title || '未命名分组',
      children: [],
    }
    if (parent) parent.children.push(folder)
    else result.folders.push(folder)
    if (!selfClosing) stack.push(folder)
  }
  return result
}

export interface OpmlBuildInput {
  title?: string
  comment?: string
  groups: Array<{
    name: string
    children: OpmlTreeNode[]
  }>
  feeds?: OpmlFeedNode[]
}

function renderFeedOutline(feed: OpmlFeedNode, indent: string): string {
  const extra = [
    feed.htmlUrl ? ` htmlUrl="${escapeXmlAttr(feed.htmlUrl)}"` : '',
    feed.category ? ` category="${escapeXmlAttr(feed.category)}"` : '',
    feed.description ? ` description="${escapeXmlAttr(feed.description)}"` : '',
  ].join('')
  return `${indent}<outline type="rss" text="${escapeXmlAttr(feed.title)}" title="${escapeXmlAttr(feed.title)}" xmlUrl="${escapeXmlAttr(feed.url)}"${extra} />`
}

function renderNode(node: OpmlTreeNode, indent: string): string[] {
  if (node.kind === 'feed') return [renderFeedOutline(node, indent)]
  const lines = [`${indent}<outline text="${escapeXmlAttr(node.title)}" title="${escapeXmlAttr(node.title)}">`]
  for (const child of node.children) lines.push(...renderNode(child, `${indent}  `))
  lines.push(`${indent}</outline>`)
  return lines
}

/**
 * R21：导出 OPML 2.0 文档（嵌套分组树 + 注释元数据）。
 * 所有属性均经 XML 转义，注释内容去除 `--` 防止注释逃逸。
 */
export function buildOpmlDocumentV2(input: OpmlBuildInput): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    `    <title>${escapeXmlAttr((input.title ?? 'GlassNews Subscriptions').slice(0, 120))}</title>`,
    `    <dateCreated>${new Date().toUTCString()}</dateCreated>`,
  ]
  if (input.comment) {
    const safeComment = input.comment.replace(/--/g, '- -').replace(/[<>]/g, '').slice(0, 500)
    lines.push(`    <!-- ${safeComment} -->`)
  }
  lines.push('  </head>', '  <body>')
  for (const group of input.groups) {
    lines.push(`    <outline text="${escapeXmlAttr(group.name.slice(0, 120))}" title="${escapeXmlAttr(group.name.slice(0, 120))}">`)
    for (const child of group.children) {
      lines.push(...renderNode(child, '      '))
    }
    lines.push('    </outline>')
  }
  for (const feed of input.feeds ?? []) {
    lines.push(renderFeedOutline(feed, '    '))
  }
  lines.push('  </body>', '</opml>', '')
  return lines.join('\n')
}

export interface OpmlMigrationPack {
  format: 'glassnews-opml-pack'
  version: 1
  exportedAt: string
  opml: string
  groups: Array<{ name: string; feedCount: number }>
}

export function buildOpmlMigrationPack(input: {
  opml: string
  groups?: Array<{ name: string; feedCount: number }>
  exportedAt?: string
}): OpmlMigrationPack {
  return {
    format: 'glassnews-opml-pack',
    version: 1,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    opml: String(input.opml ?? ''),
    groups: input.groups ?? [],
  }
}

export function parseOpmlMigrationPack(
  rawJson: string,
): { ok: true; pack: OpmlMigrationPack; tree: OpmlParseTreeResult } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    return { ok: false, error: '迁移包不是有效的 JSON' }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: '迁移包格式无效' }
  }
  const rec = parsed as Record<string, unknown>
  if (rec.format !== 'glassnews-opml-pack' || rec.version !== 1 || typeof rec.opml !== 'string') {
    return { ok: false, error: '不支持的 OPML 迁移包版本或格式' }
  }
  const tree = parseOpmlTree(rec.opml)
  if (tree.totalFeeds === 0) {
    return { ok: false, error: '迁移包内没有可导入的有效订阅源' }
  }
  return {
    ok: true,
    pack: {
      format: 'glassnews-opml-pack',
      version: 1,
      exportedAt: typeof rec.exportedAt === 'string' ? rec.exportedAt : new Date().toISOString(),
      opml: rec.opml,
      groups: Array.isArray(rec.groups)
        ? rec.groups
            .filter((g): g is { name: string; feedCount: number } =>
              Boolean(g) && typeof g === 'object' && typeof (g as { name?: unknown }).name === 'string',
            )
            .map((g) => ({ name: String(g.name).slice(0, 120), feedCount: Number(g.feedCount) || 0 }))
        : [],
    },
    tree,
  }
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
