import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { createReaderWebController } from '../electron/reader-webview'
import type { ReaderWebState } from '../src/contracts/backend'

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

function fixture() {
  const addChildView = vi.fn()
  const send = vi.fn((_channel: string, _state: ReaderWebState) => {})
  const win = { isDestroyed: () => false, contentView: { addChildView }, webContents: { isDestroyed: () => false, send } }
  const reader = createReaderWebController(() => win as unknown as Electron.BrowserWindow)
  const view = () => addChildView.mock.calls[0][0] as Electron.WebContentsView
  const state = () => send.mock.calls.at(-1)![1]
  const expectVisible = (visible: boolean) => {
    expect(view().setVisible).toHaveBeenLastCalledWith(visible)
    expect(view().webContents.setAudioMuted).toHaveBeenLastCalledWith(!visible)
  }
  return { reader, view, state, expectVisible }
}

describe('Original article: native reader lifecycle', () => {
  it('restores the native page after an overlay or tray roundtrip without reloading it', async () => {
    const { reader, view, expectVisible } = fixture()
    await reader.open(original, bounds)
    const wc = view().webContents
    wc.emit('did-navigate', {}, original)
    wc.emit('did-stop-loading')
    reader.setVisible(false)
    expectVisible(false)
    reader.setVisible(true)
    expectVisible(true)
    reader.suspendForHide()
    expectVisible(false)
    reader.resumeAfterShow()
    expectVisible(true)
    expect(wc.loadURL).toHaveBeenCalledOnce()
  })

  it('keeps a hidden reader muted through resize, overlays and background source changes', async () => {
    const { reader, expectVisible } = fixture()
    await reader.open(original, bounds)
    expectVisible(true)
    reader.suspendForHide()
    reader.setBounds({ ...bounds, width: 736 })
    expectVisible(false)
    reader.setVisible(true)
    expectVisible(false)
    await reader.open('https://example.org/second', bounds)
    expectVisible(false)
    reader.resumeAfterShow()
    expectVisible(true)
    reader.setVisible(false)
    reader.suspendForHide()
    reader.resumeAfterShow()
    expectVisible(false)
  })

  it('handles a hidden login before any page and zero-sized layouts without audio', async () => {
    const { reader, expectVisible } = fixture()
    reader.suspendForHide()
    await reader.open(original, bounds)
    expectVisible(false)
    reader.setBounds({ ...bounds, width: 0 })
    reader.resumeAfterShow()
    expectVisible(false)
    reader.setBounds(bounds)
    expectVisible(true)
    reader.setBounds({ ...bounds, height: 0 })
    expectVisible(false)
  })

  it('does not leave the previous page active behind a rejected address', async () => {
    const { reader, state, view, expectVisible } = fixture()
    await reader.open(original, bounds)
    const rejected = await reader.open('file:///invalid', bounds)
    expect(rejected.error).toBeTruthy()
    expect(rejected.url).toBe('')
    expect(view().webContents.loadURL).toHaveBeenLastCalledWith('about:blank')
    reader.setVisible(true)
    reader.setBounds(bounds)
    view().webContents.emit('did-stop-loading')
    expect(state().url).toBe('')
    expectVisible(false)
  })

  it('ignores subframe events and uncovers the retry UI on a real article failure', async () => {
    const { reader, state, view, expectVisible } = fixture()
    await reader.open(original, bounds)
    const wc = view().webContents
    wc.emit('did-navigate-in-page', {}, 'https://example.org/frame', false)
    wc.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://example.org/frame', false)
    expect(state().url).toBe(original)
    expect(state().error).toBeUndefined()
    expectVisible(true)
    wc.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', original, true)
    expect(state().error).toBe('ERR_NAME_NOT_RESOLVED')
    expectVisible(false)
    reader.setVisible(true)
    expectVisible(false)
    expect(reader.reload()).toBe(true)
    expectVisible(true)
  })

  it('ignores a superseded load rejecting after the next article has opened', async () => {
    const { reader, view, state, expectVisible } = fixture()
    await reader.open(original, bounds)
    let reject!: (error: Error) => void
    const pending = new Promise<void>((_resolve, fail) => { reject = fail })
    vi.mocked(view().webContents.loadURL).mockReturnValueOnce(pending)
    const old = reader.open('https://example.org/previous', bounds)
    await reader.open('https://example.org/current', bounds)
    reject(Error('ERR_TIMED_OUT'))
    await old
    expect(state().error).toBeUndefined()
    expect(state().url).toBe('https://example.org/current')
    expectVisible(true)
  })
})
