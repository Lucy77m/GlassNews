/** Only the actual matched text and its origin cross the desktop bridge. */
export type LibraryField = 'title' | 'body' | 'author' | 'filename' | 'quote' | 'note' | 'tag' | 'excerpt' | 'draft'
export const LIBRARY_KINDS = ['highlight', 'local_doc', 'dossier', 'saved'] as const
export type LibraryKind = typeof LIBRARY_KINDS[number]

export interface LibraryFiltersInput {
  includeAliases?: boolean
  libraryKind?: LibraryKind
}

export function asLibraryKind(value: unknown): LibraryKind | undefined {
  return LIBRARY_KINDS.find((item) => item === value)
}

export interface LibraryMatch {
  field: LibraryField
  query: string
  term: string
  viaAlias: boolean
}

/** Keep word boundaries identical for retrieval, marking and passage navigation. */
export function libraryLiteralPattern(text: string) {
  const pattern = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const start = /^[a-z0-9_]/i.test(text) ? '\\b' : ''
  const end = /[a-z0-9_]$/i.test(text) ? '\\b' : ''
  return start + pattern + end
}
