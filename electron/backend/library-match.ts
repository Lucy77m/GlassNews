import { libraryLiteralPattern as literalPattern, type LibraryField, type LibraryMatch } from '../../src/contracts/library-match'
import { findLibraryNames, namesFor } from './library-names'

export { findLibraryNames }
export type TextField = [LibraryField, string]

interface LocatedMatch extends LibraryMatch { offset: number }

interface LibraryTerm {
  query: string
  direct: RegExp
  alias?: RegExp
}

export function compileLibraryTerms(tokens: string[], aliases: boolean): LibraryTerm[] {
  const result: LibraryTerm[] = []
  const seen = new Set<string>()
  for (let i = 0; i < tokens.length; i++) {
    let query = tokens[i]!.trim()
    if (!query) continue
    // Coalesce a multi-word name only when the dictionary recognizes the
    // complete phrase. Unknown words remain independent search conditions.
    if (aliases) {
      for (let end = Math.min(i + 6, tokens.length); end > i + 1; end--) {
        const phrase = tokens.slice(i, end).join(' ')
        if (namesFor(phrase)) {
          query = phrase
          i = end - 1
          break
        }
      }
    }
    const lower = query.toLowerCase()
    const group = aliases ? namesFor(query) : undefined
    const key = group?.[0]?.toLowerCase() ?? lower
    if (seen.has(key)) continue
    seen.add(key)
    const alternatives = group?.filter((name) => name.toLowerCase() !== lower)
    const directSource = [query].map(literalPattern).join('|')
    const aliasSource = alternatives?.length ? alternatives.map(literalPattern).join('|') : ''
    result.push({
      query,
      direct: new RegExp(directSource, 'iu'),
      ...(aliasSource ? { alias: new RegExp(aliasSource, 'iu') } : {}),
    })
  }
  return result
}

function findMatch(fields: TextField[], query: string, pattern: RegExp, viaAlias: boolean): LocatedMatch | undefined {
  for (const [field, text] of fields) {
    if (!text) continue
    const found = pattern.exec(text)
    if (found) return { field, query, term: found[0], viaAlias, offset: found.index }
  }
}

export function matchLibraryFields(
  terms: LibraryTerm[],
  fields: TextField[],
  requireAll: boolean,
): LocatedMatch[] {
  const matches: LocatedMatch[] = []
  for (const { query, direct, alias } of terms) {
    const found = findMatch(fields, query, direct, false) ?? (alias && findMatch(fields, query, alias, true))
    if (found) matches.push(found)
    else if (requireAll) return []
  }
  return matches
}
