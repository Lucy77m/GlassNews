import { expect, it, vi } from 'vitest'
import { searchLibrary, searchLibraryInSlices } from '../electron/backend/library-search'
import { addDocument, addDossier, addHighlight, libraryDb, NOW, saveArticles } from './r36/library-fixtures'

vi.mock('electron', () => ({ app: { getPath: () => '.' } }))

it('R36 · searches 3,000 personal records including long documents in a median ≤100ms', () => {
  const db = libraryDb()
  try {
    db.exec('BEGIN')
    const paragraph = '业绩说明会谈到了芯片供应链，以及新产品的研发进度。'.repeat(1000)
    for (let i = 0; i < 1800; i++) addHighlight(db, 'h' + i, i % 4 ? '读书札记' : 'NVIDIA 供应链')
    for (let i = 0; i < 100; i++) addDocument(db, 'd' + i, paragraph + (i % 2 ? 'NVIDIA' : '微软'))
    for (let i = 0; i < 200; i++) addDossier(db, 'p' + i, '英伟达供应链跟踪')
    saveArticles(db, Array.from({ length: 900 }, (_, i) => ({
      url: 'https://example.test/' + i, title: '读书记录', note: 'NVIDIA 供应链', savedAt: NOW,
    })))
    db.exec('COMMIT; PRAGMA query_only = ON')
    const run = () => searchLibrary(db, { mode: 'search', tokens: ['英伟达', '供应链'], limit: 24 })
    expect(run()).toMatchObject({ total: 3000, matched: 1600 })
    const samples = Array.from({ length: 9 }, () => {
      const start = performance.now()
      run()
      return performance.now() - start
    }).sort((a, b) => a - b)
    process.stdout.write(`R36 library 3000 rows: median ${samples[4]!.toFixed(1)}ms, max ${samples[8]!.toFixed(1)}ms\n`)
    expect(samples[4]).toBeLessThanOrEqual(100)
  } finally {
    db.close()
  }
})

it('R36 · scans a document shelf with 40 million retained characters, late hits and no matches', async () => {
  const db = libraryDb()
  try {
    db.exec('BEGIN')
    const long = '本机资料内容'.repeat(33_320)
    for (let i = 0; i < 200; i++) addDocument(db, 'pdf-' + i, long + (i % 5 ? 'end' : 'NVIDIA'))
    db.exec('COMMIT; PRAGMA query_only = ON')
    const start = performance.now()
    const used = process.memoryUsage().heapUsed
    let last = start
    let maxPauseMs = 0
    let slices = 0
    const checkpoint = () => {
      const now = performance.now()
      maxPauseMs = Math.max(maxPauseMs, now - last)
      last = now
      slices++
      return false
    }
    const result = await searchLibraryInSlices(db, {
      mode: 'recall', tokens: ['英伟达', '微软', '谷歌', '台积电', '华为', '芯片', '黄仁勋', '腾讯'], limit: 6,
    }, checkpoint)
    checkpoint()
    const duration = performance.now() - start
    const heapDelta = process.memoryUsage().heapUsed - used
    process.stdout.write(`R36 large recall ${duration.toFixed(1)}ms in ${slices} checkpoints, longest ${maxPauseMs.toFixed(1)}ms, heap delta ${heapDelta} bytes\n`)
    expect(slices).toBeGreaterThan(2)
    expect(maxPauseMs).toBeLessThanOrEqual(100)
    expect(result.matched).toBe(40)
    expect(result.hits).toHaveLength(6)
    expect(result.hits.every((hit) => hit.snippet.includes('NVIDIA'))).toBe(true)
    expect(JSON.stringify(result).length).toBeLessThan(5_000)

    // Expire an in-flight scan and verify it stopped before the next page.
    let checks = 0
    await expect(searchLibraryInSlices(db, { mode: 'search', tokens: ['英伟达'], limit: 2 },
      () => ++checks > 1)).rejects.toThrow('cancelled')
    expect(checks).toBe(2)
  } finally {
    db.close()
  }
})
