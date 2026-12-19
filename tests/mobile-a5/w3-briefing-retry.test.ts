import { parseHTML } from 'linkedom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { getMobileReadingStats } from '@/mobile/engine'
import { MobileBriefingView } from '@/mobile/views/MobileBriefingView'
import { InMemoryMobileRepository } from '@/mobile/storage'

vi.mock('@/mobile/engine', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/mobile/engine')>()
  return { ...mod, getMobileReadingStats: vi.fn(mod.getMobileReadingStats) }
})

afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals() })

it('keeps the user in the same stats section, shows a readable error, and recovers on their retry', async () => {
  const { window, document } = parseHTML('<html><body><div id="app"></div></body></html>')
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.getElementById('app')!
  const root = createRoot(container)
  const repo = new InMemoryMobileRepository(); await repo.init()
  const noop = () => {}
  const t = (key: string) => key
  const click = async (name: string) => {
    const button = [...container.querySelectorAll('button')].find(el => el.textContent === name)
    expect(button, name).toBeDefined()
    await act(async () => { button!.click() })
  }
  try {
    await act(async () => root.render(createElement(MobileBriefingView, { repo, t, onOpenTopic: noop, onShowToast: noop })))
    // Rendered daily briefing first: this is navigation within the actual app view, not the service API.
    expect(container.textContent).not.toContain('common.loading')
    vi.mocked(getMobileReadingStats).mockRejectedValueOnce(new Error('synthetic rejection'))
    await click('mobile.a3.briefing.stats')
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('common.loadingFailedTryAgain')
    expect(container.querySelector('[role="status"]')).toBeNull()
    await click('common.retry')
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.textContent).toContain('mobile.a3.briefing.readToday')
    expect(vi.mocked(getMobileReadingStats).mock.calls.map(([, days]) => days)).toEqual([7, 7])
    vi.mocked(getMobileReadingStats).mockRejectedValueOnce(new Error('another synthetic rejection'))
    await click('mobile.a3.briefing.window30')
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('common.loadingFailedTryAgain')
    expect(container.textContent).not.toContain('mobile.a3.briefing.readToday')
    await click('common.retry')
    expect(container.textContent).toContain('mobile.a3.briefing.readToday')
    expect(vi.mocked(getMobileReadingStats).mock.calls.map(([, days]) => days)).toEqual([7, 7, 30, 30])
  } finally { await act(async () => root.unmount()) }
})
