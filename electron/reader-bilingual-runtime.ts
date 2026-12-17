import type { TranslationTargetLang } from '../src/contracts/translation'

/** 隔离世界 ID：仅用于原貌网页双语对照脚本，与网页主世界、preload 完全隔离。 */
export const GLASSNEWS_BILINGUAL_WORLD_ID = 1003

export interface BilingualRuntimeRect {
  top: number
  bottom: number
}

export interface BilingualRuntimeOptions {
  targetLang?: TranslationTargetLang
  minChars?: number
  maxChars?: number
  getRect?: (element: Element) => BilingualRuntimeRect | null
}

export interface BilingualSlotInfo {
  slotId: string
  text: string
  hash: string
  tag: string
  inView: boolean
}

export interface BilingualRuntimeStats {
  total: number
  translated: number
  pending: number
}

export interface BilingualCollectResult {
  stats: BilingualRuntimeStats
  slots: BilingualSlotInfo[]
}

export interface BilingualApplyItem {
  slotId: string
  text: string
  hash?: string
}

export interface BilingualRuntimeHandle {
  version: 1
  collect(limit?: number): BilingualCollectResult
  apply(items: BilingualApplyItem[]): { applied: number; stats: BilingualRuntimeStats }
  restore(): { removed: number }
  destroy(): { removed: number }
  stats(): BilingualRuntimeStats
}

/**
 * 纯可测试的零特权 DOM 双语运行时（在隔离世界中运行）。
 * 安全约束：只读取可见文本，只用 createElement + textContent 写入纯文本译文，绝不解析 HTML。
 * 跳过 code/pre/nav/footer/表单控件、脚本样式、自身注入节点，以及过短/纯数字/已是目标语言的段落。
 * 注意：此函数会被 toString() 后注入隔离世界，函数体内不得引用任何外部变量。
 */
export function createBilingualDomRuntime(
  doc: Document,
  options: BilingualRuntimeOptions = {},
): BilingualRuntimeHandle {
  const docRef = doc
  const targetLang = typeof options.targetLang === 'string' ? options.targetLang : 'zh-CN'
  const minChars = typeof options.minChars === 'number' ? options.minChars : 4
  const maxChars = typeof options.maxChars === 'number' ? options.maxChars : 1200
  const getRect = typeof options.getRect === 'function'
    ? options.getRect
    : (el: Element): BilingualRuntimeRect | null => {
        const fn = (el as unknown as { getBoundingClientRect?: () => BilingualRuntimeRect }).getBoundingClientRect
        if (typeof fn !== 'function') return null
        try {
          const rect = fn.call(el)
          return rect && typeof rect.top === 'number' && typeof rect.bottom === 'number'
            ? { top: rect.top, bottom: rect.bottom }
            : null
        } catch {
          return null
        }
      }

  const selector = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,figcaption,dt,dd'
  const skipTags: Record<string, boolean> = {
    CODE: true, PRE: true, SCRIPT: true, STYLE: true, NOSCRIPT: true, SVG: true, NAV: true,
    FOOTER: true, INPUT: true, TEXTAREA: true, SELECT: true, BUTTON: true, OPTION: true, BR: true,
  }
  const inlineContainerTags: Record<string, boolean> = { LI: true, DD: true, DT: true }
  const slots: Array<{
    slotId: string
    el: Element
    text: string
    hash: string
    translated: boolean
    inserted: Element | null
  }> = []
  const byId: Record<string, (typeof slots)[number]> = {}
  let seq = 0
  let restored = false

  function normalize(text: string): string {
    return text.replace(/\s+/g, ' ').trim()
  }

  function hashText(text: string): string {
    let hash = 2166136261 >>> 0
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index)
      hash = Math.imul(hash, 16777619) >>> 0
    }
    return ('00000000' + hash.toString(16)).slice(-8)
  }

  function nodeTag(node: Element): string {
    return String(node.tagName || node.nodeName || '').toUpperCase()
  }

  function attrOf(node: Element, name: string): string | null {
    return typeof node.getAttribute === 'function' ? node.getAttribute(name) : null
  }

  function shouldSkip(el: Element): boolean {
    let node: Element | null = el
    let guard = 0
    while (node && guard < 64) {
      guard += 1
      const tag = nodeTag(node)
      if (skipTags[tag]) return true
      if (attrOf(node, 'data-gn-bilingual')) return true
      if (attrOf(node, 'contenteditable') === 'true') return true
      const role = attrOf(node, 'role')
      if (role === 'navigation' || role === 'contentinfo' || role === 'banner') return true
      node = node.parentElement
    }
    return false
  }

  function looksLikeTarget(text: string): boolean {
    const lang = targetLang.toLowerCase()
    const cjkCount = (text.match(/[\u3400-\u9fff]/g) || []).length
    const kanaCount = (text.match(/[\u3040-\u30ff]/g) || []).length
    const hangulCount = (text.match(/[\uac00-\ud7af]/g) || []).length
    const latinCount = (text.match(/[A-Za-z]/g) || []).length
    const digitCount = (text.match(/\d/g) || []).length
    const meaningful = cjkCount + kanaCount + hangulCount + latinCount + digitCount
    if (meaningful === 0) return true
    if (lang.indexOf('zh') === 0) {
      const chineseChars = cjkCount + kanaCount
      return chineseChars >= meaningful * 0.55 && kanaCount < chineseChars * 0.15
    }
    if (lang === 'ja') {
      return kanaCount >= meaningful * 0.12 || (cjkCount + kanaCount) >= meaningful * 0.55
    }
    if (lang === 'ko') {
      return hangulCount >= meaningful * 0.55
    }
    if (lang.indexOf('en') === 0) {
      return latinCount >= meaningful * 0.7 && cjkCount + kanaCount + hangulCount === 0
    }
    return false
  }

  function isCandidateText(text: string): boolean {
    if (text.length < minChars || text.length > maxChars) return false
    if (/^[\d\s\p{P}\p{S}]+$/u.test(text)) return false
    if (/^https?:\/\//i.test(text)) return false
    return !looksLikeTarget(text)
  }

  function keepTranslatedAttr(el: Element, slotId: string | null): void {
    if (slotId === null) {
      if (typeof el.removeAttribute === 'function') el.removeAttribute('data-gn-bilingual-source')
    } else if (typeof el.setAttribute === 'function') {
      el.setAttribute('data-gn-bilingual-source', slotId)
    }
  }

  function removeSlotTranslation(slot: (typeof slots)[number]): void {
    if (slot.inserted && slot.inserted.parentNode) {
      slot.inserted.parentNode.removeChild(slot.inserted)
    }
    slot.inserted = null
    slot.translated = false
    keepTranslatedAttr(slot.el, null)
  }

  function scanNewElements(): void {
    if (restored) return
    const nodes = docRef.querySelectorAll(selector)
    for (let index = 0; index < nodes.length; index += 1) {
      const el = nodes.item(index) as Element | null
      if (!el || shouldSkip(el)) continue
      const existingId = attrOf(el, 'data-gn-bilingual-source')
      if (existingId && byId[existingId]) continue
      const text = normalize(el.textContent || '')
      if (!isCandidateText(text)) continue
      // 同一元素已在 slots 中（例如翻译后被追加的 span 影响），用对象身份防止重复。
      let duplicate = false
      for (let i = 0; i < slots.length; i += 1) {
        if (slots[i].el === el) { duplicate = true; break }
      }
      if (duplicate) continue
      seq += 1
      const slotId = 'gnb-' + seq
      const slot = { slotId, el, text, hash: hashText(text), translated: false, inserted: null as Element | null }
      slots.push(slot)
      byId[slotId] = slot
    }
  }

  function viewportHeight(): number {
    const win = docRef.defaultView as unknown as { innerHeight?: unknown } | null
    return win && typeof win.innerHeight === 'number' && win.innerHeight > 0 ? win.innerHeight : 900
  }

  function computeStats(): BilingualRuntimeStats {
    let translated = 0
    for (let i = 0; i < slots.length; i += 1) {
      if (slots[i].translated) translated += 1
    }
    return { total: slots.length, translated, pending: slots.length - translated }
  }

  function collect(limit?: number): BilingualCollectResult {
    scanNewElements()
    const vh = viewportHeight()
    const pending: Array<{ slot: (typeof slots)[number]; inView: boolean; distance: number; order: number }> = []
    for (let index = 0; index < slots.length; index += 1) {
      const slot = slots[index]
      if (slot.translated) continue
      const rect = getRect(slot.el)
      const inView = rect ? rect.bottom >= 0 && rect.top <= vh : true
      let distance = index
      if (rect) {
        if (rect.top >= 0 && rect.top <= vh) distance = rect.top
        else if (rect.bottom >= 0 && rect.bottom <= vh) distance = rect.bottom
        else distance = Math.min(Math.abs(rect.top), Math.abs(rect.bottom - vh)) + vh
      }
      pending.push({ slot, inView, distance, order: index })
    }
    pending.sort((a, b) => {
      if (a.inView !== b.inView) return a.inView ? -1 : 1
      if (a.distance !== b.distance) return a.distance - b.distance
      return a.order - b.order
    })
    const max = typeof limit === 'number' && limit >= 0 ? limit : pending.length
    const picked = pending.slice(0, max).map((entry) => ({
      slotId: entry.slot.slotId,
      text: entry.slot.text,
      hash: entry.slot.hash,
      tag: nodeTag(entry.slot.el).toLowerCase(),
      inView: entry.inView,
    }))
    return { stats: computeStats(), slots: picked }
  }

  const translationStyle = [
    'display:block',
    'margin:0.28em 0 0.62em',
    'padding:0.05em 0 0.05em 0.72em',
    'border-left:2px solid rgba(126, 98, 60, 0.42)',
    'color:#5e584f',
    'font-family:inherit',
    'font-size:0.95em',
    'font-style:normal',
    'font-weight:400',
    'line-height:1.68',
    'letter-spacing:0.005em',
    'white-space:normal',
    'word-break:break-word',
  ].join(';')

  function apply(items: BilingualApplyItem[]): { applied: number; stats: BilingualRuntimeStats } {
    if (restored) return { applied: 0, stats: computeStats() }
    let applied = 0
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]
      if (!item || typeof item.slotId !== 'string' || typeof item.text !== 'string') continue
      const slot = byId[item.slotId]
      if (!slot) continue
      if (slot.inserted && slot.inserted.parentNode) {
        slot.inserted.parentNode.removeChild(slot.inserted)
      }
      const span = docRef.createElement('span')
      span.setAttribute('data-gn-bilingual', 'translation')
      span.setAttribute('data-gn-slot', slot.slotId)
      span.setAttribute('lang', targetLang)
      span.setAttribute('dir', 'auto')
      span.setAttribute('style', translationStyle)
      // 只用 textContent 写入纯文本，彻底避免 HTML 注入。
      span.textContent = String(item.text)
      const tag = nodeTag(slot.el)
      if (inlineContainerTags[tag]) {
        slot.el.appendChild(span)
      } else if (slot.el.parentNode) {
        slot.el.parentNode.insertBefore(span, slot.el.nextSibling)
      } else {
        continue
      }
      keepTranslatedAttr(slot.el, slot.slotId)
      slot.inserted = span
      slot.translated = true
      applied += 1
    }
    return { applied, stats: computeStats() }
  }

  function restore(): { removed: number } {
    let removed = 0
    const injected = docRef.querySelectorAll('[data-gn-bilingual]')
    for (let index = 0; index < injected.length; index += 1) {
      const node = injected.item(index)
      if (node && node.parentNode) {
        node.parentNode.removeChild(node)
        removed += 1
      }
    }
    const marked = docRef.querySelectorAll('[data-gn-bilingual-source]')
    for (let index = 0; index < marked.length; index += 1) {
      const node = marked.item(index)
      if (node && typeof node.removeAttribute === 'function') node.removeAttribute('data-gn-bilingual-source')
    }
    slots.length = 0
    const ids = Object.keys(byId)
    for (let i = 0; i < ids.length; i += 1) delete byId[ids[i]]
    seq = 0
    restored = true
    return { removed }
  }

  return {
    version: 1,
    collect,
    apply,
    restore,
    destroy(): { removed: number } {
      return restore()
    },
    stats(): BilingualRuntimeStats {
      return computeStats()
    },
  }
}

/** 生成注入隔离世界的源码：首次调用挂载运行时，并返回当前扫描统计。 */
export function buildBilingualRuntimeSource(targetLang: TranslationTargetLang = 'zh-CN'): string {
  return `(function () {
  try {
    var existing = globalThis.__GLASSNEWS_BILINGUAL__;
    if (!existing || existing.version !== 1) {
      var factory = ${createBilingualDomRuntime.toString()};
      existing = factory(document, { targetLang: ${JSON.stringify(targetLang)} });
      globalThis.__GLASSNEWS_BILINGUAL__ = existing;
    }
    return { ok: true, stats: existing.collect(0).stats };
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
})()`
}

export function buildBilingualCollectScript(limit = 24): string {
  return `(function () {
  try {
    var runtime = globalThis.__GLASSNEWS_BILINGUAL__;
    if (!runtime) return { ok: false, error: 'bilingual_runtime_missing' };
    return { ok: true, result: runtime.collect(${Math.max(0, Math.floor(limit))}) };
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
})()`
}

export function buildBilingualApplyScript(items: BilingualApplyItem[]): string {
  return `(function () {
  try {
    var runtime = globalThis.__GLASSNEWS_BILINGUAL__;
    if (!runtime) return { ok: false, error: 'bilingual_runtime_missing' };
    return { ok: true, result: runtime.apply(${JSON.stringify(items)}) };
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
})()`
}

/** 受控只读回顶脚本：仅在隔离世界调用 window.scrollTo，不触碰 DOM 内容或 IPC。 */
export function buildReaderWebScrollToTopScript(smooth = true): string {
  return `(function () {
  try {
    window.scrollTo({ top: 0, left: 0, behavior: ${JSON.stringify(smooth ? 'smooth' : 'auto')} });
    return true;
  } catch (error) {
    return false;
  }
})()`
}

export function buildBilingualRestoreScript(): string {
  return `(function () {
  try {
    var runtime = globalThis.__GLASSNEWS_BILINGUAL__;
    if (!runtime) return { ok: true, result: { removed: 0 } };
    var result = runtime.restore();
    delete globalThis.__GLASSNEWS_BILINGUAL__;
    return { ok: true, result: result };
  } catch (error) {
    return { ok: false, result: { removed: 0 }, error: String((error && error.message) || error) };
  }
})()`
}
