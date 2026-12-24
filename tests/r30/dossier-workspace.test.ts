import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AddDossierItemInput, CreateDossierInput, DossierEvidencePacket, DossierItem,
  DossierListFilter, DossierSummary, DossierPacketSource, TopicDossier, UpdateDossierInput,
} from '@/contracts/dossier'
import { translate, type I18nKey, type UiLocale } from '@/i18n'
import * as cardsLibrary from '@/lib/export-xhs-cards'
import { createBrowserPlatformAdapter, resetPlatformAdapter, setPlatformAdapter } from '@/platform'
import { DossierWorkspace } from '@/views/watchlist/dossier/DossierWorkspace'
import { fixtureSystemUiLocale } from '../helpers/system-ui-locale'

const DATE = '2026-12-21T08:00:00.000Z'
const LOCAL_TITLE_A = '検証用の企画甲'
const LOCAL_TITLE_B = '検証用の企画乙'
const t = (key: I18nKey) => translate('ja-JP', key)

function packet(id: string, title: string, sourced = false): DossierEvidencePacket {
  const dossier: TopicDossier = { id, title, angleNote: '', targetPlatform: 'wechat', status: 'inbox', tags: [], draftMarkdown: '', createdAt: DATE, updatedAt: DATE }
  const item: DossierItem = {
    id: 'item-' + id, dossierId: id, entityId: 'evidence-' + id, itemKind: 'topic', title: 'Local fixture source',
    addedAt: DATE, sortOrder: 0, excerpt: 'Synthetic example for local tests', userNote: '',
  }
  const sources: DossierPacketSource[] = !sourced ? [] : [{
    refIndex: 1, sourceId: item.entityId, platform: 'rss', sourceLabel: 'Local fixture', region: 'global',
    title: item.title, url: 'https://example.invalid/source', excerpt: item.excerpt,
    observedAt: DATE, timeBasis: 'source-published', provenanceKind: 'earliest_observed', isReprint: false, rumorSignal: 'none',
  }]
  return {
    dossier, items: sourced ? [item] : [], sources, reprintCollapsedCount: 0,
    timeline: sources, verifiableDifferences: [], multiPerspectiveQuotes: [], highlights: [], notes: [], rumorAlerts: [],
    hasUnverifiedOrDebunked: false, drafts: [], generatedAt: DATE, disclaimer: '',
  }
}

function summary(value: DossierEvidencePacket): DossierSummary {
  return {
    ...value.dossier, itemCount: value.items.length, topicCount: value.sources.length,
    savedCount: 0, highlightCount: value.highlights.length, noteCount: value.notes.length, draftCount: value.drafts.length,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function makeFixture(initial: DossierEvidencePacket[] = [packet('a', LOCAL_TITLE_A), packet('b', LOCAL_TITLE_B)]) {
  const records = new Map(initial.map((value) => [value.dossier.id, value]))
  return {
    records,
    list: vi.fn(async (filter?: DossierListFilter) => [...records.values()].filter(({ dossier }) =>
      (!filter?.query || dossier.title.includes(filter.query)) &&
      (!filter?.status || filter.status === 'all' || filter.status === dossier.status),
    ).map(summary)),
    getPacket: vi.fn(async (id: string) => records.get(id) ?? null),
    create: vi.fn(async ({ title }: CreateDossierInput) => {
      const created = packet('new', title)
      records.set(created.dossier.id, created)
      return created.dossier
    }),
    update: vi.fn(async (id: string, patch: UpdateDossierInput) => {
      const old = records.get(id)
      if (!old) return null
      const dossier = { ...old.dossier, ...patch }
      records.set(id, { ...old, dossier })
      return dossier
    }),
    delete: vi.fn(async (id: string) => ({ ok: records.delete(id) })),
    addItem: vi.fn(async (id: string, input: AddDossierItemInput) => {
      const old = records.get(id)
      if (!old) return null
      const item: DossierItem = {
        ...input, id: 'added-' + old.items.length, dossierId: id, sortOrder: old.items.length, addedAt: DATE,
        excerpt: input.excerpt ?? '', userNote: input.userNote ?? '',
      }
      records.set(id, { ...old, items: [...old.items, item] })
      return item
    }),
    removeItem: vi.fn(async () => ({ ok: false })),
    reorderItems: vi.fn(async () => ({ ok: false })),
    writeRichClipboard: vi.fn(async (_input: { text: string; html: string }) => ({ ok: true })),
    saveTextFile: vi.fn(async (_input: unknown): Promise<{ ok: boolean; canceled?: boolean }> => ({ ok: true })),
    savePngCards: vi.fn(async (input: { cards: unknown[] }) => ({ ok: true, savedCount: input.cards.length })),
    runAiOutline: vi.fn().mockRejectedValue(new Error('synthetic model failure')),
    runAiFactCheck: vi.fn().mockRejectedValue(new Error('synthetic model failure')),
    abortAi: vi.fn(async () => ({ ok: true })),
  }
}

let root: Root
let host: HTMLElement
let focus: HTMLElement | null

beforeEach(async () => {
  const dom = parseHTML('<html><body><div id="root"></div></body></html>')
  Object.defineProperty(dom.document, 'oninput', { value: null })
  vi.stubGlobal('document', dom.document)
  vi.stubGlobal('window', dom.window)
  for (const name of ['Element', 'Node', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLSelectElement', 'HTMLTextAreaElement', 'MutationObserver']) {
    vi.stubGlobal(name, (dom.window as unknown as Record<string, unknown>)[name])
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Dossier fixture does not permit network')))
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  focus = null
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) { focus = this })
  fixtureSystemUiLocale('ja-JP')
  setPlatformAdapter(createBrowserPlatformAdapter())
  host = document.getElementById('root')!
  root = (await import('react-dom/client')).createRoot(host)
})

afterEach(async () => {
  await act(() => root.unmount())
  resetPlatformAdapter()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function element<T extends Element = HTMLElement>(selector: string, within: ParentNode = host): T {
  const node = within.querySelector<T>(selector)
  if (!node) throw new Error('Missing dossier test control: ' + selector)
  return node
}

function button(label: string, within: ParentNode = host): HTMLButtonElement {
  const control = Array.from(within.querySelectorAll<HTMLButtonElement>('button')).find((candidate) =>
    candidate.getAttribute('aria-label') === label || candidate.textContent?.trim() === label,
  )
  if (!control) throw new Error('Missing dossier action: ' + label)
  return control
}

async function click(label: string, within: ParentNode = host) {
  await act(() => button(label, within).click())
}
async function selectDossier(title: string) {
  await act(() => element<HTMLElement>('[title="' + title + '"]').closest('button')?.click())
}
async function openTab(name: string) {
  await act(() => element<HTMLButtonElement>('[data-testid="dossier-subtab-' + name + '"]').click())
}

async function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(() => {
    const ctor = input.localName === 'textarea' ? HTMLTextAreaElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(ctor.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
async function keydown(target: HTMLElement, key: string) {
  await act(() => {
    const event = new window.Event('keydown', { bubbles: true, cancelable: true })
    Object.assign(event, { key, code: key })
    target.dispatchEvent(event)
  })
}

async function render(bridge: ReturnType<typeof makeFixture>, collapsed = false) {
  vi.stubGlobal('glassNewsDesktop', { dossier: bridge })
  const onToast = vi.fn()
  await act(() => root.render(createElement(DossierWorkspace, { rightRailCollapsed: collapsed, onToast })))
  return { onToast }
}

describe('R30 W3 real Dossier renderer (isolated local bridge)', () => {
  it('distinguishes list loading, rejected list and missing details, each retried independently', async () => {
    const bridge = makeFixture()
    const first = deferred<DossierSummary[]>()
    bridge.list.mockReturnValueOnce(first.promise)
    bridge.getPacket.mockResolvedValueOnce(null)
    await render(bridge)
    expect(element('aside [role="status"]').textContent).toBe(t('common.loading'))
    expect(host.textContent).not.toContain(t('dossier.emptyList'))
    await act(() => first.reject(new Error('/private-machine-path/never-include')))
    expect(element('aside [role="alert"]').textContent).toContain(t('dossier.listFailed'))
    expect(host.textContent).not.toContain('/private-machine-path')
    await click(t('common.retry'), element('aside'))
    expect(element('[data-testid="dossier-workspace"] [role="alert"]').textContent).toContain(t('dossier.detailsFailed'))
    expect(host.querySelector('h2')).toBeNull()
    await click(t('common.retry'), element('[data-testid="dossier-workspace"]'))
    expect(element('h2').textContent).toBe(LOCAL_TITLE_A)
    expect(bridge.list).toHaveBeenCalledTimes(2)
    expect(bridge.getPacket).toHaveBeenCalledTimes(2)
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('ignores an older filtered list result and renders the newer query without stale selection', async () => {
    const bridge = makeFixture()
    await render(bridge)
    const old = deferred<DossierSummary[]>()
    bridge.list.mockReturnValueOnce(old.promise)
    const search = element<HTMLInputElement>('input[type="search"]')
    await type(search, '甲')
    expect(bridge.list.mock.lastCall?.[0]?.query).toBe('甲')
    await type(search, '乙')
    expect(bridge.list.mock.lastCall?.[0]?.query).toBe('乙')
    expect(element('h2').textContent).toBe(LOCAL_TITLE_B)
    await act(() => old.resolve([summary(bridge.records.get('a')!)]))
    expect(element('h2').textContent).toBe(LOCAL_TITLE_B)
    expect(element('aside').textContent).not.toContain(LOCAL_TITLE_A)
    await type(search, 'not-found-fixture')
    expect(element('aside').textContent).toContain(t('dossier.emptyFiltered'))
    expect(element('aside').textContent).not.toContain(t('dossier.emptyList'))
  })

  it('does not surface late packet errors or a late successful packet in another dossier', async () => {
    const bridge = makeFixture()
    const first = deferred<DossierEvidencePacket>()
    bridge.getPacket.mockReturnValueOnce(first.promise)
    await render(bridge)
    await selectDossier(LOCAL_TITLE_B)
    expect(element('h2').textContent).toBe(LOCAL_TITLE_B)
    await act(() => first.resolve(bridge.records.get('a')!))
    expect(element('h2').textContent).toBe(LOCAL_TITLE_B)

    const second = deferred<DossierEvidencePacket>()
    bridge.getPacket.mockReturnValueOnce(second.promise)
    await selectDossier(LOCAL_TITLE_A)
    expect(host.querySelector('h2')).toBeNull()
    await selectDossier(LOCAL_TITLE_B)
    await act(() => second.reject(new Error('old request failed')))
    expect(element('h2').textContent).toBe(LOCAL_TITLE_B)
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('renders a real guidance panel for each Japanese tab with named tabs, then supports roving focus', async () => {
    const bridge = makeFixture()
    await render(bridge)
    const tabs = ['materials', 'creator', 'cards', 'citations', 'check'] as const
    const names = ['materialsTab', 'creatorTab', 'cardsTab', 'citationsTab', 'checkTab'] as const
    expect(document.documentElement.lang).toBe('ja-JP')
    expect(host.querySelectorAll('[data-dossier-tab-label]')).toHaveLength(5)
    for (const [index, id] of tabs.entries()) {
      await openTab(id)
      const tab = element<HTMLButtonElement>('[data-testid="dossier-subtab-' + id + '"]')
      expect(tab.getAttribute('title')).toBe(t(('dossier.' + names[index]) as I18nKey))
      expect(tab.getAttribute('aria-selected')).toBe('true')
      expect(element('[role="tabpanel"]').getAttribute('aria-labelledby')).toBe(tab.id)
      expect(element('[data-testid="dossier-empty-' + id + '"]').textContent?.trim()).toBeTruthy()
    }
    expect(button(t('dossier.runSelfCheck')).disabled).toBe(true)
    expect(bridge.runAiOutline).not.toHaveBeenCalled()
    expect(bridge.runAiFactCheck).not.toHaveBeenCalled()
    await keydown(element('[data-testid="dossier-subtab-check"]'), 'Home')
    expect(focus?.getAttribute('data-testid')).toBe('dossier-subtab-materials')
    await keydown(element('[data-testid="dossier-subtab-materials"]'), 'ArrowRight')
    expect(focus?.getAttribute('data-testid')).toBe('dossier-subtab-creator')
    await click(t('dossier.materialsTab'), element('[role="tabpanel"]'))
    expect(focus?.getAttribute('data-testid')).toBe('dossier-subtab-materials')
    expect(bridge.list).toHaveBeenCalledTimes(1)
  })

  it('can cancel from a collapsed-rail create form, ignores duplicate submits, and retries a failed title in place', async () => {
    const bridge = makeFixture([])
    const first = deferred<TopicDossier>()
    bridge.create.mockReturnValueOnce(first.promise)
    await render(bridge, true)
    const home = element('[data-testid="dossier-workspace"]')
    const submit = (form: Element) => form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
    await click(t('dossier.newDossier'), home)
    const field = () => element<HTMLInputElement>('form input', home)
    expect(focus).toBe(field())
    await keydown(field(), 'Escape')
    expect(home.querySelector('form')).toBeNull()
    expect(focus).toBe(button(t('dossier.newDossier'), home))

    await click(t('dossier.newDossier'), home)
    await type(field(), LOCAL_TITLE_A)
    await act(() => { const form = element('form', home); submit(form); submit(form) })
    expect(bridge.create).toHaveBeenCalledTimes(1)
    expect(button(t('dossier.createConfirm'), home).disabled).toBe(true)
    await act(() => first.reject(new Error('write did not complete')))
    expect(field().value).toBe(LOCAL_TITLE_A)
    expect(element('[role="alert"]', home).textContent).toContain(t('dossier.createFailed'))
    await click(t('common.retry'), home)
    expect(bridge.create).toHaveBeenCalledTimes(2)
    expect(element('h2').textContent).toBe(LOCAL_TITLE_A)
    expect(focus).toBe(element('h2'))
  })

  it('keeps note identity on retry and does not repeat the successful write when the refresh fails', async () => {
    const bridge = makeFixture()
    await render(bridge)
    const editor = element<HTMLInputElement>('input[aria-label="' + t('dossier.addNotePlaceholder') + '"]')
    await type(editor, '独立検証のメモ')
    bridge.addItem.mockResolvedValueOnce(null)
    await click(t('dossier.addNote'))
    expect(element('[role="alert"]').textContent).toContain(t('dossier.changeFailed'))
    expect(editor.value).toBe('独立検証のメモ')
    const write = bridge.addItem.mock.calls[0][1]
    bridge.getPacket.mockRejectedValueOnce(new Error('read failed after verified write'))
    await click(t('common.retry'))
    expect(bridge.addItem.mock.calls[1][1].entityId).toBe(write.entityId)
    expect(editor.value).toBe('')
    expect(element('[role="alert"]').textContent).toContain(t('dossier.detailsFailed'))
    await click(t('common.retry'))
    expect(bridge.addItem).toHaveBeenCalledTimes(2)
    expect(element('[role="tabpanel"]').textContent).toContain('独立検証のメモ')
    expect(bridge.records.get('a')?.items).toHaveLength(1)
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('ignores a pending write completion after switching dossiers, preserving the newer editor', async () => {
    const bridge = makeFixture()
    await render(bridge)
    const first = deferred<DossierItem | null>()
    bridge.addItem.mockReturnValueOnce(first.promise)
    const note = () => element<HTMLInputElement>('input[aria-label="' + t('dossier.addNotePlaceholder') + '"]')
    await type(note(), '古い編集')
    await click(t('dossier.addNote'))
    await selectDossier(LOCAL_TITLE_B)
    await type(note(), '新しい編集')
    await act(() => first.reject(new Error('old request failed')))
    expect(element('h2').textContent).toBe(LOCAL_TITLE_B)
    expect(note().value).toBe('新しい編集')
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(button(t('dossier.addNote')).disabled).toBe(false)
  })

  it('restores delete focus on cancel and handles false before accepting the confirmed deletion', async () => {
    const bridge = makeFixture()
    bridge.delete.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: false })
    await render(bridge)
    await click(t('dossier.delete'))
    expect(focus).toBe(button(t('dossier.cancel')))
    await keydown(button(t('dossier.cancel')), 'Escape')
    expect(focus).toBe(button(t('dossier.delete')))
    expect(bridge.delete).not.toHaveBeenCalled()
    await click(t('dossier.delete'))
    await click(t('dossier.deleteConfirm'))
    expect(element('h2').textContent).toBe(LOCAL_TITLE_A)
    expect(element('[role="alert"]').textContent).toContain(t('dossier.changeFailed'))
    await click(t('dossier.cancel'))
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(bridge.delete).toHaveBeenCalledTimes(1)
    await click(t('dossier.delete'))
    await click(t('dossier.deleteConfirm'))
    await click(t('common.retry'))
    expect(element('h2').textContent).toBe(LOCAL_TITLE_B)
    expect(bridge.delete.mock.calls).toEqual([['a'], ['a'], ['a']])
    expect(focus?.getAttribute('aria-current')).toBe('true')
  })

  it('keeps angle autosave on blur and retries only the rejected edit while retaining the draft', async () => {
    const bridge = makeFixture()
    bridge.update.mockRejectedValueOnce(new Error('unavailable local store'))
    await render(bridge)
    const field = element<HTMLTextAreaElement>('textarea')
    await type(field, '別の調査の切り口')
    await act(() => { field.dispatchEvent(new window.Event('focusout', { bubbles: true })) })
    expect(element('[role="alert"]').textContent).toContain(t('dossier.changeFailed'))
    expect(field.value).toBe('別の調査の切り口')
    await click(t('common.retry'))
    expect(bridge.update.mock.calls).toEqual([['a', { angleNote: '別の調査の切り口' }], ['a', { angleNote: '別の調査の切り口' }]])
    expect(bridge.records.get('a')?.dossier.angleNote).toBe('別の調査の切り口')
    expect(button(t('dossier.saveAngle')).disabled).toBe(true)
  })

  it('does not report partial card generation or native saves as a completed export', async () => {
    const bridge = makeFixture([packet('a', LOCAL_TITLE_A, true)])
    const img = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nNEAAAAASUVORK5CYII='
    const cover: cardsLibrary.RenderedXhsCard = { index: 1, total: 2, kind: 'cover', title: 'Part one', filename: 'one.png', dataUrl: img }
    const build = vi.spyOn(cardsLibrary, 'renderAllXhsCards')
      .mockReturnValueOnce([cover])
      .mockReturnValue([cover, { ...cover, index: 2, title: 'Part two', filename: 'two.png' }])
    bridge.savePngCards.mockResolvedValueOnce({ ok: true, savedCount: 1 })
    const { onToast } = await render(bridge)
    await openTab('cards')
    expect(element('[role="alert"]').textContent).toContain(t('dossier.cardRenderFailed'))
    expect(onToast).not.toHaveBeenCalled()
    await click(t('common.retry'))
    expect(element('[role="tabpanel"]').querySelectorAll('img')).toHaveLength(2)
    await click(t('dossier.saveAllCards'))
    expect(element('[role="alert"]').textContent).toContain(t('dossier.exportFailed'))
    expect(onToast).not.toHaveBeenCalled()
    await click(t('common.retry'))
    expect(build).toHaveBeenCalledTimes(2)
    expect(bridge.savePngCards).toHaveBeenCalledTimes(2)
    expect(onToast).toHaveBeenCalledExactlyOnceWith(t('dossier.savedSuccess') + ' (2)', 'success')
  })

  it('shows a real clipboard error, retries the same content, and does not mislabel a canceled save', async () => {
    const bridge = makeFixture([packet('a', LOCAL_TITLE_A, true)])
    bridge.writeRichClipboard.mockResolvedValueOnce({ ok: false })
    bridge.saveTextFile.mockResolvedValueOnce({ ok: false, canceled: true })
    vi.spyOn(globalThis, 'navigator', 'get').mockReturnValue({
      language: 'ja-JP', clipboard: { writeText: vi.fn().mockRejectedValue(new Error('no browser clipboard')) },
    } as unknown as Navigator)
    const { onToast } = await render(bridge)
    await openTab('creator')
    await click(t('dossier.copyMarkdown'))
    expect(element('[role="alert"]').textContent).toContain(t('dossier.exportFailed'))
    expect(onToast).not.toHaveBeenCalled()
    await click(t('common.retry'))
    expect(bridge.writeRichClipboard.mock.calls[0][0].text).toBe(bridge.writeRichClipboard.mock.calls[1][0].text)
    expect(onToast).toHaveBeenCalledExactlyOnceWith(t('dossier.copiedSuccess'), 'success')
    await click(t('dossier.saveFile'))
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(onToast).toHaveBeenCalledTimes(1)
  })

  it('preserves a failed draft and makes optional AI errors explicit without automatically calling a model', async () => {
    const bridge = makeFixture([packet('a', LOCAL_TITLE_A, true)])
    bridge.update.mockResolvedValueOnce(null)
    const { onToast } = await render(bridge)
    await openTab('check')
    expect(bridge.runAiOutline).not.toHaveBeenCalled()
    expect(bridge.runAiFactCheck).not.toHaveBeenCalled()
    const draft = element<HTMLTextAreaElement>('textarea')
    await type(draft, '検証用の草稿 [1]')
    await click(t('dossier.saveDraft'))
    expect(element('[role="alert"]').textContent).toContain(t('dossier.draftFailed'))
    expect(draft.value).toBe('検証用の草稿 [1]')
    expect(onToast).not.toHaveBeenCalled()
    await click(t('common.retry'))
    expect(bridge.records.get('a')?.dossier.draftMarkdown).toBe('検証用の草稿 [1]')
    await click(t('dossier.runSelfCheck'))
    expect(element('[role="status"]').textContent).toContain(t('dossier.selfCheckPassed'))
    await click(t('dossier.runAiFactCheck'))
    expect(element('[role="alert"]').textContent).toContain(t('dossier.aiFailed'))
    expect(bridge.runAiFactCheck).toHaveBeenCalledExactlyOnceWith('a', '検証用の草稿 [1]')
  })

  it('refreshes a confirmed local draft after changing sub-tabs without showing stale completion UI', async () => {
    const textareaPrototype = HTMLTextAreaElement.prototype
    const originalDefault = Object.getOwnPropertyDescriptor(textareaPrototype, 'defaultValue')
    // Linkedom models value as textContent but lacks the native defaultValue reflection
    // that React uses to initialize a freshly mounted controlled textarea.
    if (!originalDefault) Object.defineProperty(textareaPrototype, 'defaultValue', {
      configurable: true,
      get(this: HTMLTextAreaElement) { return this.textContent ?? '' },
      set(this: HTMLTextAreaElement, value: string) { this.textContent = value },
    })
    try {
      const original = packet('a', LOCAL_TITLE_A, true)
      const bridge = makeFixture([original])
      const pending = deferred<TopicDossier>()
      bridge.update.mockReturnValueOnce(pending.promise)
      const { onToast } = await render(bridge)
      await openTab('check')
      await type(element<HTMLTextAreaElement>('textarea'), 'タブ切替後も保持する下書き')
      await click(t('dossier.saveDraft'))
      expect(bridge.update).toHaveBeenCalledExactlyOnceWith('a', { draftMarkdown: 'タブ切替後も保持する下書き' })
      await openTab('materials')
      const saved = { ...original.dossier, draftMarkdown: 'タブ切替後も保持する下書き' }
      bridge.records.set('a', { ...original, dossier: saved })
      await act(async () => {
        pending.resolve(saved)
        await new Promise<void>((done) => setImmediate(done))
      })
      expect(bridge.getPacket.mock.calls).toEqual([['a'], ['a']])
      expect(onToast).not.toHaveBeenCalled()
      await openTab('check')
      expect(element<HTMLTextAreaElement>('textarea').value).toBe(saved.draftMarkdown)
      expect(button(t('dossier.runSelfCheck')).disabled).toBe(false)
      expect(bridge.update).toHaveBeenCalledTimes(1)
    } finally {
      if (!originalDefault) Reflect.deleteProperty(textareaPrototype, 'defaultValue')
    }
  })

  it('keeps all new Dossier labels translated in every main locale', () => {
    const languages: UiLocale[] = ['en-US', 'ja-JP', 'ko-KR']
    const keys: I18nKey[] = ['dossier.emptyFiltered', 'dossier.editStatus', 'dossier.saveAngle', 'dossier.listFailed',
      'dossier.detailsFailed', 'dossier.createFailed', 'dossier.changeFailed', 'dossier.exportFailed', 'dossier.cardRenderFailed',
      'dossier.draftFailed', 'dossier.aiFailed', 'dossier.aiAbortFailed', 'dossier.emptyCreator', 'dossier.emptyCards',
      'dossier.emptyCitations', 'dossier.emptyCheck']
    for (const language of languages) for (const key of keys) {
      expect(translate(language, key), key).not.toBe(key)
      expect(translate(language, key), key).not.toBe(translate('zh-CN', key))
    }
  })
})
