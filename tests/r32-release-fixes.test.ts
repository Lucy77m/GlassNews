import { act, createElement as h, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { translate } from '@/i18n'
import { dispatch, installDom, required } from './r31/support/desktop-shell'

let host: HTMLElement
let root: Root | undefined

const render = async (node: ReactNode) => {
  root ??= (await import('react-dom/client')).createRoot(host)
  await act(async () => root!.render(node))
}

beforeEach(() => {
  host = installDom().host
})

afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  root = undefined
  vi.restoreAllMocks()
})

describe('R32 v0.1.2 pre-release fixes', () => {
  it('orders count before provider name in English model sync copy', () => {
    expect(translate('en-US', 'settings.modelsSyncedFrom', { name: 'Ollama', length: 3 })).toBe('3 models synced from Ollama')
  })

  it('opens BriefingExportMenu synchronously on click and closes only the menu on Escape', async () => {
    const { BriefingExportMenu } = await import('@/components/briefing/BriefingExportMenu')
    const { SettingsDialog } = await import('@/components/settings/SettingsDialog')
    const onCloseDialog = vi.fn()
    await render(
      h(SettingsDialog, {
        label: '早报',
        title: '早报',
        dirty: false,
        action: null,
        onClose: onCloseDialog,
        children: h(BriefingExportMenu, { children: h('button', { type: 'button' }, '导出 HTML') }),
      }),
    )
    const details = required<HTMLDetailsElement>('details')
    const summary = required<HTMLElement>('details > summary')
    expect(details.hasAttribute('open')).toBe(false)
    await act(async () => {
      summary.click()
    })
    expect(details.hasAttribute('open')).toBe(true)
    await act(async () => {
      dispatch('keydown', summary, { key: 'Escape' })
    })
    expect(details.hasAttribute('open')).toBe(false)
    expect(onCloseDialog).not.toHaveBeenCalled()
  })

  it('keeps MoreActions open when a child opts in with data-keep-menu-open', async () => {
    const { MoreActions } = await import('@/components/common/MoreActions')
    await render(
      h(MoreActions, {
        label: '更多操作',
        children: h(
          'div',
          { 'data-keep-menu-open': '' },
          h('button', { type: 'button', role: 'menuitem' }, '发现本站订阅'),
        ),
      }),
    )
    const trigger = required<HTMLButtonElement>('button[aria-label="更多操作"]')
    await act(async () => {
      trigger.click()
    })
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const item = required<HTMLButtonElement>('[role="menuitem"]')
    await act(async () => {
      item.click()
    })
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
  })
})
