import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { parseHTML } from 'linkedom'
import type {
  SanitizedPreviewNode,
  SelectorRecipe,
  WebWatchPreviewResult,
  WebWatchSelectorInferResult,
  WebWatchSelectorTestResult,
  WebWatchSource,
  WebWatchSourceInput,
  WebWatchSyncResult,
} from '../../src/contracts/r20'
import type { FetchLike } from './net-client'
import type { RouteTracker, SourceRoutingConfig } from '../../src/contracts/source-routing'
import type { CandidateIndex } from './clustering'
import {
  buildElementPath,
  computeSelectorCoverage,
  countCandidateElements,
  extractItemsFromDocument,
  inferSelectorsFromDocument,
  isSafeSelector,
  type DomDocumentLike,
  type DomElementLike,
} from '../../src/lib/selector-infer'
import { assertSafeWatchUrl, fetchWatchText, parseSafePublishedDate } from './watch-net'
import { ingestWatchItems } from './external-watch-ingest'
import { createRouteAwareFetch } from './net-client'
import { isProxyConfigured, resolveProxyMode, resolveSourceRoutePlan } from './source-routing'

type Row = Record<string, unknown>

interface AnyElement extends DomElementLike {
  attributes?: ArrayLike<{ name?: string; value?: string }>
  removeAttribute?: (name: string) => void
  remove?: () => void
  textContent?: string | null
}

interface AnyDocument {
  querySelectorAll: (selector: string) => ArrayLike<AnyElement>
  querySelector: (selector: string) => AnyElement | null
  body?: AnyElement | null
  documentElement?: AnyElement | null
}

const MAX_PREVIEW_NODES = 360
const MAX_PREVIEW_DEPTH = 8
const ALLOWED_CATEGORIES = new Set(['ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports'])
const PREVIEW_TAGS = new Set([
  'div', 'article', 'li', 'section', 'a', 'span', 'h1', 'h2', 'h3', 'h4', 'p', 'time', 'img', 'ul', 'ol',
])

function toArray<T>(list: ArrayLike<T> | null | undefined): T[] {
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

function safeResolveUrl(raw: string, baseUrl: string): string | undefined {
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
  const { document } = parseHTML(html)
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

function buildPreviewTree(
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

export interface WebWatchFetchOptions {
  fetchImpl?: FetchLike
  timeoutMs?: number
  maxBytes?: number
}

export async function previewWebWatchPage(
  pageUrl: string,
  options: WebWatchFetchOptions = {},
): Promise<WebWatchPreviewResult> {
  const emptyCounts = { scripts: 0, iframes: 0, forms: 0, eventAttrs: 0, unsafeLinks: 0, metaRefresh: 0 }
  try {
    assertSafeWatchUrl(pageUrl)
    const fetched = await fetchWatchText(pageUrl, {
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
      maxBytes: options.maxBytes,
    })
    if (fetched.status < 200 || fetched.status >= 300) {
      return { ok: false, nodes: [], itemCount: 0, strippedCounts: emptyCounts, error: `HTTP ${fetched.status}` }
    }
    const { document, strippedCounts } = sanitizeWatchHtml(fetched.text)
    const recipe = inferSelectorsFromDocument(document, { baseUrl: fetched.finalUrl })
    const nodes = buildPreviewTree(document, fetched.finalUrl, recipe)
    const titleEl = document.querySelector?.('title')
    const title = titleEl && typeof titleEl.textContent === 'string' ? titleEl.textContent.trim().slice(0, 160) : undefined
    return {
      ok: true,
      pageUrl,
      finalUrl: fetched.finalUrl,
      ...(title ? { title } : {}),
      nodes,
      itemCount: recipe?.matchedCount ?? 0,
      ...(recipe ? { inferredRecipe: recipe } : {}),
      strippedCounts,
      bytes: fetched.bytes,
    }
  } catch (error) {
    return {
      ok: false,
      nodes: [],
      itemCount: 0,
      strippedCounts: emptyCounts,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

function validateSelectorFields(input: {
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

function buildSelectorResult(
  doc: DomDocumentLike,
  baseUrl: string,
  selectors: {
    itemSelector: string
    titleSelector: string
    linkSelector: string
    summarySelector?: string
    dateSelector?: string
  },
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
  const totalCandidates = countCandidateElements(doc, selectors.itemSelector)
  const items = extractItemsFromDocument(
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

export async function testWebWatchSelectors(
  input: {
    pageUrl: string
    itemSelector: string
    titleSelector: string
    linkSelector: string
    summarySelector?: string
    dateSelector?: string
  },
  options: WebWatchFetchOptions = {},
): Promise<WebWatchSelectorTestResult> {
  const base: WebWatchSelectorTestResult = {
    ok: false,
    itemSelector: String(input?.itemSelector ?? ''),
    titleSelector: String(input?.titleSelector ?? ''),
    linkSelector: String(input?.linkSelector ?? ''),
    summarySelector: String(input?.summarySelector ?? ''),
    dateSelector: String(input?.dateSelector ?? ''),
    matchedCount: 0,
    totalCandidates: 0,
    coverage: 0,
    items: [],
    warnings: [],
  }
  try {
    assertSafeWatchUrl(input.pageUrl)
    const fetched = await fetchWatchText(input.pageUrl, {
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
      maxBytes: options.maxBytes,
    })
    if (fetched.status < 200 || fetched.status >= 300) {
      return { ...base, error: `HTTP ${fetched.status}` }
    }
    const { document } = sanitizeWatchHtml(fetched.text)
    return buildSelectorResult(document, fetched.finalUrl, input)
  } catch (error) {
    return { ...base, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function inferWebWatchSelectors(
  input: { pageUrl: string; pointPaths: string[] },
  options: WebWatchFetchOptions = {},
): Promise<WebWatchSelectorInferResult> {
  const emptyBase: WebWatchSelectorInferResult = {
    ok: false,
    itemSelector: '',
    titleSelector: '',
    linkSelector: '',
    summarySelector: '',
    dateSelector: '',
    matchedCount: 0,
    totalCandidates: 0,
    coverage: 0,
    items: [],
    warnings: [],
  }
  try {
    assertSafeWatchUrl(input.pageUrl)
    const paths = (Array.isArray(input.pointPaths) ? input.pointPaths : [])
      .map((p) => String(p ?? '').trim())
      .filter((p) => p && isSafeSelector(p))
      .slice(0, 2)
    if (paths.length === 0) return { ...emptyBase, error: '请先点选至少一个条目容器' }
    const fetched = await fetchWatchText(input.pageUrl, {
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
      maxBytes: options.maxBytes,
    })
    if (fetched.status < 200 || fetched.status >= 300) {
      return { ...emptyBase, error: `HTTP ${fetched.status}` }
    }
    const { document } = sanitizeWatchHtml(fetched.text)
    const anyDoc = document as unknown as AnyDocument
    const points: AnyElement[] = []
    for (const path of paths) {
      let el: AnyElement | null = null
      try {
        el = anyDoc.querySelector(path)
      } catch {
        el = null
      }
      if (el) points.push(el)
    }
    if (points.length === 0) return { ...emptyBase, error: '点选的节点未找到，请刷新预览后重试' }
    const recipe = inferSelectorsFromDocument(document, { points: points as DomElementLike[], baseUrl: fetched.finalUrl })
    if (!recipe) return { ...emptyBase, error: '无法从所选节点推导出重复条目，请尝试再点选一个同类条目' }
    const result = buildSelectorResult(document, fetched.finalUrl, recipe)
    return { ...result, recipe }
  } catch (error) {
    return { ...emptyBase, error: error instanceof Error ? error.message : String(error) }
  }
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

function rowToSource(row: Row): WebWatchSource {
  const source: WebWatchSource = {
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    pageUrl: String(row.page_url ?? ''),
    itemSelector: String(row.item_selector ?? ''),
    titleSelector: String(row.title_selector ?? ''),
    linkSelector: String(row.link_selector ?? ''),
    summarySelector: String(row.summary_selector ?? ''),
    dateSelector: String(row.date_selector ?? ''),
    category: (ALLOWED_CATEGORIES.has(String(row.category)) ? String(row.category) : 'hot') as WebWatchSource['category'],
    region: String(row.region) === 'global' ? 'global' : 'cn',
    enabled: Number(row.enabled ?? 1) === 1,
    consecutiveFailures: Number(row.consecutive_failures ?? 0),
    itemCount: Number(row.item_count ?? 0),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  }
  if (row.last_synced_at != null) source.lastSyncedAt = String(row.last_synced_at)
  if (row.last_success_at != null) source.lastSuccessAt = String(row.last_success_at)
  if (row.last_error != null) source.lastError = String(row.last_error)
  if (row.cooldown_until != null) source.cooldownUntil = String(row.cooldown_until)
  return source
}

export function listWebWatchSources(db: DatabaseSync): WebWatchSource[] {
  try {
    const rows = db.prepare('SELECT * FROM web_watch_sources ORDER BY updated_at DESC').all() as Row[]
    return rows.map(rowToSource)
  } catch {
    return []
  }
}

export function getWebWatchSource(db: DatabaseSync, id: string): WebWatchSource | null {
  try {
    const row = db.prepare('SELECT * FROM web_watch_sources WHERE id = ?').get(id) as Row | undefined
    return row ? rowToSource(row) : null
  } catch {
    return null
  }
}

function normalizeName(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').slice(0, 80) : ''
}

export function createWebWatchSource(
  db: DatabaseSync,
  input: WebWatchSourceInput,
  nowIso = new Date().toISOString(),
): { ok: true; source: WebWatchSource } | { ok: false; error: string } {
  const name = normalizeName(input?.name)
  if (!name) return { ok: false, error: '请填写监测源名称' }
  let pageUrl: string
  try {
    const parsed = assertSafeWatchUrl(String(input?.pageUrl ?? ''))
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('仅支持 http/https 页面')
    pageUrl = parsed.toString()
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '页面地址无效' }
  }
  const selectors = {
    itemSelector: String(input?.itemSelector ?? '').trim(),
    titleSelector: String(input?.titleSelector ?? '').trim(),
    linkSelector: String(input?.linkSelector ?? '').trim(),
    summarySelector: String(input?.summarySelector ?? '').trim(),
    dateSelector: String(input?.dateSelector ?? '').trim(),
  }
  const selectorError = validateSelectorFields({
    itemSelector: selectors.itemSelector,
    titleSelector: selectors.titleSelector,
    linkSelector: selectors.linkSelector,
    summarySelector: selectors.summarySelector,
    dateSelector: selectors.dateSelector,
  })
  if (selectorError) return { ok: false, error: selectorError }
  const category = ALLOWED_CATEGORIES.has(String(input?.category)) ? String(input?.category) : 'hot'
  const region = input?.region === 'global' ? 'global' : 'cn'
  const enabled = input?.enabled === false ? 0 : 1
  const id = `ww-${randomUUID()}`
  try {
    db.prepare(`
      INSERT INTO web_watch_sources (
        id, name, page_url, item_selector, title_selector, link_selector, summary_selector, date_selector,
        category, region, enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, name, pageUrl, selectors.itemSelector, selectors.titleSelector, selectors.linkSelector,
      selectors.summarySelector, selectors.dateSelector, category, region, enabled, nowIso, nowIso,
    )
  } catch (error) {
    const message = error instanceof Error && /UNIQUE/i.test(error.message) ? '该页面地址已存在监测源' : '创建监测源失败'
    return { ok: false, error: message }
  }
  const source = getWebWatchSource(db, id)
  return source ? { ok: true, source } : { ok: false, error: '创建监测源失败' }
}

export function updateWebWatchSource(
  db: DatabaseSync,
  id: string,
  patch: Partial<WebWatchSourceInput>,
  nowIso = new Date().toISOString(),
): { ok: true; source: WebWatchSource } | { ok: false; error: string } {
  const existing = getWebWatchSource(db, id)
  if (!existing) return { ok: false, error: '监测源不存在' }
  const name = patch.name !== undefined ? normalizeName(patch.name) : existing.name
  if (!name) return { ok: false, error: '请填写监测源名称' }
  let pageUrl = existing.pageUrl
  if (patch.pageUrl !== undefined) {
    try {
      pageUrl = assertSafeWatchUrl(String(patch.pageUrl)).toString()
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '页面地址无效' }
    }
  }
  const nextSelectors = {
    itemSelector: patch.itemSelector !== undefined ? String(patch.itemSelector).trim() : existing.itemSelector,
    titleSelector: patch.titleSelector !== undefined ? String(patch.titleSelector).trim() : existing.titleSelector,
    linkSelector: patch.linkSelector !== undefined ? String(patch.linkSelector).trim() : existing.linkSelector,
    summarySelector: patch.summarySelector !== undefined ? String(patch.summarySelector).trim() : existing.summarySelector,
    dateSelector: patch.dateSelector !== undefined ? String(patch.dateSelector).trim() : existing.dateSelector,
  }
  const selectorError = validateSelectorFields(nextSelectors)
  if (selectorError) return { ok: false, error: selectorError }
  const category = patch.category !== undefined && ALLOWED_CATEGORIES.has(String(patch.category))
    ? String(patch.category)
    : existing.category
  const region = patch.region !== undefined ? (patch.region === 'global' ? 'global' : 'cn') : existing.region
  const enabled = patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled ? 1 : 0
  try {
    db.prepare(`
      UPDATE web_watch_sources SET name = ?, page_url = ?, item_selector = ?, title_selector = ?, link_selector = ?,
        summary_selector = ?, date_selector = ?, category = ?, region = ?, enabled = ?, updated_at = ?
      WHERE id = ?
    `).run(
      name, pageUrl, nextSelectors.itemSelector, nextSelectors.titleSelector, nextSelectors.linkSelector,
      nextSelectors.summarySelector, nextSelectors.dateSelector, category, region, enabled, nowIso, id,
    )
  } catch (error) {
    const message = error instanceof Error && /UNIQUE/i.test(error.message) ? '该页面地址已存在监测源' : '更新监测源失败'
    return { ok: false, error: message }
  }
  const source = getWebWatchSource(db, id)
  return source ? { ok: true, source } : { ok: false, error: '更新监测源失败' }
}

export function deleteWebWatchSource(db: DatabaseSync, id: string): { ok: boolean } {
  try {
    const result = db.prepare('DELETE FROM web_watch_sources WHERE id = ?').run(id)
    return { ok: Number(result.changes ?? 0) > 0 }
  } catch {
    return { ok: false }
  }
}

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------

export interface WebWatchSyncOptions extends WebWatchFetchOptions {
  now?: Date
  shouldCancel?: () => boolean
  sensitivity?: number
  sourceRouting?: SourceRoutingConfig
  batch?: { current?: CandidateIndex }
  bypassCooldown?: boolean
}

function isInCooldown(cooldownUntil: string | undefined, nowMs: number): boolean {
  if (!cooldownUntil) return false
  const until = Date.parse(cooldownUntil)
  return Number.isFinite(until) && until > nowMs
}

function nextCooldown(nowMs: number, failures: number): string {
  const minutes = Math.min(60, Math.max(1, 2 ** Math.min(4, failures) * 2))
  return new Date(nowMs + minutes * 60_000).toISOString()
}

function updateWatchHealth(
  db: DatabaseSync,
  id: string,
  patch: {
    lastSyncedAt: string
    lastSuccessAt?: string | null
    lastError: string | null
    consecutiveFailures: number
    cooldownUntil: string | null
    itemCount?: number
  },
): void {
  try {
    db.prepare(`
      UPDATE web_watch_sources
      SET last_synced_at = ?, last_success_at = COALESCE(?, last_success_at), last_error = ?,
          consecutive_failures = ?, cooldown_until = ?, item_count = COALESCE(?, item_count), updated_at = ?
      WHERE id = ?
    `).run(
      patch.lastSyncedAt,
      patch.lastSuccessAt ?? null,
      patch.lastError,
      patch.consecutiveFailures,
      patch.cooldownUntil,
      patch.itemCount ?? null,
      patch.lastSyncedAt,
      id,
    )
  } catch {
    // ignore health write failure
  }
}

export async function syncWebWatchSource(
  db: DatabaseSync,
  id: string,
  options: WebWatchSyncOptions = {},
): Promise<WebWatchSyncResult> {
  const now = options.now ?? new Date()
  const nowIso = now.toISOString()
  const base = { feedId: id, provider: 'web-watch' as const, imported: 0, updated: 0 }
  const source = getWebWatchSource(db, id)
  if (!source) return { ...base, ok: false, error: '监测源不存在' }
  if (!source.enabled) return { ...base, ok: false, skippedReason: 'disabled', itemCount: 0 }
  if (!options.bypassCooldown && isInCooldown(source.cooldownUntil, now.getTime())) {
    return { ...base, ok: false, skippedReason: 'cooldown', itemCount: source.itemCount }
  }
  if (options.shouldCancel?.()) return { ...base, ok: false, error: '同步已取消' }

  const networkTier = source.region === 'global' ? 'global' : 'cn-direct'
  const routing = options.sourceRouting
  const tracker: RouteTracker = {}
  let fetchImpl = options.fetchImpl
  if (!fetchImpl && routing) {
    fetchImpl = createRouteAwareFetch(
      resolveSourceRoutePlan(
        {
          id: `webwatch:${id}`,
          url: source.pageUrl,
          networkTier,
          proxyMode: resolveProxyMode(routing.sourceProxyModes, [source.pageUrl, `webwatch:${id}`]),
        },
        isProxyConfigured(routing.customProxyUrl),
      ),
      { tracker, isAborted: () => Boolean(options.shouldCancel?.()) },
    )
  }

  try {
    const fetched = await fetchWatchText(source.pageUrl, {
      fetchImpl,
      timeoutMs: options.timeoutMs,
      maxBytes: options.maxBytes,
      headers: { accept: 'text/html, application/xhtml+xml, text/plain;q=0.8, */*;q=0.1' },
    })
    if (fetched.status < 200 || fetched.status >= 300) throw new Error(`页面返回状态 ${fetched.status}`)
    const { document } = sanitizeWatchHtml(fetched.text)
    const selectors = {
      itemSelector: source.itemSelector,
      titleSelector: source.titleSelector,
      linkSelector: source.linkSelector,
      summarySelector: source.summarySelector,
      dateSelector: source.dateSelector,
    }
    const selectorError = validateSelectorFields(selectors)
    if (selectorError) throw new Error(selectorError)
    const rawItems = extractItemsFromDocument(document, selectors, fetched.finalUrl)
    const items = rawItems
      .map((item) => {
        const url = safeResolveUrl(item.link, fetched.finalUrl)
        if (!url) return null
        const publishedAt = item.date ? parseSafePublishedDate(item.date, now.getTime()) : undefined
        return {
          id: url,
          title: item.title,
          url,
          excerpt: item.summary || item.title,
          ...(publishedAt ? { publishedAt } : {}),
        }
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
    if (items.length === 0) throw new Error('未提取到任何有效条目')

    const ingested = ingestWatchItems({
      boardKey: `webwatch:${id}`,
      sourceLabel: `网页监测 · ${source.name}`,
      region: source.region === 'global' ? 'en' : 'cn',
      networkTier,
      category: source.category as Exclude<import('../../src/contracts/glassnews').TopicCategory, 'all'>,
      items,
      sensitivity: options.sensitivity,
      batch: options.batch,
      now,
      dbInfo: db,
    })
    updateWatchHealth(db, id, {
      lastSyncedAt: nowIso,
      lastSuccessAt: nowIso,
      lastError: null,
      consecutiveFailures: 0,
      cooldownUntil: null,
      itemCount: ingested.itemCount,
    })
    return {
      ...base,
      ok: true,
      imported: ingested.imported,
      updated: ingested.updated,
      itemCount: ingested.itemCount,
    }
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 300)
    const failures = source.consecutiveFailures + 1
    updateWatchHealth(db, id, {
      lastSyncedAt: nowIso,
      lastError: message,
      consecutiveFailures: failures,
      cooldownUntil: nextCooldown(now.getTime(), failures),
    })
    return { ...base, ok: false, error: message, itemCount: source.itemCount }
  }
}

export function listEnabledWebWatchIds(db: DatabaseSync): string[] {
  try {
    const rows = db.prepare('SELECT id FROM web_watch_sources WHERE enabled = 1 ORDER BY updated_at DESC').all() as Row[]
    return rows.map((row) => String(row.id ?? '')).filter(Boolean)
  } catch {
    return []
  }
}
