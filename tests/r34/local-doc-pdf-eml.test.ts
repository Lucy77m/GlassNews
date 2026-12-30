import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

let mockUserDataDir = ''

vi.mock('electron', () => ({
  app: {
    getPath: () => mockUserDataDir || tmpdir(),
    getVersion: () => '0.2.0',
  },
}))

import { getDatabase, migrateDatabase, resetDatabaseForTests } from '../../electron/backend/database'
import {
  detectLocalDocFormat,
  getLocalDoc,
  importLocalDocAsync,
  listLocalDocs,
} from '../../electron/backend/local-doc-importer'
import { readAndCacheArticle } from '../../electron/backend/article-reader'
import { createHighlight, listHighlights } from '../../electron/backend/highlights'
import { querySearchIndex } from '../../electron/backend/search-index'

const cleanupDirs: string[] = []
const NOW = new Date('2026-12-27T10:00:00.000Z')

function makeTempDir(prefix = 'gn-r34-doc-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanupDirs.push(dir)
  return dir
}

function createMemoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
  migrateDatabase(db)
  return db
}

/** 构造最小合法 PDF 1.4 字节流（纯 ASCII 文本层，可选多页与 Info 元信息）。 */
function buildMinimalPdf(pages: string[], meta?: { title?: string; author?: string }): Buffer {
  const escapePdf = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  const objects: string[] = []
  const pageObjIds: number[] = []

  // obj 1: Catalog, obj 2: Pages, obj 3: Helvetica Font
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
  objects.push('') // placeholder for Pages
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n')

  let nextId = 4
  for (const pageText of pages) {
    const pageId = nextId++
    const contentId = nextId++
    pageObjIds.push(pageId)
    const lines = pageText.split('\n').filter(Boolean)
    const ops = lines
      .map((line, i) => `BT /F1 12 Tf 72 ${720 - i * 18} Td (${escapePdf(line)}) Tj ET`)
      .join('\n')
    const streamLen = Buffer.byteLength(ops, 'latin1')
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    )
    objects.push(
      `${contentId} 0 obj\n<< /Length ${streamLen} >>\nstream\n${ops}\nendstream\nendobj\n`,
    )
  }

  let infoId: number | null = null
  if (meta?.title || meta?.author) {
    infoId = nextId++
    const entries: string[] = []
    if (meta.title) entries.push(`/Title (${escapePdf(meta.title)})`)
    if (meta.author) entries.push(`/Author (${escapePdf(meta.author)})`)
    objects.push(`${infoId} 0 obj\n<< ${entries.join(' ')} >>\nendobj\n`)
  }

  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>\nendobj\n`

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')]
  const offsets: number[] = [0]
  let offset = chunks[0]!.length
  for (const obj of objects) {
    offsets.push(offset)
    const buf = Buffer.from(obj, 'latin1')
    chunks.push(buf)
    offset += buf.length
  }

  const xrefOffset = offset
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`]
  for (let i = 1; i <= objects.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${infoId ? ` /Info ${infoId} 0 R` : ''} >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  chunks.push(Buffer.from(xrefLines.join('') + trailer, 'latin1'))
  return Buffer.concat(chunks)
}

afterEach(() => {
  resetDatabaseForTests()
  mockUserDataDir = ''
  while (cleanupDirs.length) rmSync(cleanupDirs.pop()!, { recursive: true, force: true })
})

describe('R34 W1 · PDF / .eml 主进程解析与 local-doc:// 精读舱闭环', () => {
  it('解析合法文字层 PDF（base64）、提取元信息与分页正文块并写入 FTS5', async () => {
    const db = createMemoryDb()
    try {
      expect(detectLocalDocFormat('research.PDF')).toBe('pdf')
      expect(detectLocalDocFormat('newsletter.EML')).toBe('eml')

      const pdfBuf = buildMinimalPdf(
        [
          'Quantum Error Correction Milestone 2026 Report\nResearchers achieved a 42 percent reduction in logical error rates across 128 qubits.',
          'Second Page Summary\nIndependent benchmarks confirm sub-threshold scaling across cryogenic modules.',
        ],
        { title: 'Quantum Milestone 2026', author: 'Dr. Lin Chen' },
      )

      const res = await importLocalDocAsync(
        { fileName: 'quantum-2026.pdf', content: pdfBuf.toString('base64'), encoding: 'base64' },
        db,
        { now: NOW },
      )
      expect(res.ok).toBe(true)
      expect(res.doc?.format).toBe('pdf')
      expect(res.doc?.title).toBe('Quantum Milestone 2026')
      expect(res.doc?.author).toBe('Dr. Lin Chen')
      expect(res.doc?.pageCount).toBe(2)

      const stored = getLocalDoc(res.doc!.id, db)!
      expect(stored.blocks.length).toBeGreaterThanOrEqual(2)
      expect(stored.plainText).toContain('42 percent reduction')
      expect(stored.plainText).toContain('sub-threshold scaling')

      const hits = querySearchIndex({ query: 'sub-threshold scaling' }, db, NOW)
      expect(hits.hits.some((h) => h.kind === 'local_doc' && h.entityId === res.doc!.id)).toBe(true)
      expect(listLocalDocs(db)[0]?.pageCount).toBe(2)
    } finally {
      db.close()
    }
  })

  it('无文字层扫描版 PDF 诚实报错且拒绝非 PDF 魔数', async () => {
    const db = createMemoryDb()
    try {
      const scannedPdf = buildMinimalPdf([''])
      const scannedRes = await importLocalDocAsync(
        { fileName: 'scan.pdf', content: scannedPdf.toString('base64'), encoding: 'base64' },
        db,
        { now: NOW },
      )
      expect(scannedRes.ok).toBe(false)
      expect(scannedRes.error).toContain('扫描图片版')
      expect(scannedRes.error).toContain('未上传云端 OCR')

      const fakePdf = await importLocalDocAsync(
        { fileName: 'fake.pdf', content: Buffer.from('NOT A PDF FILE').toString('base64'), encoding: 'base64' },
        db,
        { now: NOW },
      )
      expect(fakePdf.ok).toBe(false)
      expect(fakePdf.error).toContain('%PDF-')
    } finally {
      db.close()
    }
  })

  it('解析多编码 .eml 简报，剥离 script、1x1 跟踪像素与退订页脚并支持纯文本回退', async () => {
    const db = createMemoryDb()
    try {
      const htmlBody = [
        '<html><head><style>.x{display:none}</style><script>alert("xss")</script></head><body>',
        '<h1>AI 基础设施周报</h1>',
        '<p>本周多家云厂商公布新一代推理集群能效数据，单卡吞吐提升 35%。</p>',
        '<img src="https://track.example.com/open.gif?id=999" width="1" height="1" alt="" />',
        '<p>第二段讨论开源编译器与本地量化部署趋势。</p>',
        '<div class="footer"><p>If you no longer wish to receive this newsletter, <a href="https://example.com/unsub">Unsubscribe</a> or manage preferences.</p></div>',
        '</body></html>',
      ].join('')
      const encodedHtml = Buffer.from(htmlBody, 'utf8').toString('base64')
      const subjectB64 = Buffer.from('AI 基础设施周报 第 42 期', 'utf8').toString('base64')
      const eml = [
        `Subject: =?UTF-8?B?${subjectB64}?=`,
        'From: Weekly Dispatch <dispatch@example.org>',
        'Date: Sun, 27 Dec 2026 08:30:00 +0000',
        'MIME-Version: 1.0',
        'Content-Type: multipart/alternative; boundary="bnd42"',
        '',
        '--bnd42',
        'Content-Type: text/plain; charset=utf-8',
        '',
        '纯文本备用正文。',
        '--bnd42',
        'Content-Type: text/html; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        encodedHtml,
        '--bnd42--',
        '',
      ].join('\r\n')

      const res = await importLocalDocAsync(
        { fileName: 'weekly-42.eml', content: Buffer.from(eml, 'utf8').toString('base64'), encoding: 'base64' },
        db,
        { now: NOW },
      )
      expect(res.ok).toBe(true)
      expect(res.doc?.format).toBe('eml')
      expect(res.doc?.title).toBe('AI 基础设施周报 第 42 期')
      expect(res.doc?.author).toContain('dispatch@example.org')
      expect(res.doc?.publishedAt).toContain('2026-12-27')

      const stored = getLocalDoc(res.doc!.id, db)!
      expect(stored.plainText).toContain('单卡吞吐提升 35%')
      expect(stored.plainText).toContain('开源编译器')
      expect(stored.plainText).not.toContain('alert(')
      expect(stored.plainText).not.toContain('open.gif')
      expect(stored.plainText.toLowerCase()).not.toContain('unsubscribe')

      const rawRow = db.prepare('SELECT blocks_json FROM local_imported_docs WHERE id = ?').get(stored.id) as { blocks_json: string }
      expect(rawRow.blocks_json).not.toContain('<script')
      expect(rawRow.blocks_json).not.toContain('open.gif')

      const hits = querySearchIndex({ query: '推理集群能效' }, db, NOW)
      expect(hits.hits.some((h) => h.kind === 'local_doc' && h.entityId === stored.id)).toBe(true)

      // 纯文本 .eml 回退
      const plainEml = [
        'Subject: Plain Text Memo',
        'From: memo@example.org',
        'Date: Sun, 27 Dec 2026 09:00:00 +0000',
        'Content-Type: text/plain; charset=utf-8',
        '',
        'First paragraph of plain newsletter.',
        '',
        'Second paragraph with unique token SolarGrid99.',
        '',
        '点击此处退订本邮件简报',
      ].join('\r\n')
      const plainRes = await importLocalDocAsync({ fileName: 'plain.eml', content: plainEml }, db, { now: NOW })
      expect(plainRes.ok).toBe(true)
      const plainDoc = getLocalDoc(plainRes.doc!.id, db)!
      expect(plainDoc.plainText).toContain('SolarGrid99')
      expect(plainDoc.plainText).not.toContain('退订本邮件简报')
    } finally {
      db.close()
    }
  })

  it('local-doc:// 经 readAndCacheArticle 零网络直读、不写 article_cache，并支持创建与读取划词高亮', async () => {
    const dir = makeTempDir('gn-r34-reader-')
    mockUserDataDir = dir
    const db = getDatabase()
    const pdfBuf = buildMinimalPdf([
      'Zero Network Local Reader Verification\nThis local PDF document must open in ArticleReaderPane without any network fetch.',
    ])
    const imported = await importLocalDocAsync(
      { fileName: 'offline-brief.pdf', content: pdfBuf.toString('base64'), encoding: 'base64' },
      db,
      { now: NOW },
    )
    expect(imported.ok).toBe(true)
    const docUrl = imported.doc!.docUrl

    const fetchSpy = vi.fn(async () => {
      throw new Error('NETWORK_MUST_NOT_BE_CALLED')
    })
    const article = await readAndCacheArticle({ url: docUrl }, { fetchImpl: fetchSpy as never })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(article.status).toBe('ok')
    expect(article.contentSource).toBe('local_doc')
    expect(article.url).toBe(docUrl)
    expect(article.blocks.length).toBeGreaterThan(0)
    expect(article.plainText).toContain('ArticleReaderPane')

    // 不写外部 article_cache
    const cachedCount = Number(db.prepare('SELECT COUNT(*) AS c FROM article_cache').get()?.c ?? 0)
    expect(cachedCount).toBe(0)

    // 支持直接对 local-doc:// 建高亮并按 URL 读回
    const hl = createHighlight(
      {
        articleUrl: docUrl,
        articleTitle: article.title,
        platform: 'manual',
        sourceLabel: imported.doc!.fileName,
        blockIndex: 0,
        startOffset: 0,
        endOffset: 24,
        quoteText: 'Zero Network Local Reader',
        color: 'pine',
        category: 'insight',
        note: 'PDF 精读批注',
      },
      db,
    )
    const listed = listHighlights({ articleUrl: docUrl }, db)
    expect(listed.some((item) => item.id === hl.id && item.quoteText === 'Zero Network Local Reader')).toBe(true)

    // 不存在的 local-doc:// 诚实失败且零网络
    const missing = await readAndCacheArticle({ url: 'local-doc://missing-999' }, { fetchImpl: fetchSpy as never })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(missing.status).toBe('failed')
  })

  it('src/core 与 src/mobile 严格零引入 unpdf 与 postal-mime', () => {
    const walk = (dir: string): string[] => {
      const out: string[] = []
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) out.push(...walk(full))
        else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) out.push(full)
      }
      return out
    }
    const files = [...walk(join(process.cwd(), 'src/core')), ...walk(join(process.cwd(), 'src/mobile'))]
    const offenders = files.filter((file) => {
      const text = readFileSync(file, 'utf8')
      return /\b(?:from\s+['"]|import\s*\(\s*['"]|require\s*\(\s*['"])(?:unpdf|postal-mime)/.test(text)
    })
    expect(offenders).toEqual([])
  })
})
