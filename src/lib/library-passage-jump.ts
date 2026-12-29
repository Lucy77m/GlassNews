import type { LibraryMatch } from '@/contracts/library-match'

export interface LocalDocPassageTarget {
  docId: string
  findTerm?: string
  requestId: number
}

export interface ReaderFindIntent {
  query: string
  requestId: number
  matchBoundary?: boolean
}

/**
 * Only actual body hits may trigger in-document find.
 * Title, author, filename, tag, quote, note, excerpt, and draft hits never pretend to be body hits.
 * Among body hits, prefer a literal original-term hit over an alias hit, and always pass the
 * spelling that actually appears in the document body (`match.term`).
 */
export function selectBodyFindTerm(matches?: readonly LibraryMatch[]): string | undefined {
  if (!matches?.length) return undefined
  const bodyMatches = matches.filter((match) => match.field === 'body' && match.term.trim().length > 0)
  if (!bodyMatches.length) return undefined
  const preferred = bodyMatches.find((match) => !match.viaAlias) ?? bodyMatches[0]
  return preferred?.term.trim() || undefined
}

export function passageTargetToFindIntent(
  target?: LocalDocPassageTarget | null,
): ReaderFindIntent | null {
  const query = target?.findTerm?.trim()
  if (!target || !query) return null
  return {
    query,
    requestId: target.requestId,
    matchBoundary: true,
  }
}
