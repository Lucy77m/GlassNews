import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InMemoryMobileRepository } from '@/mobile/storage'
import {
  markItemRead,
  toggleBookmark,
  toggleTopicPin,
  toggleTopicTracking,
} from '@/mobile/engine'

const ROOT_DIR = resolve(__dirname, '..')
const MOBILE_DIR = join(ROOT_DIR, 'src', 'mobile')

function collectMobileFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      results.push(...collectMobileFiles(full))
    } else if (/\.(ts|tsx|css)$/.test(entry)) {
      results.push(full)
    }
  }
  return results
}

describe('Mobile Stage A1 standalone boundary & core library actions', () => {
  it('resolves the dev entry script inside the Vite mobile root (no 404)', () => {
    const html = readFileSync(join(ROOT_DIR, 'mobile', 'index.html'), 'utf8')
    const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1])
    const entryScripts = scripts.filter((src) => !src.startsWith('/@'))
    expect(entryScripts).toContain('./main.tsx')
    expect(entryScripts.some((src) => src.startsWith('../'))).toBe(false)
    const shim = readFileSync(join(ROOT_DIR, 'mobile', 'main.tsx'), 'utf8')
    expect(shim).toContain('../src/mobile/main.tsx')
  })

  it('never imports liquid-glass, @/data/mock, glassNewsDesktop, or dangerouslySetInnerHTML in src/mobile', () => {
    const files = collectMobileFiles(MOBILE_DIR)
    expect(files.length).toBeGreaterThan(0)

    const violations: string[] = []
    for (const file of files) {
      const content = readFileSync(file, 'utf8')
      if (content.includes('liquid-glass')) {
        violations.push(`${relative(ROOT_DIR, file)} -> liquid-glass`)
      }
      if (content.includes('glassNewsDesktop')) {
        violations.push(`${relative(ROOT_DIR, file)} -> glassNewsDesktop`)
      }
      if (content.includes('@/data/mock')) {
        violations.push(`${relative(ROOT_DIR, file)} -> @/data/mock`)
      }
      if (content.includes('dangerouslySetInnerHTML')) {
        violations.push(`${relative(ROOT_DIR, file)} -> dangerouslySetInnerHTML`)
      }
    }
    expect(violations).toEqual([])
  })

  it('supports real repository tracking, pinning, bookmarking, and mark-as-read', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()

    const tracked = await toggleTopicTracking(repo, 'topic-a1', 'Mobile Stage A1 Topic')
    expect(tracked.tracked).toBe(true)

    const pinned = await toggleTopicPin(repo, 'topic-a1')
    expect(pinned.pinned).toBe(true)

    const bookmarked = await toggleBookmark(repo, {
      itemKey: 'item-1',
      url: ['https:', '', 'example.com', 'story'].join('/'),
      title: 'Story 1',
      platform: 'cls',
    })
    expect(bookmarked.bookmarked).toBe(true)

    await markItemRead(repo, 'item-1')
    const readItems = await repo.listReadItems()
    expect(readItems.some((r) => r.item_key === 'item-1')).toBe(true)
  })
})
