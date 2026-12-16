import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

let currentTempDir = ''

vi.mock('electron', () => ({
  app: {
    getPath: () => currentTempDir,
  },
}))

import { migrateDatabase } from '../electron/backend/database'
import {
  listReadItemKeys,
  markReadItems,
  markUnreadItems,
  normalizeReadUrl,
} from '../electron/backend/read-state'
import {
  filterUnreadWithPinnedActive,
  getClusterReadKeys,
  isClusterReadInSet,
  isSourceReadInSet,
  toTopicReadKey,
  toUrlReadKey,
} from '../src/lib/read-state-keys'
import { computeNextListIndex, shouldIgnoreListShortcut } from '../src/lib/use-list-keyboard-nav'

function createTempDb(): { dir: string; db: DatabaseSync } {
  const dir = mkdtempSync(join(tmpdir(), 'glassnews-r7-readstate-'))
  currentTempDir = dir
  const db = new DatabaseSync(join(dir, 'glassnews.db'))
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) =>
    String(value).toLowerCase(),
  )
  migrateDatabase(db)
  return { dir, db }
}

describe('R7 Wave 4: cross-view read state & J/K/O/S keyboard navigation', () => {
  const dirsToCleanup: string[] = []

  afterEach(() => {
    while (dirsToCleanup.length > 0) {
      const dir = dirsToCleanup.pop()
      if (dir) {
        try {
          rmSync(dir, { recursive: true, force: true })
        } catch {
          // Ignore Windows handle timing
        }
      }
    }
  })

  it('normalizes URLs by lowercasing host, stripping hash, tracking params, and trailing slash', () => {
    const a = normalizeReadUrl(
      'HTTPS://Example.COM/news/2026/ai-launch/?utm_source=weibo&spm=100.2&from=feed&ref=home&source=app&vd_source=abc&id=42&lang=zh#section-1',
    )
    const b = normalizeReadUrl('https://example.com/news/2026/ai-launch?lang=zh&id=42')
    expect(a).toBe('https://example.com/news/2026/ai-launch?id=42&lang=zh')
    expect(a).toBe(b)

    expect(normalizeReadUrl('https://News.Example.com/')).toBe('https://news.example.com')
    expect(normalizeReadUrl('not-a-url')).toBe('')
    expect(normalizeReadUrl('javascript:alert(1)')).toBe('')
  })

  it('persists, deduplicates, and removes read_items in SQLite v9', () => {
    const { dir, db } = createTempDb()
    dirsToCleanup.push(dir)

    const written = markReadItems(
      [
        'topic:cluster-1',
        'url:https://Example.com/post/1/?utm_medium=rss&from=hot#top',
        'url:https://example.com/post/1',
      ],
      db,
      '2026-12-14T10:00:00.000Z',
    )

    expect(written).toEqual(['topic:cluster-1', 'url:https://example.com/post/1'])
    expect(listReadItemKeys(db)).toEqual(
      expect.arrayContaining(['topic:cluster-1', 'url:https://example.com/post/1']),
    )

    // Unmarking using a tracking-param variant still removes the canonical url key
    const removed = markUnreadItems(
      ['url:https://EXAMPLE.com/post/1/?spm=xyz&vd_source=123'],
      db,
    )
    expect(removed).toEqual(['url:https://example.com/post/1'])
    expect(listReadItemKeys(db)).toEqual(['topic:cluster-1'])

    db.close()
  })

  it('links read state across Pulse single-source clusters and Channels articles', () => {
    const singleSourceCluster = {
      id: 'topic-single-1',
      sources: [
        {
          id: 'src-1',
          url: 'https://Tech.Example.com/article/99/?utm_source=top&from=rss',
        },
      ],
    } as Parameters<typeof getClusterReadKeys>[0]

    // Marked read from Pulse -> recognized in Channels with clean URL
    const pulseKeys = new Set(getClusterReadKeys(singleSourceCluster))
    expect(pulseKeys.has(toTopicReadKey('topic-single-1'))).toBe(true)
    expect(isSourceReadInSet({ url: 'https://tech.example.com/article/99/' }, pulseKeys)).toBe(true)

    // Marked read from Channels -> recognized in Pulse single-source cluster
    const channelOnlyKeys = new Set([toUrlReadKey('https://tech.example.com/article/99')])
    expect(isClusterReadInSet(singleSourceCluster, channelOnlyKeys)).toBe(true)
  })

  it('keeps the actively reading item pinned in place under unread-only filter (anti-teleport)', () => {
    const items = [
      { id: 'a', read: true },
      { id: 'b', read: false },
      { id: 'c', read: true },
      { id: 'd', read: false },
    ]

    // Reading 'a' while unreadOnly=true keeps 'a' in place, hides 'c'
    const whileReadingA = filterUnreadWithPinnedActive(
      items,
      true,
      (item) => item.read,
      (item) => item.id,
      'a',
    )
    expect(whileReadingA.map((x) => x.id)).toEqual(['a', 'b', 'd'])

    // Switching to 'b' drops 'a' cleanly
    const afterSwitchingToB = filterUnreadWithPinnedActive(
      items,
      true,
      (item) => item.read,
      (item) => item.id,
      'b',
    )
    expect(afterSwitchingToB.map((x) => x.id)).toEqual(['b', 'd'])

    // Unread-only off returns all items
    const allItems = filterUnreadWithPinnedActive(
      items,
      false,
      (item) => item.read,
      (item) => item.id,
      null,
    )
    expect(allItems.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('strictly guards J/K/O/S shortcuts during input focus, IME composition, or modifier keys', () => {
    const baseEvent = {
      defaultPrevented: false,
      isComposing: false,
      keyCode: 74,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      target: { tagName: 'DIV', isContentEditable: false } as unknown as EventTarget,
    }

    expect(shouldIgnoreListShortcut(baseEvent)).toBe(false)
    expect(shouldIgnoreListShortcut({ ...baseEvent, defaultPrevented: true })).toBe(true)
    expect(shouldIgnoreListShortcut({ ...baseEvent, isComposing: true })).toBe(true)
    expect(shouldIgnoreListShortcut({ ...baseEvent, keyCode: 229 })).toBe(true)
    expect(shouldIgnoreListShortcut({ ...baseEvent, ctrlKey: true })).toBe(true)
    expect(shouldIgnoreListShortcut({ ...baseEvent, metaKey: true })).toBe(true)
    expect(shouldIgnoreListShortcut({ ...baseEvent, altKey: true })).toBe(true)
    expect(shouldIgnoreListShortcut({ ...baseEvent, shiftKey: true })).toBe(true)
    expect(
      shouldIgnoreListShortcut({
        ...baseEvent,
        target: { tagName: 'INPUT', isContentEditable: false } as unknown as EventTarget,
      }),
    ).toBe(true)
    expect(
      shouldIgnoreListShortcut({
        ...baseEvent,
        target: { tagName: 'TEXTAREA', isContentEditable: false } as unknown as EventTarget,
      }),
    ).toBe(true)
    expect(
      shouldIgnoreListShortcut({
        ...baseEvent,
        target: { tagName: 'DIV', isContentEditable: true } as unknown as EventTarget,
      }),
    ).toBe(true)
  })

  it('documents five primary views and Ctrl+K / J / K / O / S in HelpGlossaryModal', () => {
    const helpSource = readFileSync(
      resolve(__dirname, '..', 'src', 'components', 'modals', 'HelpGlossaryModal.tsx'),
      'utf8',
    )
    expect(helpSource).toContain("t('modals.switchBetweenFiveMainViews')")
    expect(helpSource).toContain('J / K')
    expect(helpSource).toContain('+ K')
    expect(helpSource).toContain("t('modals.openTheOriginalTextIn')")
    expect(helpSource).toContain("t('modals.favoritesUnfavorites')")
  })

  it('computes next/prev list index cleanly including unselected (-1) state', () => {
    expect(computeNextListIndex(-1, 5, 'next')).toBe(0)
    expect(computeNextListIndex(-1, 5, 'prev')).toBe(4)
    expect(computeNextListIndex(0, 5, 'next')).toBe(1)
    expect(computeNextListIndex(0, 5, 'prev')).toBe(0)
    expect(computeNextListIndex(4, 5, 'next')).toBe(4)
    expect(computeNextListIndex(4, 5, 'prev')).toBe(3)
    expect(computeNextListIndex(-1, 0, 'next')).toBe(-1)
  })
})
