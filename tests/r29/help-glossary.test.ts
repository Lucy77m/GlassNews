import { act, createElement, type ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HelpGlossaryModal } from '../../src/components/modals/HelpGlossaryModal'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

// Isolate rendering of the real help content, controls, and dialog from WebGL.
vi.mock('@/components/liquid-glass', () => ({
  GlassCard: ({ children }: { children: ReactNode }) => children,
}))

let root: Root
let host: HTMLElement
beforeEach(async () => {
  const { document, window } = parseHTML('<html><body><div id="root"></div></body></html>')
  Object.defineProperty(document, 'oninput', { value: null })
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  for (const key of ['HTMLElement', 'Element', 'Node', 'HTMLInputElement', 'HTMLButtonElement',
    'HTMLSelectElement', 'HTMLTextAreaElement', 'HTMLFormElement', 'MutationObserver']) {
    vi.stubGlobal(key, (window as unknown as Record<string, unknown>)[key])
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  host = document.getElementById('root')!
  const { createRoot } = await import('react-dom/client')
  root = createRoot(host)
})
afterEach(async () => {
  await act(() => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function mountHelp(language = 'en-US') {
  fixtureSystemUiLocale(language)
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32')
  const onClose = vi.fn()
  await act(() => root.render(createElement(HelpGlossaryModal, { captureShortcutLabel: 'Ctrl+Shift+Space', onClose })))
  const input = host.querySelector('input')!
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  async function fill(value: string) {
    await act(() => {
      setter.call(input, value)
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
  }
  return { input, onClose, fill }
}

describe('R29 help glossary search & directory', () => {
  it.each([
    ['zh-CN', '搜索帮助', '最早观测', '信息溯源与转载去噪'],
    ['en-US', 'Search help', 'EARLIEST OBSERVATION', 'Provenance and Reprint Folding'],
    ['ja-JP', 'ヘルプを検索', '最初の観測', '情報来歴と転載ノイズ除去'],
    ['ko-KR', '도움말 검색', '최초 관측', '정보 출처와 전재 중복 정리'],
  ])('filters translated definitions and only offers surviving anchors (%s)', async (locale, label, query, title) => {
    const { input, fill } = await mountHelp(locale)
    expect(input.getAttribute('aria-label')).toBe(label)
    expect(host.querySelectorAll('nav a')).toHaveLength(3)
    expect(host.querySelectorAll('kbd')).toHaveLength(19)
    await fill(query)
    expect(Array.from(host.querySelectorAll('dt'), x => x.textContent)).toEqual([title])
    expect(Array.from(host.querySelectorAll('nav a'), a => a.getAttribute('href'))).toEqual(['#help-reading'])
    expect(host.querySelector('#help-reading')?.tagName).toBe('H3')
  })

  it('matches full-width shortcut queries immediately, gives an honest empty state, and clears back to all contents', async () => {
    const { input, fill } = await mountHelp()
    await fill('ＣＴＲＬ ＋ Ｋ')
    expect(Array.from(host.querySelectorAll('kbd'), el => el.textContent)).toEqual(['Ctrl + K'])
    expect(host.textContent).toContain('Local full text search')
    expect(Array.from(host.querySelectorAll('nav a'), a => a.getAttribute('href'))).toEqual(['#help-shortcuts'])
    await fill('not-a-real-help-entry')
    expect(host.querySelector('[role="status"]')?.textContent).toMatch(/No matching terms or shortcuts/)
    expect(host.querySelector('nav')).toBeNull()
    const focus = vi.spyOn(input, 'focus')
    await act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Clear search"]')!.click())
    expect(input.value).toBe('')
    expect(focus).toHaveBeenCalledOnce()
    expect(host.querySelectorAll('nav a')).toHaveLength(3)
    expect(host.querySelectorAll('kbd')).toHaveLength(19)
  })

  it('keeps directory navigation inside the pane, moves focus to the real anchor, and preserves Escape to close', async () => {
    const { onClose } = await mountHelp()
    const actualLink = host.querySelector<HTMLAnchorElement>('nav a[href="#help-shortcuts"]')!
    const heading = host.querySelector<HTMLElement>('#help-shortcuts')!
    const pane = heading.closest<HTMLDivElement>('.overflow-y-auto')!
    Object.defineProperty(heading, 'getBoundingClientRect', { value: () => ({ top: 470 }) })
    Object.defineProperty(pane, 'getBoundingClientRect', { value: () => ({ top: 90 }) })
    const focus = vi.spyOn(heading, 'focus')
    pane.scrollTop = 20
    const click = new window.Event('click', { bubbles: true, cancelable: true })
    await act(() => { actualLink.dispatchEvent(click) })
    expect(click.defaultPrevented).toBe(true)
    expect(pane.scrollTop).toBe(388)
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(onClose).not.toHaveBeenCalled()
    const escape = new window.Event('keydown', { bubbles: true, cancelable: true })
    Object.assign(escape, { key: 'Escape', isComposing: false })
    await act(() => { window.dispatchEvent(escape) })
    expect(onClose).toHaveBeenCalledOnce()
  })
})
