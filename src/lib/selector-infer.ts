import type { SelectorRecipe, WebWatchSelectorTestItem } from '../../src/contracts/r20'

export interface DomElementLike {
  tagName?: string | null
  nodeName?: string | null
  textContent?: string | null
  children?: ArrayLike<DomElementLike> | null
  parentElement?: DomElementLike | null
  parentNode?: unknown
  getAttribute?: (name: string) => string | null | undefined
  hasAttribute?: (name: string) => boolean
  querySelectorAll?: (selector: string) => ArrayLike<DomElementLike>
  querySelector?: (selector: string) => DomElementLike | null
}

export interface DomDocumentLike {
  querySelector?: (selector: string) => DomElementLike | null
  querySelectorAll?: (selector: string) => ArrayLike<DomElementLike>
  body?: DomElementLike | null
  documentElement?: DomElementLike | null
}

const MAX_ITEMS = 100
const MAX_SELECTOR_LENGTH = 240
const NOISE_PATTERN = /(^|[\s_-])(nav|menu|header|footer|sidebar|banner|advert|ads?|promo|breadcrumb|related|recommend|comment|share|social|pagination|pager|toolbar)([\s_-]|$)/i
const CLASS_TOKEN = /^[A-Za-z_][A-Za-z0-9_-]{0,48}$/
const HASHED_CLASS = /(?:^|[-_])(?:[a-z0-9]{6,}|[a-f0-9]{8,})$/i
const DATE_CLASS = /date|time|publish|posted|updated|when|timestamp/i
const SUMMARY_CLASS = /summary|excerpt|desc|abstract|intro|snippet|brief/i

function tagOf(element: DomElementLike | null | undefined): string {
  if (!element) return ''
  const raw = element.tagName || element.nodeName || ''
  return String(raw).toLowerCase()
}

function getAttr(element: DomElementLike | null | undefined, name: string): string {
  if (!element || typeof element.getAttribute !== 'function') return ''
  try {
    const value = element.getAttribute(name)
    return typeof value === 'string' ? value : ''
  } catch {
    return ''
  }
}

function textOf(element: DomElementLike | null | undefined): string {
  const raw = element?.textContent
  return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : ''
}

function elementChildren(element: DomElementLike | null | undefined): DomElementLike[] {
  if (!element || !element.children) return []
  const out: DomElementLike[] = []
  const list = element.children
  for (let i = 0; i < (list.length ?? 0); i += 1) {
    const child = list[i]
    if (child && tagOf(child)) out.push(child)
  }
  return out
}

function parentOf(element: DomElementLike | null | undefined): DomElementLike | null {
  if (!element) return null
  if (element.parentElement && tagOf(element.parentElement)) return element.parentElement
  const pn = element.parentNode as DomElementLike | null | undefined
  if (pn && typeof pn === 'object' && tagOf(pn)) return pn
  return null
}

function queryAll(root: DomElementLike | DomDocumentLike | null | undefined, selector: string): DomElementLike[] {
  if (!root || !selector.trim() || typeof root.querySelectorAll !== 'function') return []
  try {
    const list = root.querySelectorAll(selector)
    const out: DomElementLike[] = []
    for (let i = 0; i < (list.length ?? 0); i += 1) {
      const item = list[i]
      if (item && tagOf(item)) out.push(item)
    }
    return out
  } catch {
    return []
  }
}

function queryFirst(root: DomElementLike | DomDocumentLike | null | undefined, selector: string): DomElementLike | null {
  if (!root || !selector.trim()) return null
  if (typeof root.querySelector === 'function') {
    try {
      const found = root.querySelector(selector)
      if (found && tagOf(found)) return found
    } catch {
      // fall back to querySelectorAll
    }
  }
  const all = queryAll(root, selector)
  return all[0] ?? null
}

function classTokens(element: DomElementLike | null | undefined): string[] {
  const raw = getAttr(element, 'class')
  if (!raw) return []
  return raw
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0 && token.length <= 48 && CLASS_TOKEN.test(token))
}

function stableClasses(element: DomElementLike | null | undefined): string[] {
  return classTokens(element).filter((token) => !HASHED_CLASS.test(token))
}

function classSignature(element: DomElementLike): string {
  const first = stableClasses(element)[0] ?? ''
  return `${tagOf(element)}.${first}`
}

function isNoise(element: DomElementLike): boolean {
  const tag = tagOf(element)
  if (tag === 'nav' || tag === 'footer' || tag === 'header' || tag === 'aside') return true
  const id = getAttr(element, 'id')
  const cls = getAttr(element, 'class')
  const role = getAttr(element, 'role')
  if (role === 'navigation' || role === 'banner' || role === 'contentinfo') return true
  return NOISE_PATTERN.test(`${id} ${cls}`)
}

export function buildElementPath(element: DomElementLike): string {
  const segments: string[] = []
  let current: DomElementLike | null = element
  let guard = 0
  while (current && guard < 40) {
    const tag = tagOf(current)
    if (!tag || tag === 'html') break
    const parent = parentOf(current)
    let index = 1
    if (parent) {
      const siblings = elementChildren(parent).filter((child) => tagOf(child) === tag)
      const pos = siblings.indexOf(current)
      index = pos >= 0 ? pos + 1 : 1
    }
    segments.unshift(`${tag}:nth-of-type(${index})`)
    if (tag === 'body') break
    current = parent
    guard += 1
  }
  return segments.join(' > ')
}

function selectorForContainer(parent: DomElementLike | null, representative: DomElementLike): string {
  const tag = tagOf(representative)
  const classes = stableClasses(representative)
  let base = classes.length > 0 ? `${tag}.${classes[0]}` : tag
  if (parent) {
    const parentTag = tagOf(parent)
    const parentId = getAttr(parent, 'id').trim()
    if (parentId && /^[A-Za-z_][A-Za-z0-9_-]*$/.test(parentId)) {
      return `#${parentId} > ${base}`
    }
    const parentClasses = stableClasses(parent)
    if (parentClasses.length > 0 && parentTag !== 'body') {
      const parentSel = `${parentTag}.${parentClasses[0]}`
      return `${parentSel} > ${base}`
    }
    if (parentTag === 'body') return `body > ${base}`
  }
  // absolute-ish fallback
  return base
}

interface ContainerChoice {
  representative: DomElementLike
  parent: DomElementLike | null
  siblings: DomElementLike[]
  score: number
}

export interface SelectorInferenceResult {
  recipe: SelectorRecipe
  items: WebWatchSelectorTestItem[]
  totalCandidates: number
}

function chooseContainer(point: DomElementLike): ContainerChoice | null {
  let best: ContainerChoice | null = null
  let current: DomElementLike | null = point
  for (let depth = 0; depth < 7 && current; depth += 1) {
    const parent = parentOf(current)
    if (!parent) break
    const tag = tagOf(current)
    const sig = classSignature(current)
    const allSiblings = elementChildren(parent).filter((child) => tagOf(child) === tag)
    let siblings = allSiblings.filter((child) => classSignature(child) === sig)
    if (siblings.length < 2) siblings = allSiblings
    if (siblings.length >= 2 && siblings.length <= 120) {
      const linkSiblings = siblings.filter((sib) => queryFirst(sib, 'a[href]') !== null)
      if (linkSiblings.length >= 2) {
        const avgText =
          siblings.reduce((sum, sib) => sum + textOf(sib).length, 0) / Math.max(1, siblings.length)
        const dateBonus = siblings.some((sib) => queryFirst(sib, 'time') !== null || /\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/.test(textOf(sib))) ? 4 : 0
        const tagBonus = tag === 'article' || tag === 'li' ? 3 : 0
        const noisePenalty = isNoise(current) || isNoise(parent) ? -12 : 0
        const textScore = Math.min(6, avgText / 40)
        const linkRatio = linkSiblings.length / siblings.length
        const score = siblings.length * 1.2 + linkRatio * 8 + textScore + dateBonus + tagBonus + noisePenalty
        if (!best || score > best.score) {
          best = { representative: current, parent, siblings, score }
        }
      }
    }
    current = parent
  }
  return best
}

function findCommonAncestor(a: DomElementLike, b: DomElementLike): DomElementLike | null {
  const ancestors = new Set<DomElementLike>()
  let cur: DomElementLike | null = a
  let guard = 0
  while (cur && guard < 50) {
    ancestors.add(cur)
    cur = parentOf(cur)
    guard += 1
  }
  cur = b
  guard = 0
  while (cur && guard < 50) {
    if (ancestors.has(cur)) return cur
    cur = parentOf(cur)
    guard += 1
  }
  return null
}

function directChildUnder(ancestor: DomElementLike, element: DomElementLike): DomElementLike | null {
  let cur: DomElementLike | null = element
  let guard = 0
  while (cur && guard < 50) {
    const parent = parentOf(cur)
    if (parent === ancestor) return cur
    cur = parent
    guard += 1
  }
  return null
}

function refineWithSecondPoint(
  doc: DomDocumentLike,
  first: DomElementLike,
  second: DomElementLike,
): ContainerChoice | null {
  const lca = findCommonAncestor(first, second)
  if (!lca) return null
  const firstChild = directChildUnder(lca, first)
  const secondChild = directChildUnder(lca, second)
  if (!firstChild || !secondChild || firstChild === secondChild) return null
  if (tagOf(firstChild) !== tagOf(secondChild)) return null
  const firstCls = stableClasses(firstChild)[0] ?? ''
  const secondCls = stableClasses(secondChild)[0] ?? ''
  if (firstCls && secondCls && firstCls !== secondCls) return null
  const tag = tagOf(firstChild)
  const siblings = elementChildren(lca).filter((child) => tagOf(child) === tag)
  if (siblings.length < 2) return null
  return { representative: firstChild, parent: lca, siblings, score: 100 }
}

function pickSelectorPresent(items: DomElementLike[], candidateSelectors: string[]): string {
  for (const selector of candidateSelectors) {
    let present = 0
    for (const item of items) {
      if (queryFirst(item, selector)) present += 1
    }
    if (present >= Math.max(1, Math.ceil(items.length * 0.6))) return selector
  }
  return ''
}

function detectDateSelector(items: DomElementLike[]): string {
  if (items.length === 0) return ''
  if (items.some((item) => queryFirst(item, 'time'))) return 'time'
  for (const item of items.slice(0, 1)) {
    for (const scope of [(item.querySelectorAll?.('*') ?? []) as ArrayLike<DomElementLike>]) {
      const list = Array.from({ length: scope.length ?? 0 }, (_, i) => scope[i]).filter(Boolean)
      for (const node of list) {
        const tag = tagOf(node)
        if (!tag) continue
        const cls = classTokens(node).join(' ')
        if (DATE_CLASS.test(cls)) {
          const classes = stableClasses(node)
          const candidate = classes.length > 0 ? `${tag}.${classes[0]}` : tag
          let present = 0
          for (const other of items) if (queryFirst(other, candidate)) present += 1
          if (present >= Math.max(1, Math.ceil(items.length * 0.6))) return candidate
        }
      }
    }
  }
  return ''
}

function detectSummarySelector(items: DomElementLike[], titleSelector: string, linkSelector: string): string {
  const candidates = ['p', ...['summary', 'excerpt', 'desc', 'abstract', 'intro', 'snippet'].flatMap((name) => [`[class*="${name}"]`])]
  for (const selector of candidates) {
    if (selector === titleSelector || selector === linkSelector) continue
    let present = 0
    for (const item of items) if (queryFirst(item, selector)) present += 1
    if (present >= Math.max(1, Math.ceil(items.length * 0.6))) return selector
  }
  return ''
}

function parseDateValue(raw: string): string | undefined {
  const value = raw.trim()
  if (!value) return undefined
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return undefined
  const now = Date.now()
  if (ms > now + 24 * 3_600_000) return undefined
  if (ms < Date.UTC(1995, 0, 1)) return undefined
  return new Date(ms).toISOString()
}

function extractDateFromElement(element: DomElementLike | null): string | undefined {
  if (!element) return undefined
  const attr = getAttr(element, 'datetime') || getAttr(element, 'content') || getAttr(element, 'title')
  if (attr) {
    const parsed = parseDateValue(attr)
    if (parsed) return parsed
  }
  return parseDateValue(textOf(element))
}

function resolveHttpLink(rawHref: string, baseUrl?: string): string {
  const href = rawHref.trim()
  if (!href) return ''
  const lower = href.toLowerCase()
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) return ''
  try {
    const resolved = baseUrl ? new URL(href, baseUrl) : new URL(href)
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return ''
    if (resolved.username || resolved.password) return ''
    resolved.hash = ''
    return resolved.toString()
  } catch {
    return ''
  }
}

function buildRecipeFromChoice(
  doc: DomDocumentLike,
  choice: ContainerChoice,
  baseUrl?: string,
): SelectorInferenceResult | null {
  const itemSelector = selectorForContainer(choice.parent, choice.representative)
  let candidates = queryAll(doc, itemSelector)
  let selector = itemSelector
  if (candidates.length < 2) {
    const tag = tagOf(choice.representative)
    const cls = stableClasses(choice.representative)[0]
    const simple = cls ? `${tag}.${cls}` : tag
    const simpleCandidates = queryAll(doc, simple)
    if (simpleCandidates.length >= 2) {
      selector = simple
      candidates = simpleCandidates
    }
  }
  if (candidates.length < 2) {
    const tag = tagOf(choice.representative)
    const tagCandidates = queryAll(doc, tag)
    if (tagCandidates.length >= 2) {
      selector = tag
      candidates = tagCandidates
    }
  }
  if (candidates.length < 2) return null

  const sample = candidates.slice(0, 20)
  const linkSelector = sample.some((item) => queryFirst(item, 'a[href]')) ? 'a[href]' : 'a'
  const headingSelector = pickSelectorPresent(sample, ['h1', 'h2', 'h3', 'h4'])
  const titleSelector = headingSelector || linkSelector
  const summarySelector = detectSummarySelector(sample, titleSelector, linkSelector)
  const dateSelector = detectDateSelector(sample)

  const recipeDraft: SelectorRecipe = {
    version: 1,
    ...(baseUrl ? { pageUrl: baseUrl } : {}),
    itemSelector: selector,
    titleSelector,
    linkSelector,
    summarySelector,
    dateSelector,
    confidence: 0,
    matchedCount: 0,
    totalCandidates: candidates.length,
  }
  const items = extractItemsFromContainers(candidates, recipeDraft, baseUrl)
  if (items.length === 0) return null
  const withDate = items.filter((item) => Boolean(item.date)).length
  const withSummary = items.filter((item) => Boolean(item.summary)).length
  const coverage = items.length / Math.max(1, candidates.length)
  const confidenceRaw =
    0.45 +
    Math.min(0.2, coverage * 0.2) +
    (dateSelector ? 0.15 : 0) +
    (summarySelector ? 0.1 : 0) +
    Math.min(0.1, (withDate / Math.max(1, items.length)) * 0.1) +
    (withSummary > 0 ? 0.02 : 0)
  const recipe: SelectorRecipe = {
    ...recipeDraft,
    confidence: Math.round(Math.min(1, Math.max(0, confidenceRaw)) * 100) / 100,
    matchedCount: items.length,
  }
  return { recipe, items, totalCandidates: candidates.length }
}

/**
 * Infer selectors from one optional clicked element (1-point) and an optional
 * second clicked element used for LCA calibration. Pure TypeScript, no DOM globals.
 */
export function inferSelectorsFromDocument(
  doc: DomDocumentLike,
  options: { points?: DomElementLike[]; baseUrl?: string; clicked?: DomElementLike } = {},
): SelectorRecipe | null {
  return inferSelectorsDetailedFromDocument(doc, options)?.recipe ?? null
}

export function inferSelectorsDetailedFromDocument(
  doc: DomDocumentLike,
  options: { points?: DomElementLike[]; baseUrl?: string; clicked?: DomElementLike } = {},
): SelectorInferenceResult | null {
  const points = [...(options.points ?? [])]
  if (options.clicked && !points.includes(options.clicked)) points.unshift(options.clicked)

  if (points.length >= 2) {
    const refined = refineWithSecondPoint(doc, points[0], points[1])
    if (refined) {
      const built = buildRecipeFromChoice(doc, refined, options.baseUrl)
      if (built) return built
    }
  }
  if (points.length >= 1) {
    const choice = chooseContainer(points[0])
    if (choice) {
      const built = buildRecipeFromChoice(doc, choice, options.baseUrl)
      if (built) return built
    }
    // The clicked node itself may be an item container; try it directly.
    const parent = parentOf(points[0])
    if (parent) {
      const tag = tagOf(points[0])
      const siblings = elementChildren(parent).filter((child) => tagOf(child) === tag)
      if (siblings.length >= 2) {
        return buildRecipeFromChoice(doc, { representative: points[0], parent, siblings, score: 50 }, options.baseUrl)
      }
    }
    return null
  }

  // Auto inference: score repeated sibling-like groups containing links.
  const all = queryAll(doc, '*').slice(0, 4000)
  const groups = new Map<string, DomElementLike[]>()
  for (const element of all) {
    if (isNoise(element)) continue
    const tag = tagOf(element)
    if (tag === 'html' || tag === 'body' || tag === 'a' || tag === 'span' || tag === 'p' || tag === 'time') continue
    if (!queryFirst(element, 'a[href]')) continue
    const textLen = textOf(element).length
    if (textLen < 12 || textLen > 2000) continue
    const key = classSignature(element)
    const bucket = groups.get(key)
    if (bucket) bucket.push(element)
    else groups.set(key, [element])
  }
  const ranked = Array.from(groups.values())
    .filter((bucket) => bucket.length >= 3)
    .map((bucket) => {
      const avgLen = bucket.reduce((sum, el) => sum + textOf(el).length, 0) / bucket.length
      const dateBonus = bucket.some((el) => queryFirst(el, 'time')) ? 5 : 0
      const tag = tagOf(bucket[0])
      const tagBonus = tag === 'article' || tag === 'li' ? 4 : 0
      return { bucket, score: bucket.length * 1.5 + Math.min(8, avgLen / 50) + dateBonus + tagBonus }
    })
    .sort((a, b) => b.score - a.score)

  for (const entry of ranked.slice(0, 5)) {
    const choice = chooseContainer(entry.bucket[0])
    if (!choice) continue
    const built = buildRecipeFromChoice(doc, choice, options.baseUrl)
    if (built && built.recipe.matchedCount >= 2) return built
  }
  return null
}

function extractItemsFromContainers(
  containers: DomElementLike[],
  recipe: Pick<SelectorRecipe, 'titleSelector' | 'linkSelector' | 'summarySelector' | 'dateSelector'>,
  baseUrl?: string,
): WebWatchSelectorTestItem[] {
  const items: WebWatchSelectorTestItem[] = []
  const seen = new Set<string>()
  for (const container of containers.slice(0, MAX_ITEMS)) {
    const linkEl = queryFirst(container, recipe.linkSelector || 'a[href]') ?? queryFirst(container, 'a[href]')
    const rawHref = linkEl ? getAttr(linkEl, 'href') : ''
    const link = resolveHttpLink(rawHref, baseUrl)
    if (!link) continue
    const titleEl = recipe.titleSelector ? queryFirst(container, recipe.titleSelector) : null
    let title = titleEl ? textOf(titleEl) : ''
    if (!title && linkEl) title = textOf(linkEl)
    if (!title) continue
    const summaryEl = recipe.summarySelector ? queryFirst(container, recipe.summarySelector) : null
    const summary = summaryEl ? textOf(summaryEl).slice(0, 400) : ''
    let date: string | undefined
    if (recipe.dateSelector) {
      const dateEl = queryFirst(container, recipe.dateSelector)
      date = extractDateFromElement(dateEl)
    }
    if (seen.has(link)) continue
    seen.add(link)
    items.push({ title: title.slice(0, 300), link, summary, ...(date ? { date } : {}) })
  }
  return items
}

export function extractItemsFromDocument(
  doc: DomDocumentLike,
  recipe: Pick<SelectorRecipe, 'itemSelector' | 'titleSelector' | 'linkSelector' | 'summarySelector' | 'dateSelector'>,
  baseUrl?: string,
): WebWatchSelectorTestItem[] {
  return extractItemsFromContainers(queryAll(doc, recipe.itemSelector), recipe, baseUrl)
}

export function extractItemsWithCandidateCount(
  doc: DomDocumentLike,
  recipe: Pick<SelectorRecipe, 'itemSelector' | 'titleSelector' | 'linkSelector' | 'summarySelector' | 'dateSelector'>,
  baseUrl?: string,
): { items: WebWatchSelectorTestItem[]; totalCandidates: number } {
  const containers = queryAll(doc, recipe.itemSelector)
  return {
    items: extractItemsFromContainers(containers, recipe, baseUrl),
    totalCandidates: containers.length,
  }
}

export function computeSelectorCoverage(items: WebWatchSelectorTestItem[], totalCandidates: number): {
  matchedCount: number
  totalCandidates: number
  coverage: number
} {
  const matched = items.length
  const total = Math.max(0, Math.floor(totalCandidates))
  return {
    matchedCount: matched,
    totalCandidates: total,
    coverage: total > 0 ? Math.round(Math.min(1, matched / total) * 1000) / 1000 : 0,
  }
}

export function countCandidateElements(doc: DomDocumentLike, itemSelector: string): number {
  return queryAll(doc, itemSelector).length
}

export function isSafeSelector(selector: string): boolean {
  if (typeof selector !== 'string') return false
  const value = selector.trim()
  if (!value || value.length > MAX_SELECTOR_LENGTH) return false
  if (/[{};@<>]/.test(value.replace(/\s*>\s*/g, ' '))) return false
  if (/javascript:|data:|vbscript:|expression\s*\(/i.test(value)) return false
  if (/[\r\n\t]/.test(value)) return false
  return true
}

export function exportRecipeJson(recipe: SelectorRecipe): string {
  return JSON.stringify(recipe, null, 2)
}

export function validateRecipeJson(raw: string | unknown): { ok: true; recipe: SelectorRecipe } | { ok: false; error: string } {
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw)
    } catch {
      return { ok: false, error: 'Invalid recipe JSON' }
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Recipe must be an object' }
  }
  const rec = parsed as Record<string, unknown>
  if (rec.version !== 1) return { ok: false, error: 'Unsupported recipe version' }
  for (const field of ['itemSelector', 'titleSelector', 'linkSelector'] as const) {
    if (typeof rec[field] !== 'string' || !isSafeSelector(rec[field] as string)) {
      return { ok: false, error: `Invalid ${field}` }
    }
  }
  for (const field of ['summarySelector', 'dateSelector'] as const) {
    if (rec[field] !== undefined && rec[field] !== null) {
      if (typeof rec[field] !== 'string') return { ok: false, error: `Invalid ${field}` }
      if ((rec[field] as string).trim() && !isSafeSelector(rec[field] as string)) {
        return { ok: false, error: `Invalid ${field}` }
      }
    }
  }
  let pageUrl: string | undefined
  if (typeof rec.pageUrl === 'string' && rec.pageUrl.trim()) {
    try {
      const parsedUrl = new URL(rec.pageUrl.trim())
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        return { ok: false, error: 'Recipe pageUrl must use http or https' }
      }
      if (parsedUrl.username || parsedUrl.password) return { ok: false, error: 'Recipe pageUrl must not include credentials' }
      pageUrl = parsedUrl.toString()
    } catch {
      return { ok: false, error: 'Invalid recipe pageUrl' }
    }
  }
  const confidenceNum = Number(rec.confidence)
  const matchedNum = Number(rec.matchedCount)
  const totalNum = Number(rec.totalCandidates)
  return {
    ok: true,
    recipe: {
      version: 1,
      ...(pageUrl ? { pageUrl } : {}),
      itemSelector: String(rec.itemSelector).trim(),
      titleSelector: String(rec.titleSelector).trim(),
      linkSelector: String(rec.linkSelector).trim(),
      summarySelector: typeof rec.summarySelector === 'string' ? rec.summarySelector.trim() : '',
      dateSelector: typeof rec.dateSelector === 'string' ? rec.dateSelector.trim() : '',
      confidence: Number.isFinite(confidenceNum) ? Math.min(1, Math.max(0, confidenceNum)) : 0,
      matchedCount: Number.isFinite(matchedNum) && matchedNum >= 0 ? Math.floor(matchedNum) : 0,
      totalCandidates: Number.isFinite(totalNum) && totalNum >= 0 ? Math.floor(totalNum) : 0,
    },
  }
}
