import { act, createElement as h } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { useWorkspaceHandlers as UseWorkspaceHandlers } from '@/app/hooks/useWorkspaceHandlers'
import type { WorkspaceV1 } from '@/contracts/workspace'
import { buttonByText, dispatch, installDom, makeSource, required, typeInto } from '../r31/support/desktop-shell'

const NOTE_MAX = 2000
const NOTE = 'https://example.org/note'
const OTHER = 'https://example.org/other'

const onToast = vi.fn()
const cacheArticle = vi.fn()
const unpinArticle = vi.fn()
const writes = vi.fn<(value: WorkspaceV1) => Promise<void>>()
let host: HTMLElement
let root: Root
let store: typeof import('@/lib/workspace-store')
let handlers: ReturnType<typeof UseWorkspaceHandlers>
let render: (url: string) => Promise<void>
let load: () => Promise<WorkspaceV1>

const saved = (url = NOTE) => store.getWorkspaceSnapshot().savedArticles?.find((item) => item.url === url)
const written = (url = NOTE) => writes.mock.calls.at(-1)?.[0].savedArticles?.find((item) => item.url === url)
const box = () => required<HTMLTextAreaElement>('textarea', host)
const saveButton = () => buttonByText('保存备注', host)
const click = (button: HTMLButtonElement) => dispatch('click', button)
const toasts = (tone: string) => onToast.mock.calls.filter((call) => call[1] === tone).map((call) => String(call[0]))
const refresh = () => act(async () => { await vi.advanceTimersByTimeAsync(400) })

/** The real store, handler and editor, over a synthetic disk. State starts fresh for every test. */
async function open() {
  vi.resetModules()
  const { createBrowserPlatformAdapter, setPlatformAdapter } = await import('@/platform')
  const { cloneDefaultSettings } = await import('@/settings/constants')
  const { setRuntimeLocale } = await import('@/i18n/runtime')
  setRuntimeLocale('zh-CN')
  store = await import('@/lib/workspace-store')
  const { useWorkspaceHandlers } = await import('@/app/hooks/useWorkspaceHandlers')
  const { SavedArticleMetaBar } = await import('@/views/watchlist/SavedArticleMetaBar')
  const adapter = createBrowserPlatformAdapter()
  setPlatformAdapter({
    ...adapter,
    workspace: { ...adapter.workspace, load, save: writes },
    offlineMedia: { ...adapter.offlineMedia, cacheArticle, unpinArticle },
  })
  await store.hydrateWorkspaceStore()
  function Editor({ url }: { url: string }) {
    const { workspace } = store.useWorkspace()
    handlers = useWorkspaceHandlers({
      isCaptureWindow: true, settings: cloneDefaultSettings(), hydrated: true, workspace, workspaceHydrated: true,
      backendClusters: [], activeCluster: null, effectiveTrackings: {}, resolveEffectiveCluster: () => null,
    } as unknown as Parameters<typeof UseWorkspaceHandlers>[0])
    const item = workspace.savedArticles?.find((entry) => entry.url === url)
      ?? { ...makeSource('gone', '只读收藏'), url, savedAt: '2026-12-29T00:00:00Z' }
    return h(SavedArticleMetaBar, { item: item as never, onUpdateMeta: handlers.handleUpdateSavedArticleMeta, onToast })
  }
  render = (url) => act(async () => { root.render(h(Editor, { url })) })
  await render(NOTE)
}

beforeEach(async () => {
  vi.useFakeTimers()
  host = installDom().host
  for (const mock of [onToast, cacheArticle, unpinArticle]) mock.mockReset()
  unpinArticle.mockResolvedValue(true)
  writes.mockReset().mockResolvedValue()
  root = (await import('react-dom/client')).createRoot(host)
  const { createWorkspaceFromSeeds } = await import('@/lib/workspace-store')
  load = async () => ({
    ...createWorkspaceFromSeeds([], []),
    savedArticles: [NOTE, OTHER].map((url, index) => ({
      ...makeSource('saved-' + index, '收藏 ' + index), url, savedAt: '2026-12-29T00:00:00Z',
    })),
  }) as unknown as WorkspaceV1
})
afterEach(async () => {
  await act(() => root.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const openNote = () => click(buttonByText('备注', host))

describe('R43-13 saved article notes', () => {
  it('saves exactly the limit and reports it only once it is on disk', async () => {
    await open()
    await openNote()
    let finish = () => {}
    writes.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve }))
    await typeInto(box(), '字'.repeat(NOTE_MAX))
    await click(saveButton())
    expect(toasts('success')).toEqual([])
    expect(saveButton().disabled).toBe(true)
    await act(async () => { finish(); await vi.advanceTimersByTimeAsync(0) })
    expect(toasts('success')).toEqual(['已保存收藏备注'])
    expect(written()?.note).toHaveLength(NOTE_MAX)
    expect(host.textContent).not.toContain('未保存')
  })

  it('refuses one character too many and keeps every character typed', async () => {
    await open()
    await openNote()
    await typeInto(box(), '字'.repeat(NOTE_MAX + 1))
    expect(saveButton().disabled).toBe(true)
    expect(required('[role="status"]', host).textContent).toContain('超出 1 字')
    expect(box().value).toHaveLength(NOTE_MAX + 1)
    await typeInto(box(), '字'.repeat(NOTE_MAX))
    expect(saveButton().disabled).toBe(false)
  })

  it('does not call spaces a change', async () => {
    await open()
    await openNote()
    await typeInto(box(), '   ')
    expect(saveButton().disabled).toBe(true)
    expect(host.textContent).not.toContain('未保存')
    // React listens for focusout to report a blur.
    await dispatch('focusout', box())
    expect(box().value).toBe('')
  })

  it('keeps the text when the disk refuses it, and saves it on the next try', async () => {
    await open()
    await openNote()
    writes.mockRejectedValue(new Error('disk full'))
    await typeInto(box(), '重要备注')
    await click(saveButton())
    await refresh()
    expect(toasts('success')).toEqual([])
    expect(toasts('error')).toHaveLength(1)
    expect(box().value).toBe('重要备注')
    expect(host.textContent).toContain('未保存')
    writes.mockResolvedValue()
    expect(saveButton().disabled).toBe(false)
    await click(saveButton())
    await refresh()
    expect(written()?.note).toBe('重要备注')
    expect(toasts('success')).toEqual(['已保存收藏备注'])
  })

  it('keeps text typed while the save was running', async () => {
    await open()
    await openNote()
    let finish = () => {}
    writes.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve }))
    await typeInto(box(), '第一版')
    await click(saveButton())
    await typeInto(box(), '第一版，又补一句')
    await act(async () => { finish(); await vi.advanceTimersByTimeAsync(0) })
    expect(box().value).toBe('第一版，又补一句')
    expect(host.textContent).toContain('未保存')
    expect(saveButton().disabled).toBe(false)
  })

  it('keeps each article its own draft', async () => {
    await open()
    await openNote()
    await typeInto(box(), '甲的草稿')
    await render(OTHER)
    expect(host.textContent).not.toContain('甲的草稿')
    await render(NOTE)
    // linkedom drops the first value of a textarea, so the draft shows through its label and its save button.
    expect(host.textContent).toContain('未保存')
    await click(saveButton())
    expect(written()?.note).toBe('甲的草稿')
    expect(written(OTHER)?.note).toBeUndefined()
  })

  it('says so when the workspace is read-only, and changes nothing', async () => {
    load = async () => { throw new Error('unreadable') }
    await open()
    await openNote()
    await typeInto(box(), '只读时写的')
    await click(saveButton())
    await refresh()
    expect(toasts('success')).toEqual([])
    expect(toasts('error')[0]).toContain('只读')
    expect(box().value).toBe('只读时写的')
    await act(async () => handlers.handleToggleSaveArticle({ ...makeSource('x', '收藏'), url: NOTE }))
    expect(unpinArticle).not.toHaveBeenCalled()
    expect(writes).not.toHaveBeenCalled()
  })
})

describe('R43-13 saved article tags', () => {
  const type = async (text: string) => {
    await click(buttonByText('标签', host))
    await typeInto(required<HTMLInputElement>('.gn-saved-tag-input', host), text)
    await dispatch('submit', required('form', host))
  }

  it('takes a tag at the limit and keeps a longer one in the field', async () => {
    await open()
    await type('签'.repeat(24))
    await refresh()
    expect(written()?.tags).toEqual(['签'.repeat(24)])
    onToast.mockClear()
    await type('长'.repeat(25))
    await refresh()
    expect(onToast).not.toHaveBeenCalled()
    expect(required<HTMLInputElement>('.gn-saved-tag-input', host).value).toHaveLength(25)
    expect(host.textContent).toContain('超出 1 字')
    expect(saved()?.tags).toHaveLength(1)
  })

  it('offers no thirteenth tag', async () => {
    await open()
    await act(async () => { await handlers.handleUpdateSavedArticleMeta(NOTE, { tags: Array.from({ length: 12 }, (_, i) => 't' + i) }) })
    const add = Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.trim() === '标签')!
    expect(add.getAttribute('aria-disabled')).toBe('true')
    await click(add)
    expect(host.querySelector('.gn-saved-tag-input')).toBeNull()
  })

  it('cuts at one shared limit without leaving half an emoji', async () => {
    const { limitSavedNote, limitSavedTags } = await import('@/lib/saved-article-limits')
    expect(limitSavedNote('字'.repeat(NOTE_MAX - 1) + '😀')).toBe('字'.repeat(NOTE_MAX - 1))
    expect(limitSavedTags(['a'.repeat(23) + '😀', ' b ', 'b', ''])).toEqual(['a'.repeat(23), 'b'])
  })
})

describe('R43-30 offline copy of a saved article', () => {
  const source = { ...makeSource('fresh', '新收藏'), url: 'https://example.org/fresh' }
  const toggle = () => act(async () => handlers.handleToggleSaveArticle(source))
  const runs: Array<(result: { ok: boolean; savedAt?: string }) => void> = []
  const settleRun = (index: number, ok = true) => act(async () => { runs[index]({ ok, savedAt: '2026-12-30T00:00:00Z' }) })

  beforeEach(async () => {
    runs.length = 0
    cacheArticle.mockImplementation(() => new Promise((resolve) => { runs.push(resolve) }))
    await open()
  })

  it('reports a finished save', async () => {
    await toggle()
    expect(saved(source.url)?.offlineStatus).toBe('saving')
    await settleRun(0)
    expect(saved(source.url)?.offlineStatus).toBe('ready')
  })

  it('ignores the first save after the article is removed and saved again', async () => {
    await toggle()
    await toggle()
    expect(unpinArticle).toHaveBeenCalledWith(source.url)
    await settleRun(0)
    expect(saved(source.url)).toBeUndefined()
    await toggle()
    await toggle()
    await toggle()
    await settleRun(1, false)
    expect(saved(source.url)?.offlineStatus).toBe('saving')
    await settleRun(2)
    expect(saved(source.url)?.offlineStatus).toBe('ready')
  })
})
