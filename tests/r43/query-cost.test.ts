import { expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '.', getVersion: () => '0.1.2' }, safeStorage: {} }))

import { localSourceIdsByUrl } from '../../electron/backend/feed-sync-engine'
import { addSource, openWorkbench } from './fixtures'

it('R43-23 looks all addresses up in one pass and always picks the article stored first', () => {
  const db = openWorkbench()
  try {
    addSource(db, 'z-first', [], { url: 'https://example.com/twice' })
    addSource(db, 'a-second', [], { url: 'https://example.com/twice' })
    for (let index = 0; index < 100; index += 1) addSource(db, `s${index}`)
    const wanted = Array.from({ length: 100 }, (_, index) => `https://example.com/s${index}`)
    const prepare = vi.spyOn(db, 'prepare')
    const ids = localSourceIdsByUrl(db, [...wanted, wanted[0], 'https://example.com/twice', 'https://example.com/none', "https://example.com/'"])
    expect(prepare).toHaveBeenCalledTimes(1)
    expect(ids.size).toBe(101)
    expect(wanted.every((url, index) => ids.get(url) === `s${index}`)).toBe(true)
    expect(ids.get('https://example.com/twice')).toBe('z-first')
    expect(localSourceIdsByUrl(db, []).size).toBe(0)
  } finally {
    db.close()
  }
})
