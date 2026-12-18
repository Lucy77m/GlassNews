import { describe, expect, it } from 'vitest'
import {
  mergeA11yResults,
  runA11yRules,
  type A11yAuditContext,
  type A11yAuditNode,
  type CollectedAudit,
} from '../e2e/helpers/a11y-checker'

function node(overrides: Partial<A11yAuditNode> = {}): A11yAuditNode {
  return {
    path: 'div',
    tag: 'div',
    role: null,
    isInteractive: false,
    isFocusable: false,
    accessibleName: '',
    hasAccessibleName: true,
    tabIndex: null,
    imgHasAlt: null,
    ariaHidden: false,
    containsFocusable: false,
    ariaRefIds: [],
    contrast: null,
    isDialog: false,
    dialogHasName: true,
    dialogAriaModal: true,
    ...overrides,
  }
}

function context(overrides: Partial<A11yAuditContext> = {}): A11yAuditContext {
  return {
    lang: 'zh-CN',
    hasMainLandmark: true,
    hasNavLandmark: true,
    hasFocusVisibleRule: true,
    allIds: [],
    hasDialog: false,
    ...overrides,
  }
}

function collect(nodes: A11yAuditNode[], ctx = context()): CollectedAudit {
  return { nodes, context: ctx }
}

describe('runA11yRules · 正例（干净页面应通过门禁）', () => {
  it('全部合规时 critical/serious 为 0 且 gate 通过', () => {
    const result = runA11yRules(
      collect([
        node({ tag: 'button', role: 'button', isInteractive: true, isFocusable: true, hasAccessibleName: true, accessibleName: '确定' }),
        node({ tag: 'img', role: 'img', imgHasAlt: true }),
        node({ tag: 'p', contrast: { path: 'p', ratio: 12.5, isLargeText: false, indeterminate: false } }),
      ]),
    )
    expect(result.gate.passed).toBe(true)
    expect(result.gate.critical).toBe(0)
    expect(result.gate.serious).toBe(0)
    expect(result.violations).toHaveLength(0)
    expect(result.indeterminateContrast).toHaveLength(0)
  })

  it('alt="" 的装饰性图片与半透明背景对比度标记为 indeterminate 而非失败', () => {
    const result = runA11yRules(
      collect([
        node({ tag: 'img', role: 'img', imgHasAlt: true }),
        node({ tag: 'span', contrast: { path: 'span', ratio: null, isLargeText: false, indeterminate: true } }),
      ]),
    )
    expect(result.gate.passed).toBe(true)
    expect(result.indeterminateContrast).toHaveLength(1)
    expect(result.indeterminateContrast[0].path).toBe('span')
  })
})

describe('runA11yRules · 反例（应精确抓取故意违规）', () => {
  it('可交互元素缺少可访问名称 → critical', () => {
    const result = runA11yRules(
      collect([
        node({ tag: 'button', role: 'button', isInteractive: true, isFocusable: true, hasAccessibleName: false }),
      ]),
    )
    expect(result.gate.passed).toBe(false)
    expect(result.violations.some((v) => v.rule === 'interactive-accessible-name' && v.severity === 'critical')).toBe(true)
  })

  it('img 缺失 alt → serious', () => {
    const result = runA11yRules(collect([node({ tag: 'img', role: 'img', imgHasAlt: false })]))
    expect(result.violations.some((v) => v.rule === 'img-alt' && v.severity === 'serious')).toBe(true)
  })

  it('tabindex>0、悬空 aria 引用、aria-hidden 含可聚焦元素 → serious', () => {
    const result = runA11yRules(
      collect([
        node({ tabIndex: 3 }),
        node({ ariaRefIds: ['missing-id'] }),
        node({ ariaHidden: true, containsFocusable: true }),
      ]),
    )
    const rules = result.violations.map((v) => v.rule)
    expect(rules).toContain('tabindex-positive')
    expect(rules).toContain('aria-ref-missing')
    expect(rules).toContain('aria-hidden-focusable')
  })

  it('对比度不足（正文 <4.5，大字 <3）→ serious', () => {
    const body = runA11yRules(
      collect([node({ contrast: { path: 'p', ratio: 3.2, isLargeText: false, indeterminate: false } })]),
    )
    expect(body.violations.some((v) => v.rule === 'color-contrast')).toBe(true)
    const large = runA11yRules(
      collect([node({ contrast: { path: 'h1', ratio: 2.9, isLargeText: true, indeterminate: false } })]),
    )
    expect(large.violations.some((v) => v.rule === 'color-contrast')).toBe(true)
    const largeOk = runA11yRules(
      collect([node({ contrast: { path: 'h1', ratio: 3.4, isLargeText: true, indeterminate: false } })]),
    )
    expect(largeOk.violations.some((v) => v.rule === 'color-contrast')).toBe(false)
  })

  it('html lang 缺失 / 不匹配 → serious', () => {
    expect(
      runA11yRules(collect([], context({ lang: null }))).violations.some((v) => v.rule === 'html-lang'),
    ).toBe(true)
    expect(
      runA11yRules(collect([], context({ lang: 'en-US' })), { expectedLang: 'zh-CN' }).violations.some(
        (v) => v.rule === 'html-lang',
      ),
    ).toBe(true)
  })

  it('缺少 main/nav 地标 → moderate（不阻断门禁）', () => {
    const result = runA11yRules(collect([], context({ hasMainLandmark: false, hasNavLandmark: false })))
    expect(result.gate.passed).toBe(true)
    expect(result.gate.moderate).toBeGreaterThanOrEqual(2)
  })

  it('缺少 :focus-visible 焦点环规则 → serious', () => {
    const result = runA11yRules(collect([], context({ hasFocusVisibleRule: false })))
    expect(result.violations.some((v) => v.rule === 'focus-visible-global' && v.severity === 'serious')).toBe(true)
  })

  it('对话框缺名称 → serious；缺 aria-modal → moderate', () => {
    const noName = runA11yRules(
      collect([node({ isDialog: true, dialogHasName: false, dialogAriaModal: true })]),
    )
    expect(noName.violations.some((v) => v.rule === 'dialog-accessible-name')).toBe(true)
    const noModal = runA11yRules(
      collect([node({ isDialog: true, dialogHasName: true, dialogAriaModal: false })]),
    )
    const modalViolation = noModal.violations.find((v) => v.rule === 'dialog-aria-modal')
    expect(modalViolation?.severity).toBe('moderate')
  })
})

describe('mergeA11yResults 汇总', () => {
  it('合并多视图结果时重新计算门禁与按规则汇总', () => {
    const clean = runA11yRules(collect([node({ tag: 'button', role: 'button', isInteractive: true, hasAccessibleName: true })]))
    const dirty = runA11yRules(collect([node({ tag: 'img', role: 'img', imgHasAlt: false })]))
    const merged = mergeA11yResults([clean, dirty])
    expect(merged.gate.passed).toBe(false)
    expect(merged.gate.serious).toBe(1)
    expect(merged.byRule.some((r) => r.rule === 'img-alt' && r.count === 1)).toBe(true)
    expect(merged.nodeCount).toBe(2)
  })
})
