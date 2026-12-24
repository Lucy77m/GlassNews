import { act, createElement as h, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buttonByText, dispatch, installDom, makeCluster, mountDesktop, required } from './support/desktop-shell'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

let host: HTMLElement
let root: Root | null = null
const render = async (node: ReactNode) => {
  if (!root) root = (await import('react-dom/client')).createRoot(host)
  await act(async () => root!.render(node))
}

beforeEach(() => {
  host = installDom().host
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => { run(); return 1 })
  Object.assign(window, { requestAnimationFrame: (run: () => void) => { run(); return 1 }, cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) })
  Object.assign(HTMLElement.prototype, { getClientRects: () => [{}] })
})
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  root = null
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('R31 W2 fields', () => {
  it('ties the label, hint and error to the input', async () => {
    const { TextField } = await import('@/components/common/Field')
    const changed = vi.fn()
    await render(h(TextField, { label: '地址', hint: '仅限本机', error: '地址无效', value: '', onChange: changed }))
    const input = required<HTMLInputElement>('input')
    expect(required('label').getAttribute('for')).toBe(input.id)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const described = input.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)?.textContent)
    expect(described).toEqual(['仅限本机', '地址无效'])
    expect(required('[role="alert"]').textContent).toBe('地址无效')

    await render(h(TextField, { label: '地址', value: '', onChange: changed }))
    expect(required('input').getAttribute('aria-invalid')).toBeNull()
    expect(required('input').getAttribute('aria-describedby')).toBeNull()
  })

  it('names a toolbar select on the control when the label is hidden', async () => {
    const { SelectField } = await import('@/components/common/Field')
    await render(h(SelectField, { label: '语言', labelHidden: true, value: 'a', onChange: () => {},
      options: [{ value: 'a', label: '甲' }, { value: 'b', label: '乙' }] }))
    expect(host.querySelector('label')).toBeNull()
    expect(required('select').getAttribute('aria-label')).toBe('语言')
    expect(host.querySelectorAll('option')).toHaveLength(2)
  })
})

describe('R31 W2 segmented control', () => {
  it('can show no selection and still be reached with Tab', async () => {
    const { SegmentedControl } = await import('@/components/settings/controls/SegmentedControl')
    const changed = vi.fn()
    const options = [{ value: 'a', label: '甲' }, { value: 'b', label: '乙' }]
    await render(h(SegmentedControl<string>, { ariaLabel: '排序', options, value: null, onChange: changed }))
    const radios = Array.from(host.querySelectorAll('[role="radio"]'))
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual(['false', 'false'])
    expect(radios.map((radio) => radio.getAttribute('tabindex'))).toEqual(['0', '-1'])
    expect(host.querySelector('[role="radiogroup"] > span')).toBeNull()

    await render(h(SegmentedControl<string>, { ariaLabel: '排序', options, value: 'b', onChange: changed }))
    expect(Array.from(host.querySelectorAll('[role="radio"]')).map((radio) => radio.getAttribute('tabindex'))).toEqual(['-1', '0'])
    expect(host.querySelector('[role="radiogroup"] > span')).not.toBeNull()
  })
})

describe('R31 W2 content states', () => {
  it('announces a failure at once and every other state politely', async () => {
    const { ContentState } = await import('@/components/common/ContentState')
    const roles: Record<string, string | null> = {}
    for (const kind of ['loading', 'empty', 'stale', 'offline', 'error'] as const) {
      await render(h(ContentState, { title: kind, kind, children: '原因', action: h('button', null, '重试') }))
      const section = required('.gn-content-state')
      expect(section.getAttribute('data-kind')).toBe(kind)
      expect(section.getAttribute('aria-busy')).toBe(kind === 'loading' ? 'true' : null)
      roles[kind] = section.getAttribute('role')
    }
    expect(roles).toEqual({ loading: 'status', empty: 'status', stale: 'status', offline: 'status', error: 'alert' })
  })
})

describe('R31 W2 confirmation', () => {
  it('focuses cancel, names the object and resolves once', async () => {
    const { ConfirmDialogHost } = await import('@/components/common/ConfirmDialogHost')
    const { requestConfirm } = await import('@/lib/confirm-store')
    await render(h(ConfirmDialogHost))
    expect(host.querySelector('[role="alertdialog"]')).toBeNull()

    let answer!: Promise<boolean>
    await act(async () => { answer = requestConfirm({ title: '删除甲？', body: '无法撤销', confirmLabel: '删除', danger: true }) })
    const dialog = required('[role="alertdialog"]')
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('删除甲？')
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent).toBe('无法撤销')
    expect(document.activeElement?.textContent).toBe('取消')
    await dispatch('click', buttonByText('删除', dialog))
    await expect(answer).resolves.toBe(true)
    expect(host.querySelector('[role="alertdialog"]')).toBeNull()
  })

  it('treats Escape and a newer request as cancel', async () => {
    const { ConfirmDialogHost } = await import('@/components/common/ConfirmDialogHost')
    const { requestConfirm } = await import('@/lib/confirm-store')
    await render(h(ConfirmDialogHost))
    let first!: Promise<boolean>
    let second!: Promise<boolean>
    await act(async () => { first = requestConfirm({ title: '一', body: '一', confirmLabel: '好' }) })
    await act(async () => { second = requestConfirm({ title: '二', body: '二', confirmLabel: '好' }) })
    await expect(first).resolves.toBe(false)
    expect(host.querySelectorAll('[role="alertdialog"]')).toHaveLength(1)
    await dispatch('keydown', window, { key: 'Escape' })
    await expect(second).resolves.toBe(false)
  })

  it('deletes a custom topic only after the reader confirms', async () => {
    const native = vi.fn(() => true)
    Object.assign(window, { confirm: native })
    const topic = { id: 'orbit', label: '轨道', keywords: ['轨道'], scope: 'all' }
    const shell = await mountDesktop(host, {
      clusters: () => [makeCluster('t1', '轨道资料更新', 90)],
      settings: (seed) => { Object.assign(seed.navigation, { customTopics: [topic] }) },
    })
    try {
      const topics = () => shell.store.getSettingsSnapshot().settings.navigation.customTopics.map(({ id }) => id)
      expect(topics()).toEqual(['orbit'])
      const remove = () => shell.run((workspace) => { workspace.getTopicActions('custom:orbit').at(-1)!.run() })
      await remove()
      const dialog = required('[role="alertdialog"]')
      expect(dialog.textContent).toContain('轨道')
      expect(shell.workspace().hasBlockingModal).toBe(true)
      expect(shell.workspace().webViewSuppressed).toBe(true)
      await dispatch('click', buttonByText('取消', dialog))
      expect(topics()).toEqual(['orbit'])
      await remove()
      await dispatch('click', buttonByText('删除专题', required('[role="alertdialog"]')))
      expect(topics()).toEqual([])
      expect(native).not.toHaveBeenCalled()
    } finally { await shell.unmount() }
  })
})
