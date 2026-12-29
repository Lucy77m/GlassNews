import { parseHTML } from 'linkedom'
import { safePublicHttpUrl } from '../../src/core/url-safety'
import { validSelector } from '../../src/settings/site-selectors'
import { blocksToPlainText, extractArticleBlocksFromHtml, htmlFragmentToBlocks } from './article-blocks'
import { extractStructuredFallbackFromHtml } from '../../src/core/article-extractor-pure'
import { quality, type Candidate } from './article-quality'

const STATE_KEYS = new Set(['articleBody', 'contentHtml', 'articleContent', 'content', 'body', 'content_html'])
const DEFAULT_STATE_KEYS = new Set(['articleBody', 'contentHtml', 'articleContent', 'content', 'body'])
const STATE_IDS = new Set(['__INITIAL_STATE__', '__NUXT__', '__data'])

const recipes = [
  ['qq.com', '#ArticleContent,.content-article,.rich_media_content,article', '.article-footer,.share-tools,.ad-slot'],
  ['dongqiudi.com', '.con,.article-content,article', '.article-footer,.share-tools,.ad-slot'],
  ['ifeng.com', '.main_content,.articleContent,article', '.article-footer,.share-tools,.ad-slot'],
  ['163.com', '.post_body,#endText,article', '.article-footer,.share-tools,.ad-slot'],
  ['aibase.com', '.article-content,.markdown-body,article', '.article-footer,.share-tools,.ad-slot'],
  ['jin10.com', '.article-content,.rich-text,article', '.article-footer,.share-tools,.ad-slot'],
  ['chinanews.com.cn', '.left_zw,#cont_1_1_2,article', '.article-footer,.share-tools,.ad-slot'],
  ['ifanr.com', '.entry-content,.article-content,article', '.article-footer,.share-tools,.ad-slot'],
  ['gcores.com', '.story,.article-content,article', '.article-footer,.share-tools,.ad-slot'],
  ['yystv.cn', '.article-content,.article_body,article', '.article-footer,.share-tools,.ad-slot'],
  ['oschina.net', '.article-detail,.content,article', '.article-footer,.share-tools,.ad-slot'],
  ['theguardian.com', '#maincontent,.article-body-commercial-selector,article', '.article-footer,.share-tools,.ad-slot'],
  ['bbc.co.uk', 'main article,article', '.article-footer,.share-tools,.ad-slot'],
  ['bbc.com', 'main article,article', '.article-footer,.share-tools,.ad-slot'],
  ['npr.org', '#storytext,.storytext,article', '.article-footer,.share-tools,.ad-slot'],
  ['aljazeera.com', '.wysiwyg,.article-body,article', '.article-footer,.share-tools,.ad-slot'],
  ['cnbc.com', '.ArticleBody-articleBody,.group,article', '.article-footer,.share-tools,.ad-slot'],
  ['sports.yahoo.com', '.caas-body,.body,article', '.article-footer,.share-tools,.ad-slot'],
  ['openai.com', '.prose,main,article', '.article-footer,.share-tools,.ad-slot'],
  ['anthropic.com', '.post-content,.rich-text,article', '.article-footer,.share-tools,.ad-slot'],
  ['deepmind.google', '.rich-text,main,article', '.article-footer,.share-tools,.ad-slot'],
  ['blog.google', '.uni-blog-article-container,.article-body,article', '.article-footer,.share-tools,.ad-slot'],
  ['huggingface.co', '.prose,.blog-content,article', '.article-footer,.share-tools,.ad-slot'],
  ['simonwillison.net', '.entry,.entry-body,article', '.article-footer,.share-tools,.ad-slot'],
  ['technologyreview.com', '.article-body,.content,article', '.article-footer,.share-tools,.ad-slot'],
  ['the-decoder.com', '.entry-content,.post-content,article', '.article-footer,.share-tools,.ad-slot'],
  ['eurogamer.net', '.article_body,.article-body,article', '.article-footer,.share-tools,.ad-slot'],
  ['36kr.com', '.article-content,.common-width', '.article-footer'],
  ['ithome.com', '#paragraph,.post_content', '.statement'],
  ['sspai.com', '.article-body,.article-content', '.article-actions'],
  ['thepaper.cn', '.news_txt,.index_cententWrap__Jv8jK', '.news_about'],
  ['juejin.cn', '.markdown-body,.article-content', '.article-suspended-panel'],
  ['qbitai.com', '.article,.entry-content', '.post-tags'],
  ['geekpark.net', '.article-content,.article-body', '.article-footer'],
  ['cls.cn', '.detail-content,.content', '.share-box'],
  ['wallstreetcn.com', '.rich-text,.article-content', '.risk-warning-footer'],
  ['huxiu.com', '.article-content,.article-content-wrap', '.article-share'],
  ['pingwest.com', '.article-content,.article-body', '.share'],
  ['infoq.cn', '.article-item,.article-content', '.article-bottom'],
  ['infoq.com', '.text_info,.article-content', '.related_content'],
  ['substack.com', '.available-content,.body.markup', '.subscription-widget-wrap'],
  ['medium.com', 'article section,article', '.meteredContentFooter'],
  ['arxiv.org', 'blockquote.abstract,.ltx_document,article', '.ltx_bibliography'],
  ['github.blog', '.entry-content,.post-content', '.wp-block-post-navigation-link'],
  ['cloudflare.com', '.post-content,.post-full-content,.post-body', '.post-footer'],
  ['techcrunch.com', '.entry-content,.wp-block-post-content', '.wp-block-post-terms'],
  ['theverge.com', '.duet--article--article-body-component,.article-body,article', '.duet--recirculation'],
  ['arstechnica.com', '.article-content,.post-content,.entry-content', '.article-footer'],
].map(([domain, contentSelectors, stripSelectors]) => ({
  domain, contentSelectors, stripSelectors,
  author: '[rel="author"],.author,.byline', date: 'time', title: 'h1',
  stateKeys: STATE_KEYS,
}))

function prepare(document: Document, url: string, strip?: string) {
  for (const el of document.querySelectorAll('nav,footer,aside,[role="navigation"],.related,.related-posts,.recommend,.recommendations,.comments,#comments,.comment-list,.cookie-banner,#cookie-banner,#onetrust-banner-sdk,.cookie-consent' + (strip ? ',' + strip : ''))) el.remove()
  for (const el of document.querySelectorAll('noscript')) {
    const fragment = parseHTML('<html><body>' + el.innerHTML + '</body></html>').document.body
    if (!fragment.textContent?.trim() && fragment.children.length && Array.from(fragment.children).every(c => c.localName === 'img')) {
      el.replaceWith(...Array.from(fragment.children))
    } else el.remove()
  }
  for (const img of document.querySelectorAll('img')) {
    const attrs = ['data-src','data-original','data-actualsrc','data-lazy-src','data-echo','data-srcset','src']
    const values = attrs.map(key => img.getAttribute(key)?.trim())
    for (const key of [...attrs,'srcset']) img.removeAttribute(key)
    for (const [index, raw] of values.entries()) {
      if (!raw) continue
      try {
        const src = safePublicHttpUrl(new URL(index === 5 ? raw.split(/[,\s]/)[0] : raw, url).href)
        if (src.username || src.password) continue
        img.setAttribute('src', src.href)
        break
      } catch { /* try the next public source */ }
    }
  }
}

function* bodies(value: unknown, keys: Set<string>, depth = 0): Generator<string> {
  if (depth > 14 || !value || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value)) {
    if (typeof child === 'string' && keys.has(key) && child.length >= 60) yield child
    else if (typeof child === 'object') yield* bodies(child, keys, depth + 1)
  }
}

export function extractBest(html: string, url: string, title: string, selector?: string) {
  const host = new URL(url).hostname
  const recipe = recipes.find(r => host === r.domain || host.endsWith('.' + r.domain))
  const { document } = parseHTML(html)
  prepare(document, url, recipe?.stripSelectors)
  let best: Candidate | undefined
  let score = -Infinity
  let missed = Boolean(selector)
  const consider = (candidate: Candidate, links = 0) => {
    const points = quality(candidate, title, links)
    if (points > score) { best = candidate; score = points }
    return points > -Infinity
  }
  const fragment = (node: Element, contentSource: Candidate['contentSource']) => {
    const blocks = htmlFragmentToBlocks(node.outerHTML, url)
    const links = Array.from(node.querySelectorAll('a')).reduce((n,a) => n + (a.textContent?.trim().length ?? 0),0)
    return consider({
      blocks, contentSource, plainText: blocksToPlainText(blocks),
      title: document.querySelector(recipe?.title ?? 'h1')?.textContent?.trim() || title || document.title || url,
      byline: document.querySelector(recipe?.author ?? '[rel="author"]')?.textContent?.trim(),
      publishedAt: document.querySelector(recipe?.date ?? 'time')?.getAttribute('datetime') ?? undefined,
    }, links)
  }
  if (validSelector(selector)) {
    try {
      const node = document.querySelector(selector)
      if (node && !node.matches('script,style,template') && fragment(node,'custom_selector')) missed = false
    } catch { /* malformed selector: continue with built-in candidates */ }
  }
  if (recipe) {
    for (const node of Array.from(document.querySelectorAll(recipe.contentSelectors)).slice(0,12)) fragment(node,'site_recipe')
  }
  const cleaned = document.toString()
  const readable = extractArticleBlocksFromHtml(cleaned,url,title)
  if (readable) {
    let linked = 0
    for (const a of document.querySelectorAll('a')) {
      const text = a.textContent?.trim()
      if (text && readable.plainText.includes(text)) linked += text.length
    }
    consider({ ...readable, contentSource: 'readability' }, linked)
  }
  const next = document.querySelector('script#__NEXT_DATA__')
  next?.removeAttribute('id')
  const structured = extractStructuredFallbackFromHtml(document.toString(),url,title)
  if (structured.payload) consider({ ...structured.payload, contentSource: 'json_ld' })
  let budget = 24
  for (const script of document.querySelectorAll('script')) {
    const raw = script.textContent?.trim() ?? ''
    const json = script === next || STATE_IDS.has(script.id)
      ? raw : /^(?:window\.)?(?:__INITIAL_STATE__|__NUXT__|__data)\s*=\s*([\s\S]+?)\s*;?$/.exec(raw)?.[1]
    if (!json || json.length > 4_000_000) continue
    try {
      for (const body of bodies(JSON.parse(json), recipe?.stateKeys ?? DEFAULT_STATE_KEYS)) {
        if (--budget < 0) break
        const page = parseHTML('<html><body><div>' + body + '</div></body></html>').document
        prepare(page,url)
        fragment(page.body.firstElementChild ?? page.body,'state_json')
      }
    } catch { /* static JSON only */ }
  }
  return { best: best as Candidate | undefined, missed, ogDescription: structured.ogDescription }
}
