import { libraryLiteralPattern, type LibraryField, type LibraryKind, type LibraryMatch } from '@/contracts/library-match'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'

export const LIBRARY_KIND_LABELS: Record<LibraryKind, I18nKey> = {
  highlight: 'r36.kind.highlight',
  local_doc: 'r23.kind.localDoc',
  dossier: 'r23.kind.dossier',
  saved: 'r36.kind.saved',
}

const FIELDS: Record<LibraryField, I18nKey> = {
  title: 'r36.field.title', body: 'r36.field.body', author: 'r36.field.author',
  filename: 'r36.field.filename', quote: 'r36.field.quote', note: 'r36.field.note',
  tag: 'r36.field.tag', excerpt: 'r36.field.excerpt', draft: 'r36.field.draft',
}

/** Keep the original text as React text nodes even when a note contains markup. */
export function MatchText({ text, matches }: { text: string; matches: LibraryMatch[] }) {
  const terms = Array.from(new Set(matches.map(({ term }) => term).filter(Boolean)))
  if (!terms.length) return <>{text}</>
  const pattern = terms.sort((a, b) => b.length - a.length).map(libraryLiteralPattern).join('|')
  const parts: React.ReactNode[] = []
  let cursor = 0
  for (const { index, 0: term } of text.matchAll(new RegExp(pattern, 'giu'))) {
    if (cursor < index) parts.push(text.slice(cursor, index))
    cursor = index + term.length
    parts.push(<mark key={index} className="gn-library-mark">{term}</mark>)
  }
  return <>{parts}{text.slice(cursor)}</>
}

export function LibraryMatchLabel({ matches, kind }: { matches: LibraryMatch[]; kind?: LibraryKind }) {
  const { t } = useI18n()
  const fields = Array.from(new Set(matches.map(({ field }) => field)))
  const aliases = matches.filter((match) => match.viaAlias).map(({ query, term }) => `${query} → ${term}`)
  return (
    <span className="gn-library-match-label gn-meta">
      <span>{[...(kind ? [t(LIBRARY_KIND_LABELS[kind])] : []), ...fields.map((field) => t(FIELDS[field]))].join(' · ')}</span>
      {aliases.length > 0 && (
        <span data-library-alias="">
          <span className="sr-only">{t('r36.search.alias')} </span>
          {aliases.join(' · ')}
        </span>
      )}
    </span>
  )
}
