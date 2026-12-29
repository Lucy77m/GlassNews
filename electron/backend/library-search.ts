import type { DatabaseSync } from 'node:sqlite'
import type { LibraryKind, LibraryMatch } from '../../src/contracts/library-match'
import { libraryFilter, type LibraryFilters } from './library-filters'
import { compileLibraryTerms, matchLibraryFields, type TextField } from './library-match'
import { libraryRecords, type LibraryMode, type LibraryRecord } from './library-records'

export interface LibrarySearchOptions extends LibraryFilters {
  tokens: string[]
  mode: LibraryMode
  aliases?: boolean
  kind?: LibraryKind
  limit: number
}

export interface LibraryHit extends Omit<LibraryRecord, 'fields' | 'normalizedUrl'> {
  matches: LibraryMatch[]
  snippet: string
  score: number
}

type Matches = ReturnType<typeof matchLibraryFields>
const compare = (a: LibraryHit, b: LibraryHit) => b.score - a.score ||
  b.updatedAt.localeCompare(a.updatedAt) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id)

/** Clip around the literal hit, even if a retained PDF only mentions it near the end. */
function excerpt(fields: TextField[], matches: Matches): string {
  const anchor = matches.find((match) => match.field === 'body') ??
    matches.find((match) => match.field !== 'title') ?? matches[0]
  const source = fields.find(([field]) => field === anchor?.field)?.[1] ?? fields.find(([, text]) => text)?.[1] ?? ''
  const start = Math.max(0, (anchor?.offset ?? 0) - 42)
  const end = Math.min(source.length, start + 180)
  const part = source.slice(start, end).replace(/\s+/g, ' ').trim()
  return (start ? '…' : '') + part + (end < source.length ? '…' : '')
}

// Rank by number of distinct conditions, then literal matches. A note can
// break ties but cannot outrank another literal match. Never count synonyms.
function rank(matches: Matches) {
  let score = matches.length * 100
  for (const match of matches) if (!match.viaAlias) score += 2
  if (matches.some((match) => match.field === 'note' || match.field === 'title')) score++
  return score
}

function keepBest(list: LibraryHit[], hit: LibraryHit, limit: number) {
  if (list.length === limit && compare(hit, list[limit - 1]!) >= 0) return
  const index = list.findIndex((other) => compare(hit, other) < 0)
  if (index === -1) list.push(hit)
  else list.splice(index, 0, hit)
  if (list.length > limit) list.pop()
}

/** At equal coverage and literal strength, include each available kind
 * before filling the remaining citation slots from the same source type. */
function diversify(hits: LibraryHit[]): LibraryHit[] {
  const first = new Set<string>()
  const preferred = new Set<LibraryHit>()
  for (const hit of hits) {
    const key = Math.floor(hit.score / 2) + ':' + hit.kind
    if (!first.has(key)) preferred.add(hit)
    first.add(key)
  }
  return hits.sort((a, b) =>
    Math.floor(b.score / 2) - Math.floor(a.score / 2) ||
    Number(preferred.has(b)) - Number(preferred.has(a)) || compare(a, b))
}

/** Read the four personal collections directly. No index bootstrap, writes
 * or global fallback. Only a bounded page survives each collection scan. */
function* scanLibrary(db: DatabaseSync, options: LibrarySearchOptions, sliceMs = Infinity) {
  const { mode, kind, tokens } = options
  const limit = Number.isFinite(options.limit) ? Math.max(1, Math.min(60, Math.floor(options.limit))) : 24
  const terms = compileLibraryTerms(tokens, options.aliases !== false)
  const include = libraryFilter(db, options)
  const pages = new Map<LibraryKind, LibraryHit[]>()
  let total = 0
  let matched = 0
  if (!terms.length && !Object.keys(options.operators ?? {}).length) return { hits: [], total, matched }
  let deadline = performance.now() + sliceMs
  for (const record of libraryRecords(db, mode, kind)) {
    if (sliceMs !== Infinity && performance.now() >= deadline) {
      yield
      deadline = performance.now() + sliceMs
    }
    total++
    const { fields, normalizedUrl: _normalized, ...info } = record
    const searchable = mode !== 'search' && (info.kind === 'highlight' || info.kind === 'local_doc')
      ? fields.filter(([field]) => field !== 'tag' && field !== 'filename')
      : fields
    const matches = matchLibraryFields(terms, searchable, mode === 'search')
    if (terms.length && !matches.length) continue
    if (!include(record)) continue
    matched++
    const page = pages.get(info.kind) ?? []
    keepBest(page, {
      ...info,
      matches: matches.map(({ offset: _offset, ...match }) => match),
      snippet: excerpt(fields, matches),
      score: rank(matches),
    }, limit)
    pages.set(info.kind, page)
  }
  const sorted = [...pages.values()].flat().sort(compare)
  const hits = (mode === 'search' ? sorted : diversify(sorted)).slice(0, limit)
  return { hits, total, matched }
}

/** Synchronous interface for in-process callers and parity tests. */
export function searchLibrary(db: DatabaseSync, options: LibrarySearchOptions) {
  const scan = scanLibrary(db, options)
  let step = scan.next()
  while (!step.done) step = scan.next()
  return step.value
}

export type LibraryPage = ReturnType<typeof searchLibrary>

/** Desktop input must stay responsive even for large retained documents. */
export async function searchLibraryInSlices(
  db: DatabaseSync,
  options: LibrarySearchOptions,
  cancelled: () => boolean,
): Promise<LibraryPage> {
  const scan = scanLibrary(db, options, 6)
  while (!cancelled()) {
    const step = scan.next()
    if (step.done) return step.value
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
  throw new Error('Library search cancelled')
}
