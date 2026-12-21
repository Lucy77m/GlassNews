import type { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import type {
  BroadsheetExportKind,
  BroadsheetHtmlRequest,
  BroadsheetHtmlResult,
  BroadsheetPdfRequest,
  BroadsheetPdfResult,
} from '../../src/contracts/r21'
import type { DbRow } from './database'
import { getDailyBriefing } from './briefing'
import { readBriefingPreview } from './briefing-scope'
import { generateWeeklyReview, getWeeklyReview } from './weekly-review'
import { buildArticleDeepLink, buildTopicDeepLink } from '../deep-link-format'
import { registerExportWindow } from './export-window-registry'

export const BROADSHEET_PAPER_THEMES = [
  'studio-white',
  'ivory-carbon',
  'newsprint-burgundy',
  'stone-pine',
  'charcoal-ink',
] as const
export type BroadsheetPaperTheme = (typeof BROADSHEET_PAPER_THEMES)[number]

export interface BroadsheetRenderItem {
  title: string
  meta?: string
  body?: string
  url?: string
}

export interface BroadsheetRenderSection {
  heading?: string
  paragraphs?: string[]
  items?: BroadsheetRenderItem[]
}

export interface BroadsheetRenderInput {
  kind: BroadsheetExportKind
  title: string
  subtitle?: string
  dateLine: string
  lead?: string
  paperTheme?: BroadsheetPaperTheme
  language?: 'zh-CN' | 'en-US' | 'ja-JP' | 'ko-KR'
  sections: BroadsheetRenderSection[]
  footerNote?: string
  deepLink?: string
}

/** 100% HTML 转义（含引号），所有文本与属性值都必须经过此函数。 */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function safeHttpHref(raw: string | undefined): string | null {
  if (!raw) return null
  try {
    const parsed = new URL(raw.trim())
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null
  } catch {
    return null
  }
}

const THEME_TOKENS: Record<BroadsheetPaperTheme, { bg: string; paper: string; ink: string; muted: string; rule: string; accent: string }> = {
  'studio-white': { bg: '#eceef1', paper: '#fafafa', ink: '#111214', muted: '#5b5f66', rule: '#c9cdd3', accent: '#8a1c1c' },
  'ivory-carbon': { bg: '#e6e2da', paper: '#f7f4ee', ink: '#161513', muted: '#5f5a52', rule: '#cfc7ba', accent: '#7a4a16' },
  'newsprint-burgundy': { bg: '#e7dcd2', paper: '#f6eee6', ink: '#1a1514', muted: '#66574f', rule: '#d2c1b4', accent: '#7d1f2d' },
  'stone-pine': { bg: '#dfe4e0', paper: '#f1f3ef', ink: '#141916', muted: '#4f5c54', rule: '#bfc9c1', accent: '#1f5a44' },
  'charcoal-ink': { bg: '#0e0e0d', paper: '#171716', ink: '#ece8e0', muted: '#b4aea2', rule: '#3a3833', accent: '#c9a56a' },
}

function themeCss(): string {
  const blocks: string[] = []
  for (const theme of BROADSHEET_PAPER_THEMES) {
    const t = THEME_TOKENS[theme]
    blocks.push(
      `[data-paper="${theme}"]{--gn-bg:${t.bg};--gn-paper:${t.paper};--gn-ink:${t.ink};--gn-muted:${t.muted};--gn-rule:${t.rule};--gn-accent:${t.accent}}`,
    )
  }
  return blocks.join('\n')
}

function baseCss(): string {
  return `${themeCss()}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:var(--gn-bg);color:var(--gn-ink);font-family:Georgia,"Times New Roman","Noto Serif SC","Songti SC",serif;line-height:1.72;-webkit-font-smoothing:antialiased}
.sheet{max-width:860px;margin:32px auto;padding:56px 64px 64px;background:var(--gn-paper);box-shadow:0 18px 50px rgba(0,0,0,.14);border-top:4px solid var(--gn-ink)}
.masthead{border-bottom:2px solid var(--gn-ink);padding-bottom:18px;margin-bottom:28px}
.kicker{font-family:"Helvetica Neue",Arial,sans-serif;font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:var(--gn-accent);margin-bottom:10px}
h1{font-size:44px;line-height:1.12;margin:0 0 12px;letter-spacing:-.01em;font-weight:700}
.subtitle{font-size:17px;color:var(--gn-muted);margin:0 0 8px}
.dateline{font-family:"Helvetica Neue",Arial,sans-serif;font-size:12px;letter-spacing:.12em;color:var(--gn-muted);text-transform:uppercase}
.lead{font-size:19px;line-height:1.65;border-left:3px solid var(--gn-accent);padding:4px 0 4px 18px;margin:26px 0 34px;color:var(--gn-ink)}
section{margin:0 0 34px;break-inside:avoid-page}
h2{font-size:22px;margin:0 0 14px;padding-bottom:6px;border-bottom:1px solid var(--gn-rule);letter-spacing:.01em}
h3{font-size:17px;margin:0 0 6px}
p{margin:0 0 14px;font-size:16px}
.meta{font-family:"Helvetica Neue",Arial,sans-serif;font-size:11px;letter-spacing:.08em;color:var(--gn-muted);text-transform:uppercase;margin:0 0 6px}
.item{padding:14px 0;border-bottom:1px solid var(--gn-rule);break-inside:avoid-page}
.item:last-child{border-bottom:0}
.item a{color:inherit;text-decoration:none;border-bottom:1px solid var(--gn-rule)}
.item a:hover{border-bottom-color:var(--gn-accent)}
.body-text{font-size:15px;color:var(--gn-muted);margin:6px 0 0}
.body-text p{font-size:15px;margin:0 0 10px}
blockquote{margin:14px 0;padding:2px 0 2px 16px;border-left:2px solid var(--gn-rule);color:var(--gn-muted)}
pre{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;white-space:pre-wrap;background:rgba(127,127,127,.08);padding:12px 14px;border-radius:4px;overflow-wrap:anywhere}
footer{margin-top:40px;padding-top:16px;border-top:1px solid var(--gn-rule);font-family:"Helvetica Neue",Arial,sans-serif;font-size:11px;color:var(--gn-muted);letter-spacing:.04em}
.deeplink{color:var(--gn-accent);text-decoration:underline;margin-right:8px}
@media print{
  body{background:#fff}
  .sheet{max-width:none;margin:0;padding:0;box-shadow:none;border-top:3px solid #111}
  @page{margin:18mm 16mm}
  a{color:inherit;text-decoration:none}
  section{break-inside:avoid-page}
}
`
}

function renderItem(item: BroadsheetRenderItem): string {
  const href = safeHttpHref(item.url)
  const title = escapeHtml(item.title)
  const heading = href ? `<a href="${escapeHtml(href)}">${title}</a>` : title
  const meta = item.meta ? `<div class="meta">${escapeHtml(item.meta)}</div>` : ''
  const body = item.body ? `<p class="body-text">${escapeHtml(item.body)}</p>` : ''
  return `<article class="item">${meta}<h3>${heading}</h3>${body}</article>`
}

function renderSection(section: BroadsheetRenderSection): string {
  const parts: string[] = []
  if (section.heading) parts.push(`<h2>${escapeHtml(section.heading)}</h2>`)
  for (const paragraph of section.paragraphs ?? []) {
    parts.push(`<p>${escapeHtml(paragraph)}</p>`)
  }
  for (const item of section.items ?? []) {
    parts.push(renderItem(item))
  }
  return `<section>${parts.join('\n')}</section>`
}

/**
 * R21 单文件零 JS 大报 HTML 渲染器：
 * - 零 `<script>`、零 `on*` 事件属性、零外部 CDN/字体；
 * - 5 套纸面（含暖炭黑墨）+ `@media print` 打印样式；
 * - 所有文本与属性 100% 经 `escapeHtml()` 转义。
 */
export function renderStandaloneBroadsheetHtml(input: BroadsheetRenderInput): BroadsheetHtmlResult {
  const theme = input.paperTheme && BROADSHEET_PAPER_THEMES.includes(input.paperTheme)
    ? input.paperTheme
    : 'studio-white'
  const language = input.language ?? 'zh-CN'
  const title = String(input.title ?? 'GlassNews').slice(0, 200)
  const sections = (input.sections ?? []).map(renderSection).join('\n')
  const lead = input.lead ? `<p class="lead">${escapeHtml(input.lead)}</p>` : ''
  const subtitle = input.subtitle ? `<p class="subtitle">${escapeHtml(input.subtitle)}</p>` : ''
  const footerNote = input.footerNote ?? 'GlassNews · 本地生成 · 零脚本自包含大报 HTML'
  const deepLink =
    typeof input.deepLink === 'string' && /^glassnews:\/\/[^\s"'<>]+$/i.test(input.deepLink.trim())
      ? input.deepLink.trim()
      : ''
  const deepLinkHtml = deepLink
    ? `<a class="deeplink" href="${escapeHtml(deepLink)}">在 GlassNews 中回跳查看</a><span> · </span>`
    : ''
  const html = `<!doctype html>
<html lang="${escapeHtml(language)}" data-paper="${escapeHtml(theme)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="GlassNews">
<title>${escapeHtml(title)}</title>
<style>
${baseCss()}
</style>
</head>
<body>
<main class="sheet">
<header class="masthead">
<div class="kicker">GlassNews Broadsheet</div>
<h1>${escapeHtml(title)}</h1>
${subtitle}
<div class="dateline">${escapeHtml(input.dateLine)}</div>
</header>
${lead}
${sections}
<footer>${deepLinkHtml}${escapeHtml(footerNote)}</footer>
</main>
</body>
</html>
`
  return {
    ok: true,
    kind: input.kind,
    html,
    title,
    bytes: Buffer.byteLength(html, 'utf8'),
  }
}

function normalizeTheme(raw: unknown): BroadsheetPaperTheme {
  return typeof raw === 'string' && (BROADSHEET_PAPER_THEMES as readonly string[]).includes(raw)
    ? (raw as BroadsheetPaperTheme)
    : 'studio-white'
}

function normalizeLanguage(raw: unknown): BroadsheetRenderInput['language'] {
  return raw === 'en-US' || raw === 'ja-JP' || raw === 'ko-KR' ? raw : 'zh-CN'
}

function buildArticleSections(blocks: unknown): BroadsheetRenderSection[] {
  const sections: BroadsheetRenderSection[] = []
  let current: BroadsheetRenderSection = { paragraphs: [] }
  const pushCurrent = () => {
    if ((current.paragraphs && current.paragraphs.length > 0) || current.heading) sections.push(current)
    current = { paragraphs: [] }
  }
  if (Array.isArray(blocks)) {
    for (const raw of blocks) {
      if (!raw || typeof raw !== 'object') continue
      const block = raw as Record<string, unknown>
      const type = String(block.type ?? '')
      if (type === 'heading') {
        pushCurrent()
        current.heading = String(block.text ?? '')
      } else if (type === 'paragraph') {
        current.paragraphs?.push(String(block.text ?? ''))
      } else if (type === 'blockquote') {
        current.paragraphs?.push(`「${String(block.text ?? '')}」`)
      } else if (type === 'list' && Array.isArray(block.items)) {
        for (const item of block.items) current.paragraphs?.push(`• ${String(item ?? '')}`)
      } else if (type === 'code') {
        current.paragraphs?.push(String(block.text ?? ''))
      }
    }
  }
  pushCurrent()
  return sections.length > 0 ? sections : [{ paragraphs: ['（本地尚未缓存该文章正文）'] }]
}

/**
 * 从本地 SQLite 组装日报 / 周报 / 单文大报 HTML（全部本地数据，零网络）。
 */
export function buildBroadsheetHtml(
  db: DatabaseSync,
  request: BroadsheetHtmlRequest,
  options: { now?: Date } = {},
): BroadsheetHtmlResult {
  const now = options.now ?? new Date()
  const kind: BroadsheetExportKind = request.kind === 'weekly' || request.kind === 'article' ? request.kind : 'daily'
  const paperTheme = normalizeTheme(request.paperTheme)
  const language = normalizeLanguage(request.language)
  const dateLine = now.toISOString().slice(0, 10)

  if (kind === 'daily') {
    const briefing = request.briefingPreviewRef !== undefined
      ? readBriefingPreview(db, request.dateKey, request.briefingPreviewRef)
      : getDailyBriefing(request.dateKey, db)
    if (!briefing) return { ok: false, kind, error: request.briefingPreviewRef !== undefined ? '所选日报速览已过期，请刷新后重试' : '该日期暂无本地晨报，请先生成今日晨报' }
    const sections: BroadsheetRenderSection[] = [
      {
        heading: '今日头版',
        items: briefing.topTopics.map((t) => ({
          title: t.headline,
          meta: `热度 ${t.heatIndex}${t.sourceLabels.length ? ` · ${t.sourceLabels.join(' / ')}` : ''}`,
          ...(t.leadUrl ? { url: t.leadUrl } : {}),
        })),
      },
    ]
    if (briefing.keywordHits.length > 0) {
      sections.push({
        heading: '关注关键词',
        items: briefing.keywordHits.map((k) => ({ title: k.title, meta: `${k.keyword} · ${k.sourceLabel ?? k.platform}`, url: k.url })),
      })
    }
    if (briefing.watchedUpdates.length > 0) {
      sections.push({
        heading: '关注议题变化',
        items: briefing.watchedUpdates.map((w) => ({ title: w.headline, meta: w.changeSummary })),
      })
    }
    return renderStandaloneBroadsheetHtml({
      kind,
      title: `GlassNews 每日晨报 · ${briefing.dateKey}`,
      subtitle: briefing.aiPolishedLead ? undefined : briefing.leadSummary,
      dateLine: `${briefing.dateKey} · 共 ${briefing.totalItems} 条`,
      lead: briefing.aiPolishedLead || briefing.leadSummary,
      paperTheme,
      language,
      sections,
      footerNote: 'GlassNews · 本地晨报 · 零脚本自包含大报 HTML',
      deepLink: request.includeDeepLink === false
        ? undefined
        : buildTopicDeepLink(briefing.topTopics[0]?.topicId),
    })
  }

  if (kind === 'weekly') {
    const review = getWeeklyReview(db, request.weekKey) ?? generateWeeklyReview(db, { weekKey: request.weekKey, now, persist: false })
    const payload = review.payload
    const sections: BroadsheetRenderSection[] = [
      {
        heading: '本周重点议题',
        items: payload.topTopics.map((t) => ({
          title: t.headline,
          meta: `${t.category} · 热度 ${t.heatIndex} · ${t.sourceCount} 源${t.isRumor ? ' · 传闻待证' : ''}`,
        })),
      },
    ]
    if (payload.changes.length > 0) {
      sections.push({ heading: '重要变化', items: payload.changes.map((c) => ({ title: c.label, body: c.detail })) })
    }
    sections.push({
      heading: '本地阅读统计',
      paragraphs: [
        `近 7 天阅读 ${payload.reading.readLast7d} 条，连续阅读 ${payload.reading.streakDays} 天；累计 ${payload.reading.totalRead} 条。`,
        payload.reading.topSources.length > 0
          ? `高频来源：${payload.reading.topSources.map((s) => `${s.sourceLabel}(${s.count})`).join('、')}`
          : '本周暂无高频来源记录。',
      ],
    })
    sections.push({
      heading: '说明与边界',
      paragraphs: payload.caveats,
    })
    return renderStandaloneBroadsheetHtml({
      kind,
      title: `GlassNews 本地周报 · ${review.weekKey}`,
      dateLine: `${review.rangeStart.slice(0, 10)} ~ ${review.rangeEnd.slice(0, 10)}`,
      lead: payload.overview,
      paperTheme,
      language,
      sections,
      footerNote: 'GlassNews · 本地周报 · 零脚本自包含大报 HTML',
      deepLink: request.includeDeepLink === false
        ? undefined
        : buildTopicDeepLink(payload.topTopics[0]?.topicId ?? review.topicIds?.[0]),
    })
  }

  // article
  const url = String(request.articleUrl ?? '').trim()
  if (!url) return { ok: false, kind, error: '缺少文章 URL' }
  const row = db
    .prepare('SELECT * FROM article_cache WHERE url = ? OR url_hash = ? LIMIT 1')
    .get(url, url) as DbRow | undefined
  if (row) {
    let blocks: unknown = []
    try {
      blocks = JSON.parse(String(row.blocks_json ?? '[]'))
    } catch {
      blocks = []
    }
    const publishedAt = row.published_at == null ? '' : String(row.published_at)
    const metaLine = [row.site_name, row.byline, publishedAt ? `来源时间 ${publishedAt.slice(0, 16).replace('T', ' ')}` : '来源未提供发布时间']
      .filter(Boolean)
      .join(' · ')
    return renderStandaloneBroadsheetHtml({
      kind,
      title: String(row.title ?? '未命名文章'),
      subtitle: metaLine,
      dateLine: `导出时间 ${dateLine}`,
      paperTheme,
      language,
      sections: buildArticleSections(blocks),
      footerNote: `GlassNews · 单文大报 HTML · 原文 ${url}`,
      deepLink: request.includeDeepLink === false
        ? undefined
        : buildTopicDeepLink(request.topicId) ?? buildArticleDeepLink(url),
    })
  }
  const source = db.prepare('SELECT title, excerpt, source_label, published_at FROM sources WHERE url = ? LIMIT 1').get(url) as DbRow | undefined
  if (!source) return { ok: false, kind, error: '本地尚无该文章缓存' }
  return renderStandaloneBroadsheetHtml({
    kind,
    title: String(source.title ?? '未命名文章'),
    subtitle: `${String(source.source_label ?? '')}${source.published_at ? ` · ${String(source.published_at).slice(0, 16).replace('T', ' ')}` : ''}`,
    dateLine: `导出时间 ${dateLine}`,
    paperTheme,
    language,
    sections: [{ paragraphs: [String(source.excerpt ?? '（仅本地摘要）')] }],
    footerNote: `GlassNews · 单文大报 HTML · 原文 ${url}`,
    deepLink: request.includeDeepLink === false
      ? undefined
      : buildTopicDeepLink(request.topicId) ?? buildArticleDeepLink(url),
  })
}

export interface BroadsheetPdfWindowLike {
  loadURL: (url: string) => Promise<void>
  webContents: {
    printToPDF: (options: Record<string, unknown>) => Promise<Uint8Array | Buffer>
  }
  destroy: () => void
}

export interface BroadsheetPdfDeps {
  createWindow?: () => Promise<BroadsheetPdfWindowLike>
  writeFile?: (filePath: string, data: Uint8Array) => void
}

/**
 * 原生 PDF 导出：使用隐藏沙箱离屏窗口（`sandbox: true`、`javascript: false`、
 * `nodeIntegration: false`、`webSecurity: true`）加载零 JS 大报 HTML 后 `printToPDF`。
 */
export async function exportBroadsheetPdf(
  db: DatabaseSync,
  request: BroadsheetPdfRequest,
  deps: BroadsheetPdfDeps = {},
): Promise<BroadsheetPdfResult> {
  const htmlResult = buildBroadsheetHtml(db, request)
  if (!htmlResult.ok || !htmlResult.html) return { ok: false, error: htmlResult.error ?? '大报 HTML 生成失败' }
  const filePath = String(request.filePath ?? '').trim()
  if (!filePath) return { ok: false, error: '缺少 PDF 导出路径' }
  let win: BroadsheetPdfWindowLike | null = null
  let unregisterExportWindow: (() => void) | null = null
  try {
    if (deps.createWindow) {
      win = await deps.createWindow()
    } else {
      const electron = await import('electron')
      const BrowserWindowCtor = electron.BrowserWindow
      if (!BrowserWindowCtor) return { ok: false, error: '当前环境不支持原生 PDF 导出' }
      win = new BrowserWindowCtor({
        show: false,
        width: 900,
        height: 1200,
        webPreferences: {
          sandbox: true,
          javascript: false,
          nodeIntegration: false,
          contextIsolation: true,
          webSecurity: true,
          offscreen: true,
        },
      }) as unknown as BroadsheetPdfWindowLike
    }
    unregisterExportWindow = registerExportWindow(win)
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(htmlResult.html)}`)
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { marginType: 'default' },
      preferCSSPageSize: true,
    })
    const buffer = Buffer.isBuffer(pdf) ? pdf : Buffer.from(pdf)
    if (deps.writeFile) {
      deps.writeFile(filePath, buffer)
    } else {
      const dir = dirname(filePath)
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      writeFileSync(filePath, buffer)
    }
    return { ok: true, filePath, bytes: buffer.length }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  } finally {
    unregisterExportWindow?.()
    try {
      win?.destroy()
    } catch {
      // ignore
    }
  }
}

function safeSubdir(raw: unknown, fallback: string): string | null {
  const text = typeof raw === 'string' && raw.trim() ? raw.trim() : fallback
  if (isAbsolute(text) || /^[a-zA-Z]:/.test(text)) return null
  const segments = text.split(/[\\/]+/).filter(Boolean)
  const out: string[] = []
  for (const seg of segments) {
    if (seg === '.' || seg === '..') return null
    const cleaned = seg.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/g, '').slice(0, 80)
    if (!cleaned) return null
    out.push(cleaned)
  }
  return out.join('/')
}

function safeFileName(raw: string): string {
  const base = String(raw ?? '')
    .replace(/\.html?$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 80)
  return base || `glassnews-broadsheet-${Date.now()}`
}

/**
 * 将大报 HTML 写入已绑定 Vault 的安全子目录（MCP `export_briefing_html` 与 IPC 共用）。
 * 严禁任意路径：必须已配置绝对 Vault 目录，子目录与文件名经清洗并用 path.relative 校验不可逃逸。
 */
export function saveBroadsheetHtmlToVault(
  settings: unknown,
  filenameBase: string,
  html: string,
): { ok: boolean; filePath?: string; error?: string } {
  const root = settings && typeof settings === 'object' ? (settings as Record<string, unknown>) : {}
  const vault = root.vault && typeof root.vault === 'object' ? (root.vault as Record<string, unknown>) : {}
  const directory = typeof vault.directory === 'string' ? vault.directory.trim() : ''
  if (!directory || !isAbsolute(directory)) {
    return { ok: false, error: '请先在设置中绑定有效的本地 Vault 目录' }
  }
  const subdir = safeSubdir(vault.briefingsDir, 'Briefings')
  if (subdir === null) return { ok: false, error: 'Vault 子目录配置无效' }
  const vaultRoot = resolve(directory)
  const targetDir = subdir ? resolve(vaultRoot, subdir) : vaultRoot
  const rel = relative(vaultRoot, targetDir)
  if (rel.startsWith('..') || isAbsolute(rel)) return { ok: false, error: '禁止写入 Vault 目录之外的路径' }
  const fileName = `${safeFileName(filenameBase)}.html`
  const fullPath = resolve(targetDir, fileName)
  const fileRel = relative(vaultRoot, fullPath)
  if (fileRel.startsWith('..') || isAbsolute(fileRel)) return { ok: false, error: '禁止写入 Vault 目录之外的路径' }
  try {
    if (!existsSync(targetDir)) mkdirSync(targetDir, { recursive: true })
    const tmp = `${fullPath}.tmp-${process.pid}-${Date.now()}`
    try {
      writeFileSync(tmp, html, 'utf8')
      renameSync(tmp, fullPath)
    } catch (error) {
      try {
        rmSync(tmp, { force: true })
      } catch {
        // ignore
      }
      throw error
    }
    return { ok: true, filePath: fullPath }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
