import { EventEmitter } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), getVersion: () => '0.1.2' } }))

import { migrateDatabase } from '../../electron/backend/database'
import { getLocalDoc, importLocalDocAsync, listLocalDocs } from '../../electron/backend/local-doc-importer'
import { decodeLocalDocBytes, MAX_LOCAL_PDF_BYTES, parsePdfDocument, SCANNED_PDF_ERROR } from '../../electron/backend/local-doc-parsers'
import { pdfCMapOptions, resolvePdfCMapDir } from '../../electron/backend/pdf-cmaps'
import {
  parsePdfInProcess, PDF_CANCELLED_ERROR, PDF_CRASH_ERROR, PDF_TIMEOUT_ERROR, type PdfParseChild,
} from '../../electron/backend/pdf-process'
import { askLocalLibrary } from '../../electron/backend/library-qa'
import { buildCidPdf, ucs2Hex } from './support-pdf'

const SENTENCE = '固态电池行业白皮书：量产时间表与成本分析，供应链与安全标准对照'
// 「固态电池」的 GBK 编码
const GBK = 'B9CCCCACB5E7B3D8'

function memoryDb() {
  const db = new DatabaseSync(':memory:')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
  migrateDatabase(db)
  return db
}

class FakeChild extends EventEmitter implements PdfParseChild {
  posted: unknown[] = []
  kill = vi.fn(() => true)
  postMessage(message: unknown) { this.posted.push(message) }
}

afterEach(() => { vi.useRealTimers() })

describe('本地导入边界', () => {
  it('拒绝错误补位，并保留可省略补位和换行的合法输入', () => {
    for (const content of ['YQ=', 'YQ===', 'YWJj==', 'YWJjZ==']) {
      expect(decodeLocalDocBytes(content, 'base64')).toEqual({ ok: false, error: '文档 Base64 编码无效' })
    }
    for (const content of ['YQ', 'YQ==', 'Y\nQ==']) {
      expect(decodeLocalDocBytes(content, 'base64')).toEqual({ ok: true, buffer: Buffer.from('a') })
    }
  })

  it('超限 PDF 在启动解析进程前拒绝，边界大小仍可交给解析器', async () => {
    const db = memoryDb()
    const parsePdf = vi.fn(async () => ({ ok: false as const, error: '已进入解析器' }))
    try {
      const load = (bytes: number) => importLocalDocAsync({
        fileName: 'limit.pdf', encoding: 'base64', content: Buffer.alloc(bytes).toString('base64'),
      }, db, { parsePdf })
      expect((await load(MAX_LOCAL_PDF_BYTES + 1)).error).toContain('20 MB')
      expect(parsePdf).not.toHaveBeenCalled()
      expect((await load(MAX_LOCAL_PDF_BYTES)).error).toBe('已进入解析器')
      expect(parsePdf).toHaveBeenCalledOnce()
      expect(listLocalDocs(db)).toEqual([])
    } finally {
      db.close()
    }
  })

  it('解析进程发送失败时立即结束子进程并清除超时计时器', async () => {
    vi.useFakeTimers()
    const child = new FakeChild()
    child.postMessage = () => { throw new Error('closed') }
    await expect(parsePdfInProcess(Buffer.from('pdf'), { fork: () => child }))
      .resolves.toEqual({ ok: false, error: PDF_CRASH_ERROR })
    expect(child.kill).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('中文 PDF 预定义编码', () => {
  it.each([
    ['GBK-EUC-H', GBK.repeat(4), '固态电池固态电池'],
    ['UniGB-UCS2-H', ucs2Hex(SENTENCE), '固态电池行业白皮书'],
  ])('%s 可提取文字', async (encoding, hex, expected) => {
    const cMapDir = resolvePdfCMapDir()
    expect(cMapDir).toBeTruthy()
    const pdf = buildCidPdf([[hex, hex, hex]], encoding)
    const outcome = await parsePdfDocument(pdf, { cMapDir })
    expect(outcome.ok && JSON.stringify(outcome.parsed.blocks)).toContain(expected)
  })

  it('自带读取器，不依赖 pdf.js 对进程类型的判断；只读随附的 CMap', async () => {
    const options = pdfCMapOptions(resolvePdfCMapDir()!)
    expect(options.useWorkerFetch).toBe(false)
    const factory = new options.BinaryDataFactory()
    expect((await factory.fetch({ kind: 'cMapUrl', filename: 'GBK-EUC-H.bcmap' })).byteLength).toBeGreaterThan(1000)
    await expect(factory.fetch({ kind: 'cMapUrl', filename: '../LICENSE' })).rejects.toThrow()
    await expect(factory.fetch({ kind: 'wasmUrl', filename: 'x.wasm' })).rejects.toThrow()
  })

  it('没有文字层的文件仍如实报错', async () => {
    const outcome = await parsePdfDocument(buildCidPdf([[]], 'UniGB-UCS2-H'), { cMapDir: resolvePdfCMapDir() })
    expect(outcome).toEqual({ ok: false, error: SCANNED_PDF_ERROR })
  })
})

describe('PDF 元信息日期', () => {
  it('只作文件日期，不当发布时间', async () => {
    const db = memoryDb()
    const hex = ucs2Hex(SENTENCE)
    const pdf = buildCidPdf([[hex, hex]], 'UniGB-UCS2-H', '/CreationDate (D:20240102030405Z)')
    const res = await importLocalDocAsync({ fileName: 'a.pdf', content: pdf.toString('base64'), encoding: 'base64' }, db, {
      parsePdf: (buffer) => parsePdfDocument(buffer, { cMapDir: resolvePdfCMapDir() }),
    })
    expect(res.doc).toMatchObject({ sourceMeta: { fileDate: '2024-01-02T03:04:05.000Z' } })
    expect(res.doc?.publishedAt).toBeUndefined()

    // R34 已导入的旧行：日期在 published_at，读取与引用都不能当发布时间。
    db.prepare("UPDATE local_imported_docs SET published_at = '2024-01-02T03:04:05.000Z', source_meta_json = '{\"pages\":1}'").run()
    for (const doc of [listLocalDocs(db)[0]!, getLocalDoc(res.doc!.id, db)!]) {
      expect(doc.publishedAt).toBeUndefined()
      expect(doc.sourceMeta).toEqual({ pages: 1, fileDate: '2024-01-02T03:04:05.000Z' })
    }
    for (const scope of [{}, { scopeKind: 'library' as const }]) {
      const { citations } = askLocalLibrary(db, { query: '固态电池', ...scope })
      const cited = citations.find((item) => item.localDocId === res.doc!.id)
      expect(cited).toMatchObject({ kind: 'local_doc', timeBasis: 'unknown' })
      expect(cited?.publishedAt).toBeUndefined()
    }
  })
})

describe('独立进程解析', () => {
  const run = (child: FakeChild, options = {}) => parsePdfInProcess(Buffer.from('%PDF-'), { fork: () => child, ...options })

  it('回传结果后结束子进程', async () => {
    const child = new FakeChild()
    const pending = run(child, { cMapDir: 'x' })
    expect(child.posted).toEqual([{ bytes: new Uint8Array(Buffer.from('%PDF-')), cMapDir: 'x' }])
    child.emit('message', { ok: false, error: '自定义' })
    child.emit('exit', 0)
    await expect(pending).resolves.toEqual({ ok: false, error: '自定义' })
    expect(child.kill).toHaveBeenCalledTimes(1)
  })

  it('崩溃、超时与取消各有明确错误', async () => {
    const crashed = new FakeChild()
    const crash = run(crashed)
    crashed.emit('exit', 1)
    await expect(crash).resolves.toEqual({ ok: false, error: PDF_CRASH_ERROR })

    vi.useFakeTimers()
    const hung = new FakeChild()
    const timeout = run(hung, { timeoutMs: 50 })
    vi.advanceTimersByTime(50)
    await expect(timeout).resolves.toEqual({ ok: false, error: PDF_TIMEOUT_ERROR })
    expect(hung.kill).toHaveBeenCalledTimes(1)

    const controller = new AbortController()
    const child = new FakeChild()
    const cancelled = run(child, { signal: controller.signal })
    controller.abort()
    await expect(cancelled).resolves.toEqual({ ok: false, error: PDF_CANCELLED_ERROR })
    expect(child.kill).toHaveBeenCalledTimes(1)
  })
})
