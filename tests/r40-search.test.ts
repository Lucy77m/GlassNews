import { expect, it } from 'vitest'
import { paletteSections, titleParts } from '../src/components/modals/paletteSections'
import type { CommandItem } from '../src/components/modals/palette-types'

it('maps each displayed row to the exact keyboard target, including after late hits', () => {
  const items = [
    { id: 'view', group: 'views' }, { id: 'body', group: 'search', section: 'articles' },
    { id: 'saved', group: 'search', section: 'notes' }, { id: 'live', group: 'topics' },
    { id: 'other body', group: 'search', section: 'articles' },
  ] as CommandItem[]
  const rows = paletteSections(items).flatMap(section => section.entries)
  expect(rows.map(row => row.item.id)).toEqual(['live', 'body', 'other body', 'saved', 'view'])
  expect(rows.map(row => row.index)).toEqual([0, 1, 2, 3, 4])
  const later = paletteSections([{ id: 'late', group: 'search', section: 'news' } as CommandItem, ...items])
    .flatMap(s => s.entries)
  expect(later.find(row => row.item.id === 'body')?.index).toBe(2)
})

it('marks only literal positive terms and keeps the original text', () => {
  const parts = titleParts('A+B [test] <tag> word', 'a+b [test] -word platform:tag')
  expect(parts.filter((_, i) => i % 2)).toEqual(['A+B', '[test]'])
  expect(parts.join('')).toBe('A+B [test] <tag> word')
})
