import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'

const dir = await mkdtemp(join(tmpdir(), 'gn-r58-persistence-'))
vi.mock('electron', () => ({ app: { getPath: () => dir } }))
const { writeStoredSettings } = await import('../electron/settings-service')
const { writeStoredTranslationCache, clearStoredTranslationCache } = await import('../electron/translation-service')
afterAll(() => rm(dir, { recursive: true, force: true }))

it('serializes concurrent atomic writes per file and writes compact translation JSON', async () => {
  await Promise.all(Array.from({ length: 12 }, (_, index) => Promise.all([
    writeStoredSettings({ index }), writeStoredTranslationCache({ version: 1, entries: {}, index }),
  ])))
  expect(JSON.parse(await readFile(join(dir, 'settings.json'), 'utf8'))).toEqual({ index: 11 })
  expect(await readFile(join(dir, 'translations.json'), 'utf8')).toBe('{"version":1,"entries":{},"index":11}')
  expect((await readdir(dir)).sort()).toEqual(['settings.json', 'translations.json'])
  await Promise.all([writeStoredTranslationCache({ index: 12 }), clearStoredTranslationCache()])
  expect(await readdir(dir)).toEqual(['settings.json'])
})
