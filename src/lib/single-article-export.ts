import type { ArticleBlock } from '../contracts/backend'

/** 单篇纯净导出：零脚本、零外链依赖、100% 转义。 */
export interface SingleArticleExportInput {
  title: string
  subtitle?: string
  blocks: ArticleBlock[]
  sourceUrl?: string
  exportedAt?: string
  filePath?: string
}

const MAX_EXPORT_BLOCKS = 4000
const MAX_EXPORT_TEXT = 20000
const MAX_EXPORT_IMAGE_URL = 2048

export function escapeSingleArticleHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function cleanText(value: unknown, maxLen = MAX_EXPORT_TEXT): string {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLen)
}

function isSafeImageUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false
  const url = raw.trim()
  if (!url || url.length > MAX_EXPORT_IMAGE_URL) return false
  if (/[\s\u0000-\u001f\\]/.test(url)) return false
  if (!/^https?:\/\//i.test(url)) return false
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/** 将不可信输入清洗为受控 `ArticleBlock[]`，任何未知类型与超限字段一律丢弃。 */
export function sanitizeSingleArticleExportBlocks(raw: unknown): ArticleBlock[] {
  if (!Array.isArray(raw)) return []
  const blocks: ArticleBlock[] = []
  for (const item of raw.slice(0, MAX_EXPORT_BLOCKS)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    const type = String(rec.type ?? '')
    if (type === 'heading') {
      const text = cleanText(rec.text, 2000)
      if (!text) continue
      const level = Number(rec.level) === 2 ? 2 : 3
      blocks.push({ type: 'heading', level, text })
    } else if (type === 'paragraph' || type === 'blockquote' || type === 'code') {
      const text = cleanText(rec.text)
      if (!text) continue
      blocks.push({ type: type as 'paragraph' | 'blockquote' | 'code', text } as ArticleBlock)
    } else if (type === 'list') {
      const items = Array.isArray(rec.items)
        ? rec.items.slice(0, 200).map((entry) => cleanText(entry, 4000)).filter(Boolean)
        : []
      if (items.length === 0) continue
      blocks.push({ type: 'list', ordered: rec.ordered === true, items })
    } else if (type === 'image') {
      const alt = cleanText(rec.alt, 300)
      if (isSafeImageUrl(rec.originalUrl)) {
        blocks.push({
          type: 'image',
          proxyUrl: '',
          originalUrl: rec.originalUrl.trim(),
          ...(alt ? { alt } : {}),
        })
      } else if (alt) {
        blocks.push({ type: 'paragraph', text: alt })
      }
    }
  }
  return blocks
}

function blockToMarkdown(block: ArticleBlock): string {
  switch (block.type) {
    case 'heading':
      return `${block.level === 2 ? '##' : '###'} ${block.text}`
    case 'paragraph':
      return block.text
    case 'blockquote':
      return block.text
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n')
    case 'list':
      return block.items
        .map((item, index) => `${block.ordered ? `${index + 1}.` : '-'} ${item}`)
        .join('\n')
    case 'code':
      return `\`\`\`\n${block.text}\n\`\`\``
    case 'image':
      return isSafeImageUrl(block.originalUrl)
        ? `![${block.alt ?? ''}](${block.originalUrl})`
        : `[${block.alt ?? ''}]`
    default:
      return ''
  }
}

export function buildSingleArticleMarkdown(input: SingleArticleExportInput): string {
  const title = cleanText(input?.title, 300)
  const subtitle = cleanText(input?.subtitle, 400)
  const blocks = sanitizeSingleArticleExportBlocks(input?.blocks)
  const sections: string[] = []
  if (title) sections.push(`# ${title}`)
  if (subtitle) sections.push(subtitle)
  for (const block of blocks) {
    const rendered = blockToMarkdown(block)
    if (rendered.trim()) sections.push(rendered)
  }
  return sections.join('\n\n').trimEnd() + '\n'
}

function blockToHtml(block: ArticleBlock): string {
  switch (block.type) {
    case 'heading': {
      const tag = block.level === 2 ? 'h2' : 'h3'
      return `<${tag}>${escapeSingleArticleHtml(block.text)}</${tag}>`
    }
    case 'paragraph':
      return `<p>${escapeSingleArticleHtml(block.text).replace(/\n/g, '<br>')}</p>`
    case 'blockquote':
      return `<blockquote><p>${escapeSingleArticleHtml(block.text).replace(/\n/g, '<br>')}</p></blockquote>`
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul'
      const items = block.items.map((item) => `<li>${escapeSingleArticleHtml(item)}</li>`).join('')
      return `<${tag}>${items}</${tag}>`
    }
    case 'code':
      return `<pre><code>${escapeSingleArticleHtml(block.text)}</code></pre>`
    case 'image':
      if (isSafeImageUrl(block.originalUrl)) {
        return `<figure><img src="${escapeSingleArticleHtml(block.originalUrl)}" alt="${escapeSingleArticleHtml(block.alt ?? '')}" loading="lazy"></figure>`
      }
      return block.alt ? `<p>${escapeSingleArticleHtml(block.alt)}</p>` : ''
    default:
      return ''
  }
}

const SINGLE_ARTICLE_CSS = [
  ':root{color-scheme:light}',
  'html,body{margin:0;padding:0;background:rgb(247,244,238);color:rgb(29,26,22)}',
  'body{font-family:"Newsreader","Noto Serif SC","Songti SC",Georgia,serif;line-height:1.75}',
  '.single-article{max-width:66ch;margin:0 auto;padding:48px 28px 64px}',
  '.single-article h1{font-size:2.1rem;line-height:1.25;margin:0 0 12px;letter-spacing:-0.02em}',
  '.single-article .single-subtitle{color:rgb(92,85,75);font-size:0.95rem;margin:0 0 28px}',
  '.single-article .single-body{border-top:1px solid rgb(217,210,197);padding-top:24px}',
  '.single-article h2{font-size:1.45rem;margin:32px 0 12px}',
  '.single-article h3{font-size:1.2rem;margin:26px 0 10px}',
  '.single-article p{margin:0 0 18px}',
  '.single-article blockquote{margin:20px 0;padding:8px 18px;border-left:3px solid rgb(154,107,58);color:rgb(74,67,57)}',
  '.single-article ul,.single-article ol{margin:0 0 18px;padding-left:24px}',
  '.single-article pre{background:rgb(239,233,221);padding:14px 16px;overflow-x:auto;border-radius:4px}',
  '.single-article code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:0.9em}',
  '.single-article figure{margin:22px 0}',
  '.single-article img{max-width:100%;height:auto;display:block}',
  '.single-article .single-footer{margin-top:40px;padding-top:14px;border-top:1px solid rgb(217,210,197);color:rgb(122,114,102);font-size:0.8rem}',
].join('')

export function buildSingleArticleHtml(input: SingleArticleExportInput): string {
  const title = cleanText(input?.title, 300)
  const subtitle = cleanText(input?.subtitle, 400)
  const blocks = sanitizeSingleArticleExportBlocks(input?.blocks)
  const exportedAt = cleanText(input?.exportedAt, 64)
  const sourceUrl = typeof input?.sourceUrl === 'string' && /^https?:\/\//i.test(input.sourceUrl.trim())
    ? cleanText(input.sourceUrl, 2048)
    : ''
  const body = blocks.map(blockToHtml).filter(Boolean).join('\n')
  const footerParts = ['GlassNews']
  if (exportedAt) footerParts.push(exportedAt)
  if (sourceUrl) footerParts.push(sourceUrl)
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http:; style-src 'unsafe-inline'">
<title>${escapeSingleArticleHtml(title || 'GlassNews')}</title>
<style>${SINGLE_ARTICLE_CSS}</style>
</head>
<body>
<article class="single-article">
<header>
<h1>${escapeSingleArticleHtml(title)}</h1>
${subtitle ? `<p class="single-subtitle">${escapeSingleArticleHtml(subtitle)}</p>` : ''}
</header>
<div class="single-body">
${body}
</div>
<footer class="single-footer">${escapeSingleArticleHtml(footerParts.join(' · '))}</footer>
</article>
</body>
</html>
`
}
