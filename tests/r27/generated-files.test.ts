import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveGeneratedFile } from '../../src/platform/save-generated-file'
import { savePngCardsToDirectoryWithDialog, saveTextFileWithDialog } from '../../electron/vault-export-service'

const picker = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ dialog: { showSaveDialog: picker } }))

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gn-save-generated-'))
  picker.mockReset()
  vi.stubGlobal('window', {
    glassNewsDesktop: {
      dossier: { saveTextFile: saveTextFileWithDialog, savePngCards: savePngCardsToDirectoryWithDialog },
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  rmSync(dir, { recursive: true, force: true })
})

describe('W2.2 · user generated files use a native picker without enabling downloads', () => {
  it.each(['txt', 'html', 'md', 'json', 'opml', 'gnxfer'])('writes exact UTF-8 to the chosen %s file only', async ext => {
    const filename = 'chosen.' + ext
    const filePath = join(dir, filename)
    picker.mockResolvedValue({ canceled: false, filePath })
    const content = 'GlassNews · 阅读\n第二行'
    expect(await saveGeneratedFile('suggestion.' + ext, content)).toBe('saved')
    expect(picker).toHaveBeenCalledWith(expect.objectContaining({
      defaultPath: 'suggestion.' + ext, filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    }))
    expect(readdirSync(dir)).toEqual([filename])
    expect(readFileSync(filePath, 'utf8')).toBe(content)
  })

  it('writes one PNG as bytes without creating a card directory', async () => {
    const filePath = join(dir, 'chosen.png')
    picker.mockResolvedValue({ canceled: false, filePath })
    expect(await saveGeneratedFile('poster.png', png)).toBe('saved')
    expect(readdirSync(dir)).toEqual(['chosen.png'])
    expect(readFileSync(filePath)).toEqual(Buffer.from(png.split(',')[1]!, 'base64'))
  })

  it.each([['report.html', 'abc'], ['card.png', png]])('never reports cancellation or write failure as success for %s', async (filename, content) => {
    picker.mockResolvedValueOnce({ canceled: true, filePath: join(dir, filename) })
    expect(await saveGeneratedFile(filename, content)).toBe('canceled')
    picker.mockResolvedValueOnce({ canceled: false, filePath: join(dir, 'missing', filename) })
    expect(await saveGeneratedFile(filename, content)).toBe('failed')
    expect(readdirSync(dir)).toEqual([])
  })

  it('rejects malformed PNG, unsupported formats and missing desktop bridge', async () => {
    expect(await saveGeneratedFile('card.png', 'data:image/png;base64,YWJj')).toBe('failed')
    expect(await saveGeneratedFile('test.bin', 'x')).toBe('failed')
    vi.stubGlobal('window', { glassNewsDesktop: {} })
    expect(await saveGeneratedFile('test.txt', 'x')).toBe('failed')
    expect(picker).not.toHaveBeenCalled()
  })

  it('retains the anchor fallback only in browsers', async () => {
    const link = { click: vi.fn(), remove: vi.fn(), href: '', download: '' }
    vi.stubGlobal('window', {})
    vi.stubGlobal('document', { createElement: () => link, body: { appendChild: vi.fn() } })
    expect(await saveGeneratedFile('card.png', png)).toBe('saved')
    expect(link.download).toBe('card.png')
    expect(link.click).toHaveBeenCalledOnce()
    expect(link.remove).toHaveBeenCalledOnce()
    expect(picker).not.toHaveBeenCalled()
  })
})
