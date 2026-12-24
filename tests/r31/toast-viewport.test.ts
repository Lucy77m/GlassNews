import { act, createElement as h } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dispatch, installDom, required } from './support/desktop-shell'

vi.mock('@/components/liquid-glass/controls/glass/useGlassCanvas', () => ({
  useGlassCanvas: () => ({ canvasRef: null, invalidate: () => {}, stats: () => ({}) }),
}))

type ToastStore = typeof import('@/lib/toast-store')
let host: HTMLElement
let root: Root
let store: ToastStore

const toasts = () => Array.from(host.querySelectorAll<HTMLElement>('[data-toast-tone]'))
const toastWith = (text: string) => toasts().find((node) => node.textContent?.includes(text))
const show = (...args: Parameters<ToastStore['showToast']>) => act(() => store.showToast(...args))
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(async () => {
  host = installDom().host
  vi.useFakeTimers()
  vi.resetModules()
  store = await import('@/lib/toast-store')
  const { ToastViewport } = await import('@/components/common/ToastViewport')
  const { createRoot } = await import('react-dom/client')
  root = createRoot(host)
  await act(async () => root.render(h(ToastViewport)))
})
afterEach(async () => {
  await act(() => root.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('R31 W1 notifications', () => {
  it('gives success and failure different icons, colors and announcements', async () => {
    await show('已保存', 'success')
    const success = toastWith('已保存')!
    expect(success.getAttribute('role')).toBe('status')
    const successIcon = required('[data-toast-icon]', success)
    await show('保存失败', 'error')
    const failure = toastWith('保存失败')!
    expect(failure.getAttribute('role')).toBe('alert')
    const failureIcon = required('[data-toast-icon]', failure)
    expect(failureIcon.innerHTML).not.toBe(successIcon.innerHTML)
    expect(failureIcon.className).not.toBe(successIcon.className)
  })

  it('does not show a success tick for an unclassified message', async () => {
    await show('正在同步')
    await show('已保存', 'success')
    // Same lane: the newer ordinary message replaces the older one, but the kinds stay distinct.
    expect(toasts()).toHaveLength(1)
    await show('正在同步')
    expect(toasts()[0]!.getAttribute('data-toast-tone')).toBe('info')
  })

  it('keeps an undo reachable when other notifications arrive', async () => {
    const undo = vi.fn()
    await show({ message: '已移出分类', actionLabel: '撤销', onAction: undo, durationMs: 5000 })
    await show('已保存', 'success')
    await show('同步失败', 'error')
    await show('已复制', 'success')
    expect(toasts()).toHaveLength(3)
    await dispatch('click', required('button', toastWith('已移出分类')!))
    expect(undo).toHaveBeenCalledTimes(1)
    expect(toastWith('已移出分类')).toBeUndefined()
    expect(toastWith('同步失败')).toBeDefined()
  })

  it('pauses the countdown while hovered or focused and then runs only the remainder', async () => {
    await show({ message: '已移出分类', actionLabel: '撤销', onAction: () => {}, durationMs: 5000 })
    await advance(3000)
    await dispatch('mouseover', toastWith('已移出分类')!)
    await advance(20_000)
    expect(toastWith('已移出分类')).toBeDefined()
    await dispatch('mouseout', toastWith('已移出分类')!, { relatedTarget: document.body })
    await advance(1999)
    expect(toastWith('已移出分类')).toBeDefined()
    await dispatch('focusin', required('button', toastWith('已移出分类')!))
    await advance(20_000)
    expect(toastWith('已移出分类')).toBeDefined()
    await dispatch('focusout', required('button', toastWith('已移出分类')!), { relatedTarget: document.body })
    await advance(1)
    expect(toastWith('已移出分类')).toBeUndefined()
  })

  it('uses one glass host at most and keeps failures longer than confirmations', async () => {
    await show('已保存', 'success')
    await show('同步失败', 'error')
    await show({ message: '已移出分类', actionLabel: '撤销', onAction: () => {} })
    expect(host.querySelectorAll('[data-glass-host]').length).toBeLessThanOrEqual(1)
    await advance(2600)
    expect(toastWith('已保存')).toBeUndefined()
    expect(toastWith('同步失败')).toBeDefined()
    await dispatch('click', required('button[aria-label]', toastWith('同步失败')!))
    expect(toastWith('同步失败')).toBeUndefined()
  })
})

describe('R31 W1 a held curation undo still works', () => {
  it('waits with the notification and then expires after the remaining time', async () => {
    const { applyEditorialCurationRule } = await import('@/lib/editorial-curation')
    const { cloneDefaultSettings } = await import('@/settings/constants')
    const { getSettingsSnapshot, updateSettings } = await import('@/settings/store')
    const muted = () => getSettingsSnapshot().settings.sources.mutedSources ?? []
    updateSettings(() => cloneDefaultSettings())
    await act(async () => { applyEditorialCurationRule({ kind: 'mute', sourceKey: 'adapter:hn' }) })
    await advance(4000)
    await dispatch('mouseover', toasts()[0]!)
    await advance(20_000)
    expect(muted()).toEqual(['adapter:hn'])
    await dispatch('click', required('button', toasts()[0]!))
    expect(muted()).toEqual([])

    await act(async () => { applyEditorialCurationRule({ kind: 'mute', sourceKey: 'adapter:hn' }) })
    const expired = store.getToast()?.onAction
    await advance(4000)
    await dispatch('mouseover', toasts()[0]!)
    await advance(20_000)
    await dispatch('mouseout', toasts()[0]!, { relatedTarget: document.body })
    await advance(1000)
    expect(toasts()).toHaveLength(0)
    await act(async () => { expired?.() })
    expect(muted()).toEqual(['adapter:hn'])
  })
})
