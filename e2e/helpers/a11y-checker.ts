// 自研轻量无障碍检查器（R24 · W5）
// 零新增依赖，**不引入 axe-core（MPL-2.0）**，严守 MIT 防火墙。
//
// 设计要点：
//  - collectAuditNodes() 为**自包含**函数，直接注入 page.evaluate / jsdom 运行，采集可序列化节点与上下文；
//  - runA11yRules(collected) 为**纯函数**，可在 Node/Vitest 中以合成节点做正例/反例自测；
//  - auditPage(page) 组合两者，供 E2E 直接调用。
//
// 严重度：critical / serious 门禁必须为 0；moderate / minor 仅记账不阻断；
// 半透明/玻璃/渐变背景无法确定对比度时标记 indeterminate 并统计，绝不静默放行。

export type A11ySeverity = 'critical' | 'serious' | 'moderate' | 'minor'

export interface A11yViolation {
  rule: string
  severity: A11ySeverity
  message: string
  path?: string
  tag?: string
}

export interface A11yContrastSample {
  path: string
  ratio: number | null
  isLargeText: boolean
  indeterminate: boolean
}

export interface A11yAuditNode {
  path: string
  tag: string
  role: string | null
  isInteractive: boolean
  isFocusable: boolean
  accessibleName: string
  hasAccessibleName: boolean
  tabIndex: number | null
  /** null 表示非 img；true 表示有 alt（含 alt=""）；false 表示缺失 alt */
  imgHasAlt: boolean | null
  ariaHidden: boolean
  containsFocusable: boolean
  ariaRefIds: string[]
  contrast: A11yContrastSample | null
  isDialog: boolean
  dialogHasName: boolean
  dialogAriaModal: boolean
}

export interface A11yAuditContext {
  lang: string | null
  hasMainLandmark: boolean
  hasNavLandmark: boolean
  hasFocusVisibleRule: boolean
  allIds: string[]
  hasDialog: boolean
}

export interface CollectedAudit {
  nodes: A11yAuditNode[]
  context: A11yAuditContext
}

export interface A11yRuleSummary {
  rule: string
  severity: A11ySeverity
  count: number
}

export interface A11yGate {
  passed: boolean
  critical: number
  serious: number
  moderate: number
  minor: number
}

export interface A11yResult {
  violations: A11yViolation[]
  indeterminateContrast: A11yContrastSample[]
  gate: A11yGate
  byRule: A11yRuleSummary[]
  nodeCount: number
}

/**
 * 浏览器内自包含采集器。**严禁引用模块作用域内的其它符号**（Playwright 只序列化本函数体）。
 */
export function collectAuditNodes(): CollectedAudit {
  const doc = document
  const INTERACTIVE_TAGS = new Set(['a', 'button', 'input', 'select', 'textarea', 'summary'])
  const INTERACTIVE_ROLES = new Set([
    'button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox',
    'menuitemradio', 'option', 'textbox', 'searchbox', 'combobox', 'slider', 'spinbutton',
  ])
  const FOCUSABLE_SELECTOR =
    'a[href],button,input,select,textarea,summary,[tabindex],[contenteditable="true"],audio[controls],video[controls]'

  function cssPath(el: Element): string {
    const parts: string[] = []
    let cur: Element | null = el
    let depth = 0
    while (cur && depth < 5) {
      let part = cur.tagName.toLowerCase()
      if (cur.id) {
        parts.unshift(`${part}#${cur.id}`)
        break
      }
      const parent = cur.parentElement
      if (parent) {
        const sameTag = Array.from(parent.children).filter((c) => c.tagName === cur!.tagName)
        if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(cur) + 1})`
      }
      parts.unshift(part)
      cur = cur.parentElement
      depth += 1
    }
    return parts.join(' > ')
  }

  function visibleText(el: Element, limit = 120): string {
    const raw = (el as HTMLElement).innerText ?? el.textContent ?? ''
    return raw.replace(/\s+/g, ' ').trim().slice(0, limit)
  }

  function computeAccessibleName(el: Element): string {
    const aria = el.getAttribute('aria-label')
    if (aria && aria.trim()) return aria.trim().slice(0, 160)
    const labelledby = el.getAttribute('aria-labelledby')
    if (labelledby) {
      const names = labelledby
        .split(/\s+/)
        .map((id) => (doc.getElementById(id)?.textContent ?? '').trim())
        .filter(Boolean)
      if (names.length) return names.join(' ').slice(0, 160)
    }
    const tag = el.tagName.toLowerCase()
    if (tag === 'img') return (el.getAttribute('alt') ?? el.getAttribute('title') ?? '').trim()
    if (tag === 'input') {
      const type = (el.getAttribute('type') || 'text').toLowerCase()
      if (type === 'submit' || type === 'button' || type === 'reset') {
        return (el.getAttribute('value') || '').trim()
      }
      const id = el.getAttribute('id')
      if (id) {
        const esc = (window as any).CSS && (window as any).CSS.escape ? (window as any).CSS.escape(id) : id
        const label = doc.querySelector(`label[for="${esc}"]`)
        if (label) return visibleText(label)
      }
      const wrap = el.closest('label')
      if (wrap) return visibleText(wrap)
      return (el.getAttribute('placeholder') || el.getAttribute('title') || '').trim()
    }
    const text = visibleText(el)
    if (text) return text
    return (el.getAttribute('title') || '').trim()
  }

  function isFocusable(el: Element): boolean {
    if (el.closest('[inert]')) return false
    const tag = el.tagName.toLowerCase()
    const ti = el.getAttribute('tabindex')
    if (ti !== null) {
      const n = Number(ti)
      // 显式 tabindex：>=0 可聚焦；<0（如 -1）不进入 Tab 序列，审计中视为不可达
      return Number.isFinite(n) && n >= 0
    }
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return false
    if (tag === 'a') return el.hasAttribute('href')
    if (tag === 'input' && (el.getAttribute('type') || '').toLowerCase() === 'hidden') return false
    if (['button', 'input', 'select', 'textarea', 'summary'].includes(tag)) return true
    if (el.getAttribute('contenteditable') === 'true') return true
    if (tag === 'audio' || tag === 'video') return el.hasAttribute('controls')
    return false
  }

  function parseColor(input: string): { r: number; g: number; b: number; a: number } | null {
    if (!input) return null
    const trimmed = input.trim().toLowerCase()
    if (trimmed === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
    const m = input.match(/rgba?\(([^)]+)\)/i)
    if (!m) return null
    const nums = m[1].split(/[,\s/]+/).map((s) => s.trim()).filter(Boolean)
    const r = Number(nums[0])
    const g = Number(nums[1])
    const b = Number(nums[2])
    const a = nums[3] !== undefined ? Number(nums[3]) : 1
    if (![r, g, b].every((n) => Number.isFinite(n))) return null
    return { r, g, b, a: Number.isFinite(a) ? a : 1 }
  }

  function relLum(c: { r: number; g: number; b: number }): number {
    const f = (v: number) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
  }

  function blend(
    fg: { r: number; g: number; b: number; a: number },
    bg: { r: number; g: number; b: number },
  ): { r: number; g: number; b: number } {
    return {
      r: fg.r * fg.a + bg.r * (1 - fg.a),
      g: fg.g * fg.a + bg.g * (1 - fg.a),
      b: fg.b * fg.a + bg.b * (1 - fg.a),
    }
  }

  function resolveBackground(el: Element | null): { rgb: { r: number; g: number; b: number } | null; indeterminate: boolean } {
    let cur: Element | null = el
    let guard = 0
    while (cur && guard < 60) {
      const cs = getComputedStyle(cur)
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return { rgb: null, indeterminate: true }
      const bg = parseColor(cs.backgroundColor)
      if (bg && bg.a > 0.001) {
        if (bg.a >= 0.999) return { rgb: { r: bg.r, g: bg.g, b: bg.b }, indeterminate: false }
        const deeper = resolveBackground(cur.parentElement)
        if (deeper.indeterminate) return { rgb: null, indeterminate: true }
        if (deeper.rgb) return { rgb: blend(bg, deeper.rgb), indeterminate: false }
        return { rgb: null, indeterminate: true }
      }
      cur = cur.parentElement
      guard += 1
    }
    return { rgb: null, indeterminate: true }
  }

  function isLargeText(cs: CSSStyleDeclaration): boolean {
    const px = parseFloat(cs.fontSize || '0')
    const weight = parseInt(cs.fontWeight || '400', 10) || 400
    return px >= 24 || (px >= 18.66 && weight >= 700)
  }

  function contrastFor(el: Element): A11yContrastSample | null {
    // 装饰性文本（aria-hidden）不计入对比度要求
    if (el.closest('[aria-hidden="true"]')) return null
    const text = visibleText(el, 40)
    if (!text) return null
    const childText = Array.from(el.children).some((c) => ((c as HTMLElement).innerText ?? '').trim().length > 0)
    if (childText) return null
    const cs = getComputedStyle(el)
    const fg = parseColor(cs.color)
    if (!fg) return null
    const bg = resolveBackground(el)
    if (bg.indeterminate || !bg.rgb) {
      return { path: cssPath(el), ratio: null, isLargeText: isLargeText(cs), indeterminate: true }
    }
    const composed = fg.a < 1 ? blend(fg, bg.rgb) : { r: fg.r, g: fg.g, b: fg.b }
    const l1 = relLum(composed)
    const l2 = relLum(bg.rgb)
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
    return { path: cssPath(el), ratio: Math.round(ratio * 100) / 100, isLargeText: isLargeText(cs), indeterminate: false }
  }

  function computedRole(el: Element): string | null {
    const explicit = el.getAttribute('role')
    if (explicit && explicit.trim()) return explicit.trim().split(/\s+/)[0]
    const tag = el.tagName.toLowerCase()
    const map: Record<string, string> = {
      a: el.hasAttribute('href') ? 'link' : '',
      button: 'button',
      nav: 'navigation',
      main: 'main',
      header: 'banner',
      footer: 'contentinfo',
      aside: 'complementary',
      form: 'form',
      h1: 'heading',
      h2: 'heading',
      h3: 'heading',
      h4: 'heading',
      h5: 'heading',
      h6: 'heading',
      img: 'img',
      ul: 'list',
      ol: 'list',
      li: 'listitem',
      table: 'table',
      dialog: 'dialog',
    }
    return map[tag] || null
  }

  function scanFocusVisibleRule(): boolean {
    let found = false
    const visit = (rules: CSSRuleList | undefined) => {
      if (!rules) return
      for (let i = 0; i < rules.length; i += 1) {
        const rule = rules[i] as CSSStyleRule
        const text = (rule as any).selectorText || ''
        const cssText = (rule as any).cssText || ''
        if (text.includes(':focus-visible') && /outline|box-shadow|ring/i.test(cssText)) {
          found = true
          return
        }
        const nested = (rule as any).cssRules as CSSRuleList | undefined
        if (nested) visit(nested)
        if (found) return
      }
    }
    try {
      for (let i = 0; i < doc.styleSheets.length; i += 1) {
        const sheet = doc.styleSheets[i]
        try {
          visit(sheet.cssRules)
        } catch {
          // 跨域样式表无法读取，跳过
        }
        if (found) break
      }
    } catch {
      // 忽略 stylesheet 访问异常
    }
    return found
  }

  const allElements = Array.from(doc.querySelectorAll('body *'))
  const nodes: A11yAuditNode[] = []
  for (const el of allElements) {
    const tag = el.tagName.toLowerCase()
    const role = computedRole(el)
    const focusable = isFocusable(el)
    const name = computeAccessibleName(el)
    const ariaHidden = el.getAttribute('aria-hidden') === 'true'
    const hiddenInTree = ariaHidden || el.closest('[aria-hidden="true"]') !== null
    const tiRaw = el.getAttribute('tabindex')
    const tabIndex = tiRaw !== null && Number.isFinite(Number(tiRaw)) ? Number(tiRaw) : null
    const ariaRefIds = ['aria-labelledby', 'aria-describedby', 'aria-controls']
      .map((attr) => el.getAttribute(attr) || '')
      .join(' ')
      .split(/\s+/)
      .filter(Boolean)
    const isInteractive =
      focusable && !hiddenInTree && (INTERACTIVE_TAGS.has(tag) || (role !== null && INTERACTIVE_ROLES.has(role)))
    const isDialog = role === 'dialog' || role === 'alertdialog' || tag === 'dialog'
    nodes.push({
      path: cssPath(el),
      tag,
      role,
      isInteractive,
      isFocusable: focusable,
      accessibleName: name,
      hasAccessibleName: name.trim().length > 0,
      tabIndex,
      imgHasAlt: tag === 'img' ? el.hasAttribute('alt') : null,
      ariaHidden,
      containsFocusable: ariaHidden
        ? Array.from(el.querySelectorAll(FOCUSABLE_SELECTOR)).some((f) => isFocusable(f))
        : false,
      ariaRefIds,
      contrast: contrastFor(el),
      isDialog,
      dialogHasName: isDialog ? name.trim().length > 0 : true,
      dialogAriaModal: isDialog ? el.getAttribute('aria-modal') === 'true' : true,
    })
  }

  const context: A11yAuditContext = {
    lang: doc.documentElement.getAttribute('lang'),
    hasMainLandmark: doc.querySelector('main, [role="main"]') !== null,
    hasNavLandmark: doc.querySelector('nav, [role="navigation"]') !== null,
    hasFocusVisibleRule: scanFocusVisibleRule(),
    allIds: Array.from(doc.querySelectorAll('[id]'))
      .map((e) => e.id)
      .filter(Boolean),
    hasDialog: nodes.some((n) => n.isDialog),
  }

  return { nodes, context }
}

/** 纯规则函数：可被 Node/Vitest 直接以合成节点调用。 */
export function runA11yRules(
  collected: CollectedAudit,
  options: { expectedLang?: string } = {},
): A11yResult {
  const { nodes, context } = collected
  const violations: A11yViolation[] = []
  const indeterminateContrast: A11yContrastSample[] = []
  const allIds = new Set(context.allIds)
  const push = (rule: string, severity: A11ySeverity, message: string, node?: A11yAuditNode) => {
    violations.push({ rule, severity, message, path: node?.path, tag: node?.tag })
  }

  for (const n of nodes) {
    if (n.isInteractive && !n.hasAccessibleName) {
      push('interactive-accessible-name', 'critical', `可交互元素 <${n.tag}> 缺少可访问名称`, n)
    }
    if (n.tag === 'img' && n.imgHasAlt === false) {
      push('img-alt', 'serious', '<img> 缺少 alt 属性（装饰性图片应显式 alt=""）', n)
    }
    if (n.tabIndex !== null && n.tabIndex > 0) {
      push('tabindex-positive', 'serious', `元素 tabindex=${n.tabIndex} 大于 0，破坏自然 Tab 顺序`, n)
    }
    if (n.ariaRefIds.some((id) => id && !allIds.has(id))) {
      push('aria-ref-missing', 'serious', 'aria 引用指向不存在的 id', n)
    }
    if (n.ariaHidden && n.containsFocusable) {
      push('aria-hidden-focusable', 'serious', 'aria-hidden 元素内部仍存在可聚焦元素', n)
    }
    if (n.isDialog && !n.dialogHasName) {
      push('dialog-accessible-name', 'serious', '对话框缺少可访问名称', n)
    }
    if (n.isDialog && !n.dialogAriaModal) {
      push('dialog-aria-modal', 'moderate', '对话框缺少 aria-modal="true"', n)
    }
    if (n.contrast && n.contrast.indeterminate) {
      indeterminateContrast.push(n.contrast)
    } else if (n.contrast && n.contrast.ratio !== null) {
      const threshold = n.contrast.isLargeText ? 3 : 4.5
      if (n.contrast.ratio < threshold) {
        push('color-contrast', 'serious', `对比度 ${n.contrast.ratio.toFixed(2)} 低于 ${threshold}:1`, n)
      }
    }
  }

  const expectedLang = options.expectedLang ?? context.lang ?? undefined
  if (!context.lang || !context.lang.trim()) {
    push('html-lang', 'serious', '<html> 缺少 lang 属性')
  } else if (options.expectedLang && context.lang !== options.expectedLang) {
    push('html-lang', 'serious', `<html lang="${context.lang}"> 与预期 ${options.expectedLang} 不一致`)
  }
  if (!context.hasMainLandmark) push('landmark-main', 'moderate', '页面缺少 <main> 地标')
  if (!context.hasNavLandmark) push('landmark-nav', 'moderate', '页面缺少 <nav> 地标')
  if (!context.hasFocusVisibleRule) {
    push('focus-visible-global', 'serious', '样式表中未找到 :focus-visible 焦点环规则')
  }

  const countBy = (severity: A11ySeverity) => violations.filter((v) => v.severity === severity).length
  const gate: A11yGate = {
    passed: countBy('critical') === 0 && countBy('serious') === 0,
    critical: countBy('critical'),
    serious: countBy('serious'),
    moderate: countBy('moderate'),
    minor: countBy('minor'),
  }
  const ruleMap = new Map<string, { severity: A11ySeverity; count: number }>()
  for (const v of violations) {
    const cur = ruleMap.get(v.rule)
    if (cur) cur.count += 1
    else ruleMap.set(v.rule, { severity: v.severity, count: 1 })
  }
  const byRule = [...ruleMap.entries()]
    .map(([rule, value]) => ({ rule, severity: value.severity, count: value.count }))
    .sort((a, b) => b.count - a.count)

  void expectedLang
  return { violations, indeterminateContrast, gate, byRule, nodeCount: nodes.length }
}

export interface EvaluatablePage {
  evaluate: <T>(fn: () => T) => Promise<T>
}

/** 组合采集与规则，供 E2E 直接调用。 */
export async function auditPage(
  page: EvaluatablePage,
  options: { expectedLang?: string } = {},
): Promise<A11yResult> {
  const collected = await page.evaluate(collectAuditNodes)
  return runA11yRules(collected, options)
}

/** 合并多次审计（例如矩阵多视图），用于汇总门禁。 */
export function mergeA11yResults(results: A11yResult[]): A11yResult {
  const violations = results.flatMap((r) => r.violations)
  const indeterminateContrast = results.flatMap((r) => r.indeterminateContrast)
  const countBy = (severity: A11ySeverity) => violations.filter((v) => v.severity === severity).length
  const gate: A11yGate = {
    passed: countBy('critical') === 0 && countBy('serious') === 0,
    critical: countBy('critical'),
    serious: countBy('serious'),
    moderate: countBy('moderate'),
    minor: countBy('minor'),
  }
  const ruleMap = new Map<string, { severity: A11ySeverity; count: number }>()
  for (const v of violations) {
    const cur = ruleMap.get(v.rule)
    if (cur) cur.count += 1
    else ruleMap.set(v.rule, { severity: v.severity, count: 1 })
  }
  const byRule = [...ruleMap.entries()]
    .map(([rule, value]) => ({ rule, severity: value.severity, count: value.count }))
    .sort((a, b) => b.count - a.count)
  return {
    violations,
    indeterminateContrast,
    gate,
    byRule,
    nodeCount: results.reduce((sum, r) => sum + r.nodeCount, 0),
  }
}

/** Native notifications have no DOM nodes. Check their accessible text separately. */
export function auditNativeNotice(title: string, body: string): A11yViolation[] {
  return (['title', 'body'] as const).flatMap((field) => {
    const text = (field === 'title' ? title : body).trim()
    if (text && !text.startsWith('notify.')) return []
    return [{
      rule: 'native-notice-text',
      severity: 'serious' as const,
      message: 'Missing localized notification ' + field,
      path: 'notification.' + field,
    }]
  })
}
