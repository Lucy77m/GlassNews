import { parseHTML } from 'linkedom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { ShortcutRecorder } from '@/components/settings/controls/ShortcutRecorder'
import { DEFAULT_CAPTURE_SHORTCUT } from '@/settings/schema'

vi.mock('@/i18n/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
afterEach(() => { vi.unstubAllGlobals() })

it('D-04 unlocks recording and restore after rejected saves and accepts a retry', async () => {
  const { window, document } = parseHTML('<html><body><div id="app"></div></body></html>')
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.getElementById('app')!
  const root = createRoot(container)
  const onCommit = vi.fn().mockRejectedValueOnce(new Error('record'))
    .mockRejectedValueOnce(new Error('restore')).mockResolvedValueOnce({ ok: true })
  try {
    await act(async () => root.render(createElement(ShortcutRecorder, { accelerator: 'CommandOrControl+Shift+U', onCommit })))
    const [record, restore] = container.querySelectorAll('button')
    await act(async () => { record.click() })
    await act(async () => {
      window.dispatchEvent(Object.assign(new window.Event('keydown', { cancelable: true }), {
        key: 'j', ctrlKey: true, shiftKey: true,
      }))
    })
    expect(onCommit).toHaveBeenCalledWith('CommandOrControl+Shift+J')
    expect(container.textContent).toContain('settings.saveFailed')
    expect(record.disabled).toBe(false)
    await act(async () => { restore.click() })
    expect(onCommit).toHaveBeenCalledWith(DEFAULT_CAPTURE_SHORTCUT)
    expect(container.textContent).toContain('settings.saveFailed')
    expect(restore.disabled).toBe(false)
    await act(async () => { restore.click() })
    expect(onCommit).toHaveBeenCalledTimes(3)
    expect(container.textContent).not.toContain('settings.saveFailed')
  } finally { await act(async () => root.unmount()) }
})
