import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { classifyWindowDrop, hasDropCueType, MAX_DROPPED_DOCUMENT_BYTES, parseDroppedDocument } from '@/app/hooks/window-drop-input'
import { useWindowDropImport } from '@/app/hooks/useWindowDropImport'
import { DropImportOverlay } from '@/components/shell/DropImportOverlay'
import type { LocalImportedDoc, LocalImportedDocMeta } from '@/contracts/r23'
import { articleBlockIdentity, withContentKeys } from '@/lib/reader-content-keys'
import { peekCaptureIntent, setCaptureIntent } from '@/lib/capture-intent'
import { dismissToast, getToast } from '@/lib/toast-store'

vi.mock('@/i18n/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

function transfer(types: string[], files: File[] = [], values: Record<string, string> = {}) {
  return { types, files, dropEffect: 'none', getData: (format: string) => values[format] ?? '' }
}

const metadata: LocalImportedDocMeta = {
  id: 'r30-fixture', docUrl: 'local-doc://r30-fixture', title: 'Release notes',
  fileName: 'release-notes.md', format: 'md', byteSize: 25,
  createdAt: '2026-12-21T00:00:00Z', updatedAt: '2026-12-21T00:00:00Z',
}

const documentFixture: LocalImportedDoc = {
  ...metadata,
  blocks: [{ type: 'paragraph', text: 'A real local paper preview contains this text.' }],
  plainText: 'A real local paper preview contains this text.',
}

describe('R30 W1 · native window file and link drop rules', () => {
  it('keeps duplicate block and list identities distinct across unrelated insertion', () => {
    const blocks = [
      { type: 'paragraph', text: 'Repeated' },
      { type: 'list', ordered: false, items: ['a|b', 'c'] },
      { type: 'list', ordered: true, items: ['a', 'b|c'] },
      { type: 'paragraph', text: 'Repeated' },
    ] satisfies LocalImportedDoc['blocks']
    const before = withContentKeys(blocks, articleBlockIdentity)
    expect(new Set(before.map(({ key }) => key)).size).toBe(4)
    const next = withContentKeys([{ type: 'heading', level: 3, text: 'Unrelated' }, ...blocks], articleBlockIdentity)
    expect(next.slice(1)).toEqual(before)
    expect(withContentKeys(['one', 'two', 'one'], (item) => item).map(({ key }) => key))
      .toEqual(['1:one', '1:two', '2:one'])
  })

  it.each(['notes.md', 'notes.MARKDOWN', 'news.html', 'news.HTM', 'notes.txt'])('accepts one selected supported document: %s', (name) => {
    const file = new File(['A local document'], name)
    expect(classifyWindowDrop(transfer(['Files'], [file]))).toEqual({ kind: 'document', file })
  })

  it('honors the exact size boundary before reading or importing any bytes', async () => {
    const text = vi.fn(async () => 'A document')
    const importer = vi.fn()
    const atLimit = { name: 'notes.md', size: MAX_DROPPED_DOCUMENT_BYTES, text } as unknown as File
    const tooLarge = { name: 'notes.md', size: MAX_DROPPED_DOCUMENT_BYTES + 1, text } as unknown as File
    expect(classifyWindowDrop(transfer(['Files'], [atLimit]))).toEqual({ kind: 'document', file: atLimit })
    expect(classifyWindowDrop(transfer(['Files'], [tooLarge]))).toEqual({ kind: 'problem', issue: 'documentTooLarge' })
    await expect(parseDroppedDocument(tooLarge, { import: importer, get: vi.fn() })).resolves.toEqual({ ok: false, issue: 'documentTooLarge' })
    expect(text).not.toHaveBeenCalled()
    expect(importer).not.toHaveBeenCalled()
  })

  it('does not interpret unsupported files, OS folders or multiple files as links', () => {
    const unsupported = new File(['binary content'], 'letter.exe')
    const values = { 'text/plain': 'https://example.org/meeting' }
    expect(classifyWindowDrop(transfer(['Files', 'text/plain'], [unsupported], values))).toEqual({ kind: 'problem', issue: 'unsupportedDocument' })
    expect(classifyWindowDrop(transfer(['Files', 'text/plain'], [], values))).toEqual({ kind: 'problem', issue: 'unsupportedDocument' })
    expect(classifyWindowDrop(transfer(['Files'], [unsupported, new File(['notes'], 'notes.md')]))).toEqual({ kind: 'problem', issue: 'singleDocument' })
    expect(classifyWindowDrop(transfer(['Files'], [new File([], 'empty.txt')]))).toEqual({ kind: 'problem', issue: 'emptyDocument' })
  })

  it('passes only basename + selected content to the existing R23 importer, and fails honestly', async () => {
    const content = '# Release notes'
    const file = new File([content], 'release-notes.md')
    const importer = vi.fn(async () => ({ ok: true, doc: metadata }))
    const readDocument = vi.fn(async () => documentFixture)
    await expect(parseDroppedDocument(file, { import: importer, get: readDocument })).resolves.toEqual({ ok: true, document: documentFixture })
    expect(importer).toHaveBeenCalledExactlyOnceWith({ fileName: 'release-notes.md', content })
    expect(readDocument).toHaveBeenCalledExactlyOnceWith(metadata.id)
    expect(importer.mock.invocationCallOrder[0]).toBeLessThan(readDocument.mock.invocationCallOrder[0]!)
    await expect(parseDroppedDocument(file)).resolves.toEqual({ ok: false, issue: 'documentUnavailable' })
    const get = vi.fn(async () => null)
    await expect(parseDroppedDocument(file, { import: async () => ({ ok: false }), get })).resolves.toEqual({ ok: false, issue: 'documentFailed' })
    expect(get).not.toHaveBeenCalled()
    await expect(parseDroppedDocument(file, { import: importer, get })).resolves.toEqual({ ok: false, issue: 'documentOpenFailed' })
    expect(get).toHaveBeenCalledExactlyOnceWith(metadata.id)
  })

  it('takes a single public HTTP(S) URL from URI list or plain text, not HTML or arbitrary text', () => {
    expect(hasDropCueType(['text/plain'])).toBe(false)
    expect(hasDropCueType(['text/uri-list'])).toBe(true)
    expect(classifyWindowDrop(transfer(['text/uri-list', 'text/html'], [], {
      'text/uri-list': '# Browser link\r\nhttps://example.org/news\r\n',
    }))).toEqual({ kind: 'link', url: 'https://example.org/news' })
    expect(classifyWindowDrop(transfer(['text/plain'], [], {
      'text/plain': '  http://example.org/notes  ',
    }))).toEqual({ kind: 'link', url: 'http://example.org/notes' })
    expect(classifyWindowDrop(transfer(['text/html'], [], {
      'text/html': '<p>Text from another program</p>',
    }))).toEqual({ kind: 'ignored' })
    expect(classifyWindowDrop(transfer(['text/plain'], [], {
      'text/plain': 'A draft sentence, not a complete link.',
    }))).toEqual({ kind: 'problem', issue: 'invalidLink' })
    expect(classifyWindowDrop(transfer(['text/uri-list'], [], {
      'text/uri-list': 'https://example.org/news\nhttps://example.com/news',
    }))).toEqual({ kind: 'problem', issue: 'invalidLink' })
    expect(classifyWindowDrop(transfer(['text/plain'], [], {
      'text/plain': 'http://localhost/notes',
    }))).toEqual({ kind: 'problem', issue: 'invalidLink' })
  })
})

describe('R30 W1 · capture listeners and paper viewer in a local DOM fixture', () => {
  let root: Root | undefined
  const imports = vi.fn()
  const reads = vi.fn()
  const capture = vi.fn()
  const fetch = vi.fn()
  const showNativeModal = vi.fn()
  const closeNativeModal = vi.fn()
  let host: HTMLElement

  function Harness({ blocked = false, enabled = true }: { blocked?: boolean; enabled?: boolean }) {
    const drop = useWindowDropImport({ enabled, blocked, openCapture: capture })
    return createElement(DropImportOverlay, {
      dragging: drop.dragging, localDocument: drop.localDocument, onClose: drop.closeDocument,
    })
  }

  async function mount(blocked = false, enabled = true) {
    const fixture = parseHTML('<html><body><div id="root"></div></body></html>')
    vi.stubGlobal('document', fixture.document)
    vi.stubGlobal('window', fixture.window)
    vi.stubGlobal('HTMLElement', fixture.window.HTMLElement)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    vi.stubGlobal('fetch', fetch)
    Object.defineProperty(fixture.window, 'glassNewsDesktop', { configurable: true, value: { r23: { localDocs: { import: imports, get: reads } } } })
    // Linkedom lacks the browser's top-layer methods; the fixture records the exact calls.
    const makeElement = fixture.document.createElement.bind(fixture.document)
    vi.spyOn(fixture.document, 'createElement').mockImplementation((tag) => {
      const element = makeElement(tag)
      if (String(tag) === 'dialog') Object.defineProperties(element, {
        open: { get: () => element.hasAttribute('open') },
        showModal: { value: () => { showNativeModal(); element.setAttribute('open', '') } },
        close: { value: () => { closeNativeModal(); element.removeAttribute('open') } },
      })
      return element
    })
    host = fixture.document.getElementById('root')!
    const { createRoot } = await import('react-dom/client')
    root = createRoot(host)
    await act(() => root?.render(createElement(Harness, { blocked, enabled })))
  }

  async function dispatch(name: string, data?: ReturnType<typeof transfer>) {
    const event = new window.Event(name, { cancelable: true, bubbles: true })
    if (data) Object.defineProperty(event, 'dataTransfer', { value: data })
    await act(async () => { window.dispatchEvent(event) })
    return event.defaultPrevented
  }

  afterEach(async () => {
    await act(() => root?.unmount())
    root = undefined
    setCaptureIntent(null)
    dismissToast()
    imports.mockReset()
    reads.mockReset()
    capture.mockReset()
    fetch.mockReset()
    vi.restoreAllMocks()
    showNativeModal.mockReset()
    closeNativeModal.mockReset()
    vi.unstubAllGlobals()
  })

  it('prevents external navigation, shows the incoming cue, and only prefills a link', async () => {
    await mount()
    const link = transfer(['text/uri-list'], [], { 'text/uri-list': 'https://example.org/news' })
    expect(await dispatch('dragover', link)).toBe(true)
    expect(host.querySelector('[data-r30-drop-overlay]')).not.toBeNull()
    expect(await dispatch('drop', link)).toBe(true)
    expect(host.querySelector('[data-r30-drop-overlay]')).toBeNull()
    expect(capture).toHaveBeenCalledExactlyOnceWith(true)
    expect(peekCaptureIntent()).toEqual({ input: 'https://example.org/news' })
    expect(imports).not.toHaveBeenCalled()
    expect(reads).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not process an internal drag or overwrite an already active pane', async () => {
    await mount(true)
    const link = transfer(['text/uri-list'], [], { 'text/uri-list': 'https://example.org/news' })
    setCaptureIntent({ input: 'preserved draft' })
    await dispatch('dragstart', link)
    expect(await dispatch('dragover', link)).toBe(false)
    expect(await dispatch('drop', link)).toBe(false)
    expect(host.querySelector('[data-r30-drop-overlay]')).toBeNull()
    expect(capture).not.toHaveBeenCalled()
    expect(getToast()).toBeNull()
    expect(await dispatch('drop', link)).toBe(true)
    expect(getToast()?.message).toBe('r30.drop.closePanel')
    expect(peekCaptureIntent()).toEqual({ input: 'preserved draft' })
    expect(imports).not.toHaveBeenCalled()
    expect(reads).not.toHaveBeenCalled()
    expect(capture).not.toHaveBeenCalled()
  })

  it('only enables the host hook when configured for the Windows window', async () => {
    await mount(false, false)
    const link = transfer(['text/uri-list'], [], { 'text/uri-list': 'https://example.org/news' })
    expect(await dispatch('drop', link)).toBe(false)
    expect(capture).not.toHaveBeenCalled()
    expect(peekCaptureIntent()).toBeNull()
  })

  it('opens the parsed paper only after the existing importer succeeds; no network and no glass host', async () => {
    imports.mockResolvedValue({ ok: true, doc: metadata })
    reads.mockResolvedValue(documentFixture)
    await mount()
    const file = new File(['# Release notes'], 'release-notes.md')
    expect(await dispatch('drop', transfer(['Files'], [file]))).toBe(true)
    expect(imports).toHaveBeenCalledExactlyOnceWith({ fileName: 'release-notes.md', content: '# Release notes' })
    expect(reads).toHaveBeenCalledExactlyOnceWith(metadata.id)
    const dialog = host.querySelector('[data-r30-drop-document]')
    expect(dialog?.tagName).toBe('DIALOG')
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(dialog?.hasAttribute('open')).toBe(true)
    expect(showNativeModal).toHaveBeenCalledOnce()
    expect(dialog?.textContent).toContain(documentFixture.plainText)
    expect(dialog?.querySelector('[data-glass-host], img, iframe')).toBeNull()
    expect(capture).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    const close = dialog?.querySelector('button')
    expect(close).not.toBeNull()
    await act(() => { close?.dispatchEvent(new window.Event('click', { bubbles: true })) })
    expect(host.querySelector('[data-r30-drop-document]')).toBeNull()
    expect(closeNativeModal).toHaveBeenCalledOnce()
  })

  it('synchronizes native Escape cancellation and blocks a second drop while the modal is open', async () => {
    imports.mockResolvedValue({ ok: true, doc: metadata })
    reads.mockResolvedValue(documentFixture)
    await mount()
    const file = new File(['# Release notes'], 'release-notes.md')
    await dispatch('drop', transfer(['Files'], [file]))
    const dialog = host.querySelector('dialog')
    expect(dialog?.hasAttribute('open')).toBe(true)
    expect(await dispatch('drop', transfer(['Files'], [file]))).toBe(true)
    expect(imports).toHaveBeenCalledOnce()
    expect(getToast()?.message).toBe('r30.drop.closePanel')
    const cancel = new window.Event('cancel', { cancelable: true })
    await act(() => { dialog?.dispatchEvent(cancel) })
    expect(cancel.defaultPrevented).toBe(true)
    expect(host.querySelector('dialog')).toBeNull()
    expect(closeNativeModal).toHaveBeenCalledOnce()
  })
})
