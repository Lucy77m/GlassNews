import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { parseReadingProgress } from '../../electron/backup-import-r16-r20'
import { refreshPendingIndex } from '../../electron/backend/search-rebuild'
import { addProtectedUrl, hasProtectedUrl } from '../../electron/backend/storage-protection'

test('retention protects tracked URL variants and ignores blanks', () => {
  const urls = new Set<string>()
  addProtectedUrl(urls, ' ')
  addProtectedUrl(urls, 'https://example.org/article?spm=one')
  expect(hasProtectedUrl(urls, 'https://example.org/article?spm=two')).toBe(true)
  expect(hasProtectedUrl(urls, 'https://example.org/other')).toBe(false)
  expect(urls.has(' ')).toBe(false)
})

test('clean search queue needs no library tables, missing queue propagates failure', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE schema_meta(key TEXT); CREATE TABLE index_pending(id TEXT)')
    expect(() => refreshPendingIndex(db)).not.toThrow()
    db.exec('DROP TABLE index_pending')
    expect(() => refreshPendingIndex(db)).toThrow(/index_pending/)
  } finally {
    db.close()
  }
})

test('legacy backups may omit progress but incomplete progress rows fail import', () => {
  expect(parseReadingProgress(undefined)).toEqual({ ok: true, value: [] })
  expect(parseReadingProgress([{ article_url: 'https://example.org' }]).ok).toBe(false)
})
