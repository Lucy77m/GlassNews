import { parseHTML } from 'linkedom'
import type { ArticleBlock } from '../../src/contracts/backend'
import { githubRepoUrl, type GitHubReadme, type GitHubRepo } from '../../src/contracts/github'
import { decodeHtmlEntities } from '../../src/lib/html-entities'
import { assertSafePublicUrl, fetchResponseText, NetHttpError } from './net-client'
import { GitHubRequestFailure } from './github-request-status'

const inline = (text: string) => decodeHtmlEntities(text
  .replace(/!?\[([^\]]*)\]\([^)]*\)|\[([^\]]+)\]\[[^\]]*\]/g, (_, a, b) => a ?? b)
  .replace(/(\*{1,2}|\x60)(\S(?:.*?\S)?)\1/g, '$2')).trim()

function image(src: string, alt: string | null, base: string): ArticleBlock | null {
  try {
    // Raw paths resolve in the README's directory. Root-relative GitHub upload paths stay on GitHub.
    const path = src.trim()
    if (!path) return null
    const resolved = new URL(path, path.startsWith('/') && !path.startsWith('//') ? 'https://github.com' : base)
    const blob = resolved.hostname === 'github.com' && /^(\/[^/]+\/[^/]+)\/blob\/(.+)$/.exec(resolved.pathname)
    if (blob) {
      resolved.hostname = 'raw.githubusercontent.com'
      resolved.pathname = blob[1] + '/' + blob[2]
      resolved.search = ''
    }
    const url = assertSafePublicUrl(resolved.href).href
    return { type: 'image', proxyUrl: url, originalUrl: url, alt: alt ?? undefined }
  } catch {
    return null
  }
}

export function parseGitHubMarkdown(text: string, base: string): ArticleBlock[] {
  const blocks: ArticleBlock[] = []
  const lines = text.replace(/<!--[^]*?-->/g, '').split(/\r?\n/)
  const references = new Map<string, string>()
  for (const line of lines) {
    const ref = line.match(/^\s{0,3}\[([^\]]+)\]:\s*<?([^>\s]+)>?/)
    if (ref) references.set(ref[1].toLowerCase(), ref[2])
  }
  let paragraph: string[] = []
  let fence: string | undefined
  let code: string[] = []
  let list: Extract<ArticleBlock, { type: 'list' }> | undefined
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'paragraph', text: paragraph.join(' ') })
    paragraph = []
    list = undefined
  }
  for (const raw of lines) {
    if (blocks.length >= 1000) break
    const line = raw.trim()
    const marker = line.match(/^(\x60{3,}|~{3,})/)
    if (fence) {
      if (marker?.[1].startsWith(fence) && line === marker[1]) {
        blocks.push({ type: 'code', text: code.join('\n') })
        fence = undefined
        code = []
      } else code.push(raw)
      continue
    }
    if (!line || /^\[[^\]]+\]:/.test(line) || /^(?:---+|\*\*\*+)$/.test(line)) {
      if (paragraph.length && /^---+$/.test(line)) {
        blocks.push({ type: 'heading', level: 2, text: paragraph.join(' ') })
        paragraph = []
      }
      flush()
      continue
    }
    if (marker) {
      flush()
      fence = marker[1]
      continue
    }
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*$/)
    if (heading || (/^=+$/.test(line) && paragraph.length)) {
      const text = heading ? inline(heading[2]) : paragraph.join(' ')
      if (!heading) paragraph = []
      flush()
      blocks.push({ type: 'heading', level: heading && heading[1].length > 2 ? 3 : 2, text })
      continue
    }
    const markdownImages = /\[?!\[([^\]]*)\](?:\(<?([^>)\s]+)>?(?:\s+"[^"]*")?\)|\[([^\]]*)\])(?:\]\([^)]*\))?/g
    const images = [...line.matchAll(markdownImages)]
    if (images.length || /<img[\s>]/i.test(line)) {
      flush()
      for (const match of images) {
        const src = match[2] ?? references.get((match[3] || match[1]).toLowerCase())
        const block = src ? image(src, match[1], base) : null
        if (block) blocks.push(block)
      }
      const { document } = parseHTML(line)
      for (const node of document.querySelectorAll('img[src]')) {
        const block = image(node.getAttribute('src') ?? '', node.getAttribute('alt'), base)
        if (block) blocks.push(block)
      }
      const remainder = inline(line.replace(markdownImages, '').replace(/<[^>]+>/g, '')).trim()
      if (remainder && !/^\W+$/.test(remainder)) blocks.push({ type: 'paragraph', text: remainder })
      continue
    }
    const bullet = line.match(/^([-+*]|\d+[.)])\s+(.+)/)
    if (bullet) {
      const ordered = /^\d/.test(bullet[1])
      if (!list || list.ordered !== ordered) {
        flush()
        list = { type: 'list', ordered, items: [] }
        blocks.push(list)
      }
      list.items.push(inline(bullet[2]))
    } else if (line.startsWith('>')) {
      flush()
      blocks.push({ type: 'blockquote', text: inline(line.replace(/^>\s*/, '')) })
    } else {
      list = undefined
      paragraph.push(inline(line.replace(/<[^>]+>/g, '')))
    }
  }
  if (fence && code.length) blocks.push({ type: 'code', text: code.join('\n') })
  flush()
  return blocks.filter((block) => block.type === 'image' || block.type === 'list' || block.text.trim())
}

export function parseGitHubReadmeHtml(html: string, rawBase: string): ArticleBlock[] {
  const { document } = parseHTML(html)
  const article = document.querySelector('article.markdown-body')
  if (!article) return []
  article.querySelectorAll('script, style, svg, template').forEach((node) => node.remove())
  const blocks: ArticleBlock[] = []
  function visit(node: Element) {
    if (blocks.length >= 1000) return
    const tag = node.localName
    const text = (node.textContent ?? '').trim()
    if (/^h[1-6]$/.test(tag) && text) {
      blocks.push({ type: 'heading', level: /^h[12]$/.test(tag) ? 2 : 3, text })
    } else if (tag === 'img') {
      const block = image(node.getAttribute('src') ?? '', node.getAttribute('alt'), rawBase)
      if (block) blocks.push(block)
    } else if (tag === 'ul' || tag === 'ol') {
      const items = [...node.children].filter((item) => item.localName === 'li').map((item) => item.textContent?.trim() ?? '')
      if (items.length) blocks.push({ type: 'list', ordered: tag === 'ol', items })
    } else if (tag === 'pre' || tag === 'blockquote' || tag === 'p') {
      if (text) blocks.push({ type: tag === 'pre' ? 'code' : tag === 'p' ? 'paragraph' : 'blockquote', text })
      node.querySelectorAll('img').forEach(visit)
    } else {
      Array.from(node.children).forEach(visit)
    }
  }
  visit(article)
  return blocks
}

export async function fetchGitHubReadme(repo: GitHubRepo): Promise<GitHubReadme> {
  const parts = repo.name.split('/').map(encodeURIComponent).join('/')
  const branch = (repo.branch || 'HEAD').split('/').map(encodeURIComponent).join('/')
  const base = 'https://raw.githubusercontent.com/' + parts + '/' + branch + '/'
  for (const filename of ['README.md', 'readme.md', 'README.rst']) {
    try {
      const response = await fetchResponseText(base + filename, { retries: 0, timeoutMs: 6500, maxBytes: 1000000 })
      const blocks = parseGitHubMarkdown(response.text, response.finalUrl)
      if (blocks.length) return { blocks, source: response.finalUrl }
    } catch (error) {
      if (!(error instanceof NetHttpError) || error.status !== 404) throw error
    }
  }
  const source = githubRepoUrl(repo.name)
  const page = await fetchResponseText(source, { retries: 0, timeoutMs: 8000 })
  const blocks = parseGitHubReadmeHtml(page.text, base)
  if (!blocks.length) throw new GitHubRequestFailure('readme-unavailable')
  return { blocks, source: page.finalUrl }
}
