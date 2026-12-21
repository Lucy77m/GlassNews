import type { SearchScope } from '@/contracts/r8'
import { normalizeReadUrl } from '@/lib/read-state-keys'
import type { CommandItem } from './palette-types'

/** Collapse news jumps, not other actions on that article (preview, bookmark, highlight…). */
export function dedupeJumpResults(items: CommandItem[], scope: SearchScope): CommandItem[] {
  const parents = items.map((_, index) => index)
  const root = (index: number): number => {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]]
      index = parents[index]
    }
    return index
  }
  const aliases = new Map<string, number>()
  for (const [index, { jump }] of items.entries()) {
    if (!jump) continue
    // In the source tab, sibling articles with distinct URLs remain separate.
    const topic = scope !== 'sources' && jump.topicId
    const url = jump.url && normalizeReadUrl(jump.url)
    for (const key of [topic && `topic:${topic}`, url && `url:${url}`]) {
      if (!key) continue
      const previous = aliases.get(key)
      if (previous !== undefined) parents[root(index)] = root(previous)
      aliases.set(key, index)
    }
  }
  const groups = new Map<number, CommandItem[]>()
  for (const [i, item] of items.entries()) {
    const id = root(i)
    const group = groups.get(id)
    if (group) group.push(item)
    else groups.set(id, [item])
  }
  return Array.from(groups.values(), (matches) => {
    if (matches.length === 1) return matches[0]
    const best = matches.find(item => item.jump?.kind === 'topic') ?? matches[0]
    // Keep original rank/group and recognize the previously highlighted row
    // when asynchronous indexed hits arrive after live topic results.
    return { ...best, group: matches[0].group, alternateIds: matches.map(item => item.id) }
  })
}
