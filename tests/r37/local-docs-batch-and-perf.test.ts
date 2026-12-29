import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: () => '.',
    isPackaged: false,
    setAsDefaultProtocolClient: () => true,
    removeAsDefaultProtocolClient: () => true,
  },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import {
  LOCAL_DOC_BATCH_MAX_FILES,
  LocalDocBatchRunner,
  detectBatchLocalDocFormat,
  isLocalDocBatchSuccess,
  planLocalDocBatch,
  type LocalDocBatchFileLike,
  type LocalDocBatchImportResultLike,
} from '../../src/lib/local-doc-batch-import'
import { migrateDatabase } from '../../electron/backend/database'
import { queryLocalDocsPage } from '../../electron/backend/local-doc-importer'

interface FakeFile extends LocalDocBatchFileLike {
  readBytes: ReturnType<typeof vi.fn>
  readText: ReturnType<typeof vi.fn>
}

function fakeFile(name: string, options: { size?: number; text?: string; bytes?: Uint8Array } = {}): FakeFile {
  const text = options.text ?? 'content of ' + name
  const bytes = options.bytes ?? new TextEncoder().encode(text)
  const readBytes = vi.fn(async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
  const readText = vi.fn(async () => text)
  return {
    name,
    size: options.size ?? bytes.byteLength,
    arrayBuffer: readBytes,
    text: readText,
    readBytes,
    readText,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => { resolve = res })
  return { promise, resolve }
}

const OK_DOC = (id: string, title: string, createdAt = '2026-12-29T00:00:00.000Z', updatedAt = '2026-12-29T00:00:00.000Z') => ({
  ok: true,
  doc: { id, title, createdAt, updatedAt },
})

describe('R37 W4 · batch planning validates format and size before any byte is read', () => {
  it('detects the five supported formats and rejects paths or unknown extensions', () => {
    expect(detectBatchLocalDocFormat('a.md')).toBe('md')
    expect(detectBatchLocalDocFormat('a.markdown')).toBe('md')
    expect(detectBatchLocalDocFormat('a.HTML')).toBe('html')
    expect(detectBatchLocalDocFormat('a.htm')).toBe('html')
    expect(detectBatchLocalDocFormat('a.txt')).toBe('txt')
    expect(detectBatchLocalDocFormat('a.PDF')).toBe('pdf')
    expect(detectBatchLocalDocFormat('a.eml')).toBe('eml')
    for (const bad of ['a.exe', 'a.docx', 'a', 'dir/a.md', 'dir\\a.md', '']) {
      expect(detectBatchLocalDocFormat(bad), bad).toBeNull()
    }
  })

  it('classifies mixed files without reading bytes and never exceeds 20 files per batch', () => {
    const mixed: FakeFile[] = [
      fakeFile('ok.md'),
      fakeFile('note.txt'),
      fakeFile('page.html'),
      fakeFile('paper.pdf', { size: 20 * 1024 * 1024 + 1 }),
      fakeFile('big.txt', { size: 5 * 1024 * 1024 + 1 }),
      fakeFile('empty.md', { size: 0, text: '' }),
      fakeFile('tool.exe'),
      fakeFile('mail.eml'),
    ]
    const plan = planLocalDocBatch(mixed)
    expect(plan.truncated).toBe(0)
    expect(plan.entries.map((entry) => [entry.fileName, entry.status])).toEqual([
      ['ok.md', 'pending'],
      ['note.txt', 'pending'],
      ['page.html', 'pending'],
      ['paper.pdf', 'too_large'],
      ['big.txt', 'too_large'],
      ['empty.md', 'failed'],
      ['tool.exe', 'unsupported'],
      ['mail.eml', 'pending'],
    ])
    expect(plan.entries[5]).toMatchObject({ error: 'empty' })
    expect(plan.entries[6]?.format).toBeNull()
    expect(plan.entries[3]?.format).toBe('pdf')
    // 规划阶段绝不触碰文件字节。
    for (const file of mixed) {
      expect(file.readBytes).not.toHaveBeenCalled()
      expect(file.readText).not.toHaveBeenCalled()
    }

    const many = Array.from({ length: LOCAL_DOC_BATCH_MAX_FILES + 3 }, (_, index) =>
      fakeFile(`bulk-${String(index).padStart(2, '0')}.md`))
    const limited = planLocalDocBatch(many)
    expect(limited.entries).toHaveLength(LOCAL_DOC_BATCH_MAX_FILES)
    expect(limited.files).toHaveLength(LOCAL_DOC_BATCH_MAX_FILES)
    expect(limited.truncated).toBe(3)

    expect(isLocalDocBatchSuccess('imported')).toBe(true)
    expect(isLocalDocBatchSuccess('updated')).toBe(true)
    for (const status of ['pending', 'importing', 'too_large', 'scanned_pdf', 'unsupported', 'failed', 'cancelled'] as const) {
      expect(isLocalDocBatchSuccess(status), status).toBe(false)
    }
  })
})

describe('R37 W4 · sequential runner reports honest per-file outcomes', () => {
  it('imports strictly one file at a time in queue order and never reads pre-rejected files', async () => {
    const files = [
      fakeFile('first.md', { text: '# First\n\nBody' }),
      fakeFile('skip.exe'),
      fakeFile('oversize.txt', { size: 6 * 1024 * 1024 }),
      fakeFile('binary.pdf', { bytes: new Uint8Array([1, 2, 3, 4]) }),
      fakeFile('last.eml', { bytes: new Uint8Array([5, 6, 7]) }),
    ]
    const gates = [deferred<LocalDocBatchImportResultLike>(), deferred<LocalDocBatchImportResultLike>(), deferred<LocalDocBatchImportResultLike>()]
    const calls: Array<{ fileName: string; encoding?: string }> = []
    const importer = {
      import: vi.fn(async (input: { fileName: string; content: string; encoding?: 'base64' }) => {
        calls.push({ fileName: input.fileName, encoding: input.encoding })
        const gate = gates[calls.length - 1]!
        return gate.promise
      }),
    }
    const updates: string[][] = []
    const runner = new LocalDocBatchRunner({
      files,
      onUpdate: (entries) => updates.push(entries.map((entry) => `${entry.fileName}:${entry.status}`)),
    })
    const running = runner.run(importer)

    // 等第一条进入导入中：此时第二条尚未被调用（严格串行）。
    await vi.waitFor(() => expect(importer.import).toHaveBeenCalledTimes(1))
    expect(calls.map((call) => call.fileName)).toEqual(['first.md'])
    expect(fileOf(updates).get('binary.pdf')).toBe('pending')

    gates[0]!.resolve(OK_DOC('doc-1', 'First'))
    await vi.waitFor(() => expect(importer.import).toHaveBeenCalledTimes(2))
    expect(calls.map((call) => call.fileName)).toEqual(['first.md', 'binary.pdf'])
    expect(calls[1]!.encoding).toBe('base64')
    // 已更新的文档（createdAt 与 updatedAt 不同）如实标为已更新。
    gates[1]!.resolve(OK_DOC('doc-2', 'Binary', '2026-12-01T00:00:00.000Z', '2026-12-29T00:00:00.000Z'))
    await vi.waitFor(() => expect(importer.import).toHaveBeenCalledTimes(3))
    gates[2]!.resolve({ ok: false, error: 'unexpected' })

    const finalEntries = await running
    expect(importer.import).toHaveBeenCalledTimes(3)
    expect(calls.map((call) => call.fileName)).toEqual(['first.md', 'binary.pdf', 'last.eml'])
    expect(finalEntries.map((entry) => [entry.fileName, entry.status])).toEqual([
      ['first.md', 'imported'],
      ['skip.exe', 'unsupported'],
      ['oversize.txt', 'too_large'],
      ['binary.pdf', 'updated'],
      ['last.eml', 'failed'],
    ])
    // 超限 / 不支持格式的文件从未读取字节。
    expect((files[1] as FakeFile).readText).not.toHaveBeenCalled()
    expect((files[2] as FakeFile).readText).not.toHaveBeenCalled()
    expect(finalEntries[3]).toMatchObject({ docId: 'doc-2', title: 'Binary' })
  })

  it('maps scanned PDFs, post-read size overflow and empty text honestly', async () => {
    const fakeLookalike = fakeFile('scan.pdf', { bytes: new Uint8Array([37, 80, 68, 70]) })
    // 声明大小合法但解码后膨胀超限的文本文件（读后复核）。
    const inflated = fakeFile('inflate.txt', { size: 8, text: 'a'.repeat(5 * 1024 * 1024 + 16) })
    const blank = fakeFile('blank.md', { size: 4, text: '   \n\t ' })
    const ok = fakeFile('ok.md')
    const importer = {
      import: vi.fn(async (input: { fileName: string }) => {
        if (input.fileName === 'scan.pdf') {
          return { ok: false, error: '该 PDF 可能是扫描图片版，暂不含可提取文字层，未上传云端 OCR' }
        }
        if (input.fileName === 'ok.md') return OK_DOC('doc-ok', 'OK')
        return { ok: false, error: 'should not be called' }
      }),
    }
    const runner = new LocalDocBatchRunner({ files: [fakeLookalike, inflated, blank, ok] })
    const entries = await runner.run(importer)
    expect(entries.map((entry) => [entry.fileName, entry.status])).toEqual([
      ['scan.pdf', 'scanned_pdf'],
      ['inflate.txt', 'too_large'],
      ['blank.md', 'failed'],
      ['ok.md', 'imported'],
    ])
    expect(entries[2]?.error).toBe('empty')
    expect(entries[0]?.error).toBe('scanned_pdf')
    expect(importer.import).toHaveBeenCalledTimes(2)
    expect(importer.import.mock.calls.map((call) => (call[0] as { fileName: string }).fileName))
      .toEqual(['scan.pdf', 'ok.md'])
  })

  it('cancels remaining pending entries while recording the in-flight file truthfully', async () => {
    const files = [fakeFile('one.md'), fakeFile('two.md'), fakeFile('three.md')]
    const gate = deferred<LocalDocBatchImportResultLike>()
    const imported: string[] = []
    const importer = {
      import: vi.fn(async (input: { fileName: string }) => {
        imported.push(input.fileName)
        return gate.promise
      }),
    }
    const runner = new LocalDocBatchRunner({ files })
    const running = runner.run(importer)
    await vi.waitFor(() => expect(importer.import).toHaveBeenCalledTimes(1))
    runner.cancel()
    expect(runner.isCancelled).toBe(true)
    // 取消立即可见：等待中的条目变为已取消，正在导入的一条仍显示导入中。
    expect(runner.getEntries().map((entry) => entry.status)).toEqual(['importing', 'cancelled', 'cancelled'])
    gate.resolve(OK_DOC('doc-one', 'One'))
    const finalEntries = await running
    expect(imported).toEqual(['one.md'])
    expect(importer.import).toHaveBeenCalledTimes(1)
    expect(finalEntries.map((entry) => [entry.fileName, entry.status])).toEqual([
      ['one.md', 'imported'],
      ['two.md', 'cancelled'],
      ['three.md', 'cancelled'],
    ])
    expect((files[1] as FakeFile).readText).not.toHaveBeenCalled()
    expect((files[2] as FakeFile).readText).not.toHaveBeenCalled()

    const early = new LocalDocBatchRunner({ files: [fakeFile('a.md'), fakeFile('b.txt')] })
    early.cancel()
    const importer2 = { import: vi.fn(async () => OK_DOC('never', 'never')) }
    const earlyEntries = await early.run(importer2)
    expect(importer2.import).not.toHaveBeenCalled()
    expect(earlyEntries.map((entry) => entry.status)).toEqual(['cancelled', 'cancelled'])
  })
})

function fileOf(updates: string[][]): Map<string, string> {
  const map = new Map<string, string>()
  const latest = updates.at(-1) ?? []
  for (const row of latest) {
    const [name, status] = row.split(':')
    if (name && status) map.set(name, status)
  }
  return map
}

function createDbWithDocs(count: number): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  try {
    db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
    migrateDatabase(db)
    const insert = db.prepare(
      `INSERT INTO local_imported_docs
        (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, author, published_at, page_count, source_meta_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const formatFor = (i: number) =>
      i % 10 < 4 ? 'md' : i % 10 < 6 ? 'html' : i % 10 < 8 ? 'txt' : i % 10 === 8 ? 'pdf' : 'eml'
    const base = Date.UTC(2026, 0, 1, 0, 0, 0)
    db.exec('BEGIN')
    for (let i = 1; i <= count; i += 1) {
      const format = formatFor(i)
      const stamp = new Date(base + i * 1000).toISOString()
      insert.run(
        `doc-${String(i).padStart(4, '0')}`,
        `local-doc://doc-${String(i).padStart(4, '0')}`,
        `archive-${String(i).padStart(4, '0')}.${format}`,
        format,
        `Archive Note ${String(i).padStart(4, '0')} ${format}`,
        '[{"type":"paragraph","text":"Body"}]',
        'Body',
        4,
        i % 10 === 0 ? 'Alice Zhang' : i % 7 === 0 ? 'Lin Chen' : 'Bob Li',
        null,
        null,
        '{}',
        stamp,
        stamp,
      )
    }
    db.exec('COMMIT')
  } catch (error) {
    db.close()
    throw error
  }
  return db
}

describe('R37 W4 · local document pages beyond 200 rows stay within the p95 budget', () => {
  it('pages and filters 3,000 documents with p95 ≤ 40ms', () => {
    const db = createDbWithDocs(3000)
    try {
      const scenarios: Array<{ name: string; run: () => { total: number; items: unknown[]; hasMore?: boolean } }> = [
        { name: 'first-page', run: () => queryLocalDocsPage({ limit: 50, offset: 0 }, db) },
        { name: 'deep-page', run: () => queryLocalDocsPage({ limit: 50, offset: 2950 }, db) },
        { name: 'format-pdf', run: () => queryLocalDocsPage({ format: 'pdf', limit: 50, offset: 0 }, db) },
        { name: 'query-author', run: () => queryLocalDocsPage({ query: 'alice zhang', limit: 50, offset: 0 }, db) },
        { name: 'query-and-format', run: () => queryLocalDocsPage({ query: 'archive note 001', format: 'txt', limit: 50, offset: 0 }, db) },
        { name: 'combined-deep', run: () => queryLocalDocsPage({ query: 'li', format: 'eml', limit: 50, offset: 100 }, db) },
      ]
      // 先校准真实结果，再做多轮计时取样。
      expect(scenarios[0]!.run()).toMatchObject({ total: 3000, hasMore: true })
      expect(scenarios[1]!.run()).toMatchObject({ total: 3000, hasMore: false })
      expect(scenarios[2]!.run().total).toBe(300)
      expect(scenarios[3]!.run().total).toBe(300)
      expect(scenarios[4]!.run().total).toBeGreaterThan(0)
      expect(scenarios[4]!.run().items.every((item) => (item as { format: string }).format === 'txt')).toBe(true)
      expect(scenarios[5]!.run().items.length).toBeGreaterThan(0)

      const allSamples: number[] = []
      for (const scenario of scenarios) {
        for (let round = 0; round < 6; round += 1) {
          const start = performance.now()
          scenario.run()
          allSamples.push(performance.now() - start)
        }
      }
      allSamples.sort((a, b) => a - b)
      const p95 = allSamples[Math.min(allSamples.length - 1, Math.ceil(allSamples.length * 0.95) - 1)]!
      const median = allSamples[Math.floor(allSamples.length / 2)]!
      process.stdout.write(
        `R37 local docs 3000 rows: p50 ${median.toFixed(2)}ms, p95 ${p95.toFixed(2)}ms over ${allSamples.length} samples\n`,
      )
      expect(p95).toBeLessThanOrEqual(40)

      // 分页贯穿 200 条上限：逐页取完可见全部 3,000 条且不重复。
      const seen = new Set<string>()
      for (let offset = 0; offset < 3000; offset += 50) {
        const page = queryLocalDocsPage({ limit: 50, offset }, db)
        expect(page.items).toHaveLength(50)
        for (const item of page.items) seen.add(item.id)
      }
      expect(seen.size).toBe(3000)
      expect(seen.has('doc-0001')).toBe(true)
    } finally {
      db.close()
    }
  })
})
