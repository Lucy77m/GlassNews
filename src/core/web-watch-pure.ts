/**
 * Pure TS shared core: R20 declarative, script-free web-watch static HTML sanitizer,
 * preview-tree builder and selector test results. Uses runtime-agnostic `dom-parser`
 * and pure `selector-infer`. Zero Node / Electron / linkedom / Buffer / process.
 */
import type {
  SanitizedPreviewNode,
  SelectorRecipe,
  WebWatchPreviewResult,
  WebWatchSelectorTestResult,
} from '../../src/contracts/r20'
import { parseHtmlDocument } from './dom-parser'
import {
  buildElementPath,
  computeSelectorCoverage,
  extractItemsWithCandidateCount,
  isSafeSelector,
  type DomDocumentLike,
  type DomElementLike,
  type SelectorInferenceResult,
} from '../lib/selector-infer'

export interface AnyElement extends DomElementLike {
  attributes?: ArrayLike<{ name?: string; value?: string }>
  removeAttribute?: (name: string) => void
  remove?: () => void
  textContent?: string | null
}

export interface AnyDocument {
  querySelectorAll: (selector: string) => ArrayLike<AnyElement>
  querySelector: (selector: string) => AnyElement | null
  body?: AnyElement | null
  documentElement?: AnyElement | null
}

const MAX_PREVIEW_NODES = 360
const MAX_PREVIEW_DEPTH = 8
const PREVIEW_TAGS = new Set([
  'div', 'article', 'li', 'section', 'a', 'span', 'h1', 'h2', 'h3', 'h4', 'p', 'time', 'img', 'ul', 'ol',
])

export function toArray<T>(list: ArrayLike<T> | null | undefined): T[] {
  if (!list) return []
  const out: T[] = []
  for (let i = 0; i < (list.length ?? 0); i += 1) {
    const value = list[i]
    if (value) out.push(value)
  }
  return out
}

function tagOf(el: AnyElement | null | undefined): string {
  return String(el?.tagName || '').toLowerCase()
}

export function safeResolveUrl(raw: string, baseUrl: string): string | undefined {
  const href = String(raw ?? '').trim()
  if (!href) return undefined
  const lower = href.toLowerCase()
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) return undefined
  try {
    const resolved = new URL(href, baseUrl)
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return undefined
    if (resolved.username || resolved.password) return undefined
    resolved.hash = ''
    return resolved.toString()
  } catch {
    return undefined
  }
}

export interface SanitizedDocument {
  document: DomDocumentLike
  strippedCounts: WebWatchPreviewResult['strippedCounts']
}

/**
 * 静态解析 HTML 并剥离所有脚本执行面（script/iframe/object/embed/form/meta refresh/on* 属性/javascript: 链接）。
 * 绝不执行页面 JS，也不读取或写入 persist:reader-web 会话 Cookie。
 */
export function sanitizeWatchHtml(html: string): SanitizedDocument {
  const document = parseHtmlDocument(html)
  const doc = document as unknown as AnyDocument
  const strippedCounts = {
    scripts: 0,
    iframes: 0,
    forms: 0,
    eventAttrs: 0,
    unsafeLinks: 0,
    metaRefresh: 0,
  }

  const removeAll = (selector: string): number => {
    const nodes = toArray(doc.querySelectorAll(selector))
    for (const node of nodes) {
      try {
        node.remove?.()
      } catch {
        // ignore removal failure
      }
    }
    return nodes.length
  }
  strippedCounts.scripts += removeAll('script')
  strippedCounts.scripts += removeAll('noscript')
  strippedCounts.scripts += removeAll('template')
  strippedCounts.scripts += removeAll('base')
  strippedCounts.iframes += removeAll('iframe')
  strippedCounts.iframes += removeAll('object')
  strippedCounts.iframes += removeAll('embed')
  strippedCounts.iframes += removeAll('svg')
  strippedCounts.forms += removeAll('form')

  for (const meta of toArray(doc.querySelectorAll('meta'))) {
    const equiv = String(meta.getAttribute?.('http-equiv') ?? '').trim().toLowerCase()
    if (equiv === 'refresh') {
      try {
        meta.remove?.()
      } catch {
        // ignore
      }
      strippedCounts.metaRefresh += 1
    }
  }

  const LINK_ATTRS = new Set(['href', 'src', 'srcset', 'action', 'formaction', 'poster', 'xlink:href', 'srcdoc'])
  for (const element of toArray(doc.querySelectorAll('*'))) {
    const attrs = toArray(element.attributes)
    for (const attr of attrs) {
      const name = String(attr.name ?? '').trim()
      if (!name) continue
      const lowerName = name.toLowerCase()
      const value = String(attr.value ?? '')
      if (lowerName.startsWith('on')) {
        element.removeAttribute?.(name)
        strippedCounts.eventAttrs += 1
        continue
      }
      if (lowerName === 'srcdoc') {
        element.removeAttribute?.(name)
        strippedCounts.eventAttrs += 1
        continue
      }
      if (LINK_ATTRS.has(lowerName)) {
        const lowerValue = value.trim().toLowerCase().replace(/[\u0000-\u0020]+/g, '')
        if (lowerValue.startsWith('javascript:') || lowerValue.startsWith('data:') || lowerValue.startsWith('vbscript:')) {
          element.removeAttribute?.(name)
          strippedCounts.unsafeLinks += 1
        }
      }
      if (lowerName === 'style') {
        // 静态预览层无需内联样式，统一剥离以消除 url()/expression 面
        element.removeAttribute?.(name)
      }
    }
  }

  return { document: document as unknown as DomDocumentLike, strippedCounts }
}

function buildPreviewChildren(
  element: AnyElement,
  baseUrl: string,
  depth: number,
  budget: { count: number },
  candidateMap: Map<AnyElement, number>,
): SanitizedPreviewNode[] {
  if (depth > MAX_PREVIEW_DEPTH || budget.count <= 0) return []
  const childElements = toArray(element.children as ArrayLike<AnyElement> | null | undefined).filter(
    (child) => Boolean(tagOf(child)),
  )
  const nodes: SanitizedPreviewNode[] = []
  for (const child of childElements) {
    if (budget.count <= 0) break
    const tag = tagOf(child)
    const grandChildren = buildPreviewChildren(child, baseUrl, depth + 1, budget, candidateMap)
    if (!PREVIEW_TAGS.has(tag)) {
      // Flatten unknown wrapper tags while keeping their safe children
      nodes.push(...grandChildren)
      continue
    }
    const text = typeof child.textContent === 'string' ? child.textContent.replace(/\s+/g, ' ').trim() : ''
    const isLeafLike = tag === 'a' || tag === 'span' || tag === 'p' || tag === 'time' || tag === 'img' || /^h[1-4]$/.test(tag)
    const node: SanitizedPreviewNode = {
      tag: tag as SanitizedPreviewNode['tag'],
      children: grandChildren,
      ...(isLeafLike || grandChildren.length === 0 ? { text: text.slice(0, 280) } : {}),
      ...(child.getAttribute?.('class') ? { classNameHint: String(child.getAttribute('class')).slice(0, 60) } : {}),
      pickerPath: buildElementPath(child),
    }
    if (tag === 'a') {
      const href = safeResolveUrl(String(child.getAttribute?.('href') ?? ''), baseUrl)
      if (href) node.href = href
    }
    if (tag === 'time' || tag === 'span' || tag === 'div' || tag === 'p') {
      const dt = child.getAttribute?.('datetime')
      if (dt) node.text = `${text.slice(0, 240)} (${String(dt).slice(0, 40)})`
    }
    if (tag === 'img') {
      const src = safeResolveUrl(String(child.getAttribute?.('src') ?? ''), baseUrl)
      if (src) node.src = src
    }
    const candidateIndex = candidateMap.get(child)
    if (candidateIndex !== undefined) node.candidateIndex = candidateIndex
    budget.count -= 1
    nodes.push(node)
  }
  return nodes
}

export function buildPreviewTree(
  doc: DomDocumentLike,
  baseUrl: string,
  recipe: SelectorRecipe | null,
): SanitizedPreviewNode[] {
  const anyDoc = doc as unknown as AnyDocument
  const root = anyDoc.body ?? anyDoc.documentElement
  if (!root) return []
  const candidateMap = new Map<AnyElement, number>()
  if (recipe) {
    try {
      const candidates = toArray(anyDoc.querySelectorAll(recipe.itemSelector)).slice(0, 60)
      candidates.forEach((el, idx) => candidateMap.set(el, idx))
    } catch {
      // ignore invalid selector
    }
  }
  const budget = { count: MAX_PREVIEW_NODES }
  return buildPreviewChildren(root, baseUrl, 0, budget, candidateMap)
}

export function validateSelectorFields(input: {
  itemSelector: string
  titleSelector: string
  linkSelector: string
  summarySelector?: string
  dateSelector?: string
}): string | null {
  if (!isSafeSelector(input.itemSelector)) return '条目容器选择器无效'
  if (!isSafeSelector(input.titleSelector)) return '标题选择器无效'
  if (!isSafeSelector(input.linkSelector)) return '链接选择器无效'
  if (input.summarySelector && !isSafeSelector(input.summarySelector)) return '摘要选择器无效'
  if (input.dateSelector && !isSafeSelector(input.dateSelector)) return '日期选择器无效'
  return null
}

export function buildSelectorResult(
  doc: DomDocumentLike,
  baseUrl: string,
  selectors: {
    itemSelector: string
    titleSelector: string
    linkSelector: string
    summarySelector?: string
    dateSelector?: string
  },
  precomputed?: Pick<SelectorInferenceResult, 'items' | 'totalCandidates'>,
): WebWatchSelectorTestResult {
  const recipeCheck = validateSelectorFields(selectors)
  if (recipeCheck) {
    return {
      ok: false,
      itemSelector: selectors.itemSelector,
      titleSelector: selectors.titleSelector,
      linkSelector: selectors.linkSelector,
      summarySelector: selectors.summarySelector ?? '',
      dateSelector: selectors.dateSelector ?? '',
      matchedCount: 0,
      totalCandidates: 0,
      coverage: 0,
      items: [],
      warnings: [],
      error: recipeCheck,
    }
  }
  const extracted = precomputed ?? extractItemsWithCandidateCount(
    doc,
    {
      itemSelector: selectors.itemSelector,
      titleSelector: selectors.titleSelector,
      linkSelector: selectors.linkSelector,
      summarySelector: selectors.summarySelector ?? '',
      dateSelector: selectors.dateSelector ?? '',
    },
    baseUrl,
  )
  const items = extracted.items
  const totalCandidates = extracted.totalCandidates
  const coverage = computeSelectorCoverage(items, totalCandidates)
  const warnings: string[] = []
  if (items.length === 0) warnings.push('未匹配到任何条目，请重新点选条目容器或检查选择器')
  if (!selectors.dateSelector) warnings.push('未选择日期字段：入库时间将如实标记为未知时间（unknown）')
  if (!selectors.summarySelector) warnings.push('未选择摘要字段：摘要将回退为标题文本')
  if (totalCandidates > 0 && items.length > 0 && items.length < totalCandidates * 0.5) {
    warnings.push(`仅提取到 ${items.length}/${totalCandidates} 个候选项，建议检查条目容器选择器`)
  }
  return {
    ok: items.length > 0,
    itemSelector: selectors.itemSelector,
    titleSelector: selectors.titleSelector,
    linkSelector: selectors.linkSelector,
    summarySelector: selectors.summarySelector ?? '',
    dateSelector: selectors.dateSelector ?? '',
    matchedCount: coverage.matchedCount,
    totalCandidates: coverage.totalCandidates,
    coverage: coverage.coverage,
    items: items.slice(0, 20),
    warnings,
    ...(items.length === 0 ? { error: '未提取到任何有效条目' } : {}),
  }
}
