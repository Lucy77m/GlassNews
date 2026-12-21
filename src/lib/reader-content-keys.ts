import type { ArticleBlock } from '@/contracts/backend'

/** Equal items share an identity; count only equal occurrences, not unrelated positions. */
export function withContentKeys<T>(items: readonly T[], identify: (item: T) => string) {
  const occurrences = new Map<string, number>()
  return items.map((item) => {
    const identity = identify(item)
    const count = (occurrences.get(identity) ?? 0) + 1
    occurrences.set(identity, count)
    return { item, key: `${count}:${identity}` }
  })
}

export function articleBlockIdentity(block: ArticleBlock): string {
  if (block.type === 'list') return JSON.stringify([block.type, block.ordered, block.items])
  if (block.type === 'image') return JSON.stringify([block.type, block.originalUrl])
  if (block.type === 'heading') return JSON.stringify([block.type, block.level, block.text])
  return JSON.stringify([block.type, block.text])
}
