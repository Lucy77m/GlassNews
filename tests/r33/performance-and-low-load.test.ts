import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { createReaderWebController } from '../../electron/reader-webview'
import type { ReaderWebState } from '../../src/contracts/backend'

vi.mock('electron', () => ({
  WebContentsView: class {
    setVisible = vi.fn()
    setBounds = vi.fn()
    webContents = Object.assign(new EventEmitter(), {
      isDestroyed: () => false,
      getURL: vi.fn(() => 'https://example.org/article'),
      getTitle: () => 'Article',
      setWindowOpenHandler: vi.fn(),
      setAudioMuted: vi.fn(),
      navigationHistory: { canGoBack: () => false, canGoForward: () => false },
      loadURL: vi.fn().mockResolvedValue(undefined),
      reload: vi.fn(),
      close: vi.fn(),
    })
  },
}))

const original = 'https://example.org/article'
const bounds = { x: 55, y: 56, width: 800, height: 600 }

function fixture(low = false) {
  const addChildView = vi.fn()
  const send = vi.fn((_channel: string, _state: ReaderWebState) => {})
  const win = { isDestroyed: () => false, contentView: { addChildView }, webContents: { isDestroyed: () => false, send } }
  const reader = createReaderWebController(() => win as unknown as Electron.BrowserWindow, () => low)
  const view = () => addChildView.mock.calls[0][0] as Electron.WebContentsView
  return { reader, view, addChildView }
}

it.each([[false,90000],[true,15000]] as const)('reclaims only idle views (low %s)', async (low,delay) => {
  vi.useFakeTimers()
  const {reader,view,addChildView} = fixture(low)
  try {
    await reader.open(original,bounds)
    reader.close()
    vi.advanceTimersByTime(delay - 1)
    expect(view().webContents.close).not.toHaveBeenCalled()
    await reader.open(original,bounds)
    vi.advanceTimersByTime(delay)
    expect(view().webContents.close).not.toHaveBeenCalled()
    reader.close()
    vi.advanceTimersByTime(delay)
    expect(view().webContents.close).toHaveBeenCalledOnce()
    await reader.open(original,bounds)
    expect(addChildView).toHaveBeenCalledTimes(2)
    reader.close()
    reader.destroy()
    expect(vi.getTimerCount()).toBe(0)
  } finally { reader.destroy(); vi.useRealTimers() }
})

it('overrides motion reversibly',async () => {
  const {sanitizeSettings} = await import('@/settings/sanitize-settings')
  const {resolveMotionAttr} = await import('@/settings/apply')
  const s = sanitizeSettings({desktop:{lowLoadMode:true},appearance:{motion:'full'}})
  expect(resolveMotionAttr(s)).toBe('off')
  s.desktop.lowLoadMode = false
  expect(resolveMotionAttr(s)).toBe('full')
})

it('limits workers and yields to the event loop', async () => {
  const {runWithConcurrency} = await import('../../electron/backend/source-utils')
  const {syncLimit} = await import('../../electron/backend/sync-limit')
  for (const low of [false,true]) {
    let count = 0, peak = 0, tick = false
    setImmediate(() => { tick = true })
    const results = await runWithConcurrency(Array.from({length:14},(_,i)=>i),syncLimit({desktop:{lowLoadMode:low}}),async i => {
      peak = Math.max(peak,++count)
      await Promise.resolve()
      count--
      return i
    })
    expect(peak).toBe(low ? 3 : 6)
    expect(tick).toBe(true)
    expect(results[13]).toBe(13)
  }
})
