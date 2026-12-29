/** Only the actual matched text and its origin cross the desktop bridge. */
export type LibraryField = 'title' | 'body' | 'author' | 'filename' | 'quote' | 'note' | 'tag' | 'excerpt' | 'draft'
export type LibraryKind = 'highlight' | 'local_doc' | 'dossier' | 'saved'

export interface LibraryMatch {
  field: LibraryField
  query: string
  term: string
  viaAlias: boolean
}
