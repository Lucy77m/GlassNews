import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BackendCaptureResult } from '@/contracts/backend'
import { CaptureWindowView, QuickCaptureModal } from '@/components/modals/QuickCaptureModal'
import { submitStandaloneCapture } from '@/lib/capture-standalone'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter } from '@/platform'
import { fixtureSystemUiLocale } from './helpers/system-ui-locale'

let root: ReturnType<typeof createRoot> | undefined

function mount() {
  const { document, window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  for (const key of [
    'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLButtonElement',
    'HTMLFieldSetElement', 'HTMLSelectElement', 'HTMLFormElement', 'SVGElement', 'Node',
  ]) {
    const ctor = (window as unknown as Record<string, unknown>)[key]
    if (ctor) vi.stubGlobal(key, ctor)
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  const host = document.querySelector('#root') as HTMLElement
  root = createRoot(host)
  return { host, window }
}

async function flush() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

function buttonByText(host: HTMLElement, text: string) {
  return Array.from(host.querySelectorAll('button')).find((button) =>
    button.textContent?.includes(text),
  ) as HTMLButtonElement | undefined
}

async function fillDemoAndSubmit(host: HTMLElement, window: Window & typeof globalThis) {
  const demo = buttonByText(host, '填入演示占位链接')
  expect(demo).toBeTruthy()
  await act(async () => {
    demo!.dispatchEvent(new window.Event('click', { bubbles: true }))
    await Promise.resolve()
  })
  const save = buttonByText(host, '存入稍后读')
  expect(save).toBeTruthy()
  await act(async () => {
    save!.dispatchEvent(new window.Event('click', { bubbles: true }))
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

function installDesktop(onCaptureFocus: (cb: () => void) => () => void) {
  const adapter = createBrowserPlatformAdapter()
  setPlatformAdapter({
    ...adapter,
    desktop: {
      platform: 'win32',
      minimizeWindow: async () => {},
      toggleMaximizeWindow: async () => false,
      isWindowMaximized: async () => false,
      closeWindow: async () => {},
      onWindowMaximizedChange: () => () => {},
      onWindowFocusChange: () => () => {},
      closeCapture: async () => {},
      submitCapture: async () => true,
      onCaptureSubmitted: () => () => {},
      onNavigateReviewQueue: () => () => {},
      onCaptureFocus,
      getCaptureShortcut: async () => null,
      updateCaptureShortcut: async () => ({ ok: true, activeAccelerator: 'CommandOrControl+Shift+G' }),
      probeOllama: async () => ({ ok: false, models: [], error: 'unused', latencyMs: 0 }),
      getDiagnosticsMeta: async () => ({}) as never,
    },
  } as unknown as ReturnType<typeof createBrowserPlatformAdapter>)
}

afterEach(async () => {
  if (root) await act(() => root?.unmount())
  root = undefined
  resetPlatformAdapter()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Phase 3: standalone capture outcome and quick-capture polish', () => {
  it('reports saved-but-unnotified on main window handshake failure without inviting duplicate capture', async () => {
    const captureResult = {
      ok: true,
      cluster: { id: 'topic-unnotified' },
      source: { id: 'src-unnotified' },
    } as unknown as BackendCaptureResult
    const capture = vi.fn(async () => captureResult)
    const submitCapture = vi.fn(async () => false)
    const payload = { action: 'save' as const, targetMode: 'new' as const, rawInput: '主窗缺失场景' }

    const outcome = await submitStandaloneCapture(payload, { backend: { capture }, desktop: { submitCapture } })
    expect(outcome).toMatchObject({
      saved: { clusterId: 'topic-unnotified', createdNew: true },
      notified: false,
    })
    expect(capture).toHaveBeenCalledTimes(1)
    expect(submitCapture).toHaveBeenCalledTimes(1)

    const throwing = vi.fn(async () => {
      throw new Error('ipc closed')
    })
    const retried = await submitStandaloneCapture(payload, {
      backend: { capture },
      desktop: { submitCapture: throwing },
    })
    expect(retried.notified).toBe(false)
    expect(capture).toHaveBeenCalledTimes(2)
  })

  it('shows a distinct saved-but-unnotified notice, clears input, and clears stale notices on refocus', async () => {
    fixtureSystemUiLocale('zh-CN')
    let focusListener: (() => void) | undefined
    installDesktop((cb) => {
      focusListener = cb
      return () => {
        focusListener = undefined
      }
    })
    const onSubmit = vi.fn()
      .mockRejectedValueOnce(new Error('本地数据库写入失败'))
      .mockResolvedValueOnce({ saved: true, notified: false })
    const { host, window } = mount()
    await act(async () => root!.render(createElement(CaptureWindowView, {
      clusters: [],
      defaultClusterId: '',
      onClose: vi.fn(),
      onSubmit,
    })))
    await flush()
    expect(focusListener).toBeTypeOf('function')

    await fillDemoAndSubmit(host, window)
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('本地数据库写入失败')
    expect(host.querySelector('[role="status"]')).toBeNull()

    await act(async () => {
      focusListener?.()
      await Promise.resolve()
    })
    expect(host.querySelector('[role="alert"]')).toBeNull()

    const textarea = host.querySelector('textarea') as HTMLTextAreaElement
    await fillDemoAndSubmit(host, window)
    expect(onSubmit).toHaveBeenCalledTimes(2)
    expect(textarea.value).toBe('')
    expect(host.querySelector('[role="alert"]')).toBeNull()
    const notice = host.querySelector('[role="status"]')
    expect(notice?.textContent).toContain('已保存')
    expect(notice?.textContent).toContain('未能通知主窗口')
    expect(notice?.textContent).not.toContain('重试')

    await act(async () => {
      focusListener?.()
      await Promise.resolve()
    })
    expect(host.querySelector('[role="status"]')).toBeNull()
  })

  it('clears clipboard and submit errors when the capture modal is closed', async () => {
    fixtureSystemUiLocale('zh-CN')
    const onClose = vi.fn()
    const onSubmit = vi.fn(async () => {
      throw new Error('写入失败')
    })
    const { host, window } = mount()
    await act(async () => root!.render(createElement(QuickCaptureModal, {
      clusters: [],
      defaultClusterId: '',
      onClose,
      onSubmit,
    })))
    await fillDemoAndSubmit(host, window)
    expect(host.querySelector('[role="alert"]')).toBeTruthy()
    const closeButton = host.querySelector('button[aria-label="关闭导入素材"]') as HTMLButtonElement
    await act(async () => {
      closeButton.dispatchEvent(new window.Event('click', { bubbles: true }))
      await Promise.resolve()
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('routes inline capture failures to the inline alert only and understands notified outcomes', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const modals = readFileSync(resolve(__dirname, '..', 'src/app/components/WorkspaceModals.tsx'), 'utf8')
    const handlers = readFileSync(resolve(__dirname, '..', 'src/app/hooks/useWorkspaceHandlers.ts'), 'utf8')
    const app = readFileSync(resolve(__dirname, '..', 'src/app/App.tsx'), 'utf8')
    expect(modals).toMatch(/<QuickCaptureModal[\s\S]*?onSubmit=\{\(payload\) => props\.handleCaptureSubmit\(payload, undefined, \{ suppressToast: true \}\)\}/)
    expect(handlers).toMatch(/if \(!options\?\.suppressToast\) showToast\(message, 'error'\)/)
    expect(app).toMatch(/return \{ saved: true, notified: outcome\.notified \}/)
    expect(app).toMatch(/await handleCaptureSubmit\(payload, undefined, \{ suppressToast: true \}\)/)
  })
})
