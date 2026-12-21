import type { LocalImportedDoc, R23Bridge } from '@/contracts/r23'
import { assertSafePublicUrl } from '@/core/url-safety'

export const MAX_DROPPED_DOCUMENT_BYTES = 5 * 1024 * 1024
const MAX_DROPPED_URL_CHARS = 2048
const SUPPORTED_DOCUMENT = /\.(md|markdown|html|htm|txt)$/i

export type DropIssue =
  | 'singleDocument' | 'unsupportedDocument' | 'emptyDocument' | 'documentTooLarge'
  | 'invalidLink' | 'documentUnavailable' | 'documentFailed' | 'documentOpenFailed'

export type WindowDropInput =
  | { kind: 'ignored' }
  | { kind: 'problem'; issue: DropIssue }
  | { kind: 'document'; file: File }
  | { kind: 'link'; url: string }

type DropData = { types: readonly string[]; files: ArrayLike<File>; getData(format: string): string }
type LocalDocuments = Pick<R23Bridge['localDocs'], 'import' | 'get'>

export function hasDropCueType(types: readonly string[]): boolean {
  return types.includes('Files') || types.includes('text/uri-list')
}

export function isPotentialWindowDrop(types: readonly string[]): boolean {
  return hasDropCueType(types) || types.includes('text/plain')
}

function readPublicDropLink(raw: string): string | null {
  if (raw.length > MAX_DROPPED_URL_CHARS || !/^https?:\/\//i.test(raw) || /[\s\\\u0000-\u001f\u007f]/.test(raw)) return null
  try {
    const url = assertSafePublicUrl(raw)
    if (!url.hostname.includes('.') || url.hostname.endsWith('.')) return null
    if ((url.protocol === 'http:' && url.port === '443') || (url.protocol === 'https:' && url.port === '80')) return null
    return url.href
  } catch {
    return null
  }
}

function documentIssue(file: File): DropIssue | undefined {
  if (!SUPPORTED_DOCUMENT.test(file.name) || /[/\\]/.test(file.name)) return 'unsupportedDocument'
  if (file.size > MAX_DROPPED_DOCUMENT_BYTES) return 'documentTooLarge'
  if (file.size === 0) return 'emptyDocument'
  return undefined
}

/** Read DataTransfer synchronously while the explicit drag/drop grants access. No path reads or requests. */
export function classifyWindowDrop(data: DropData): WindowDropInput {
  if (data.files.length > 1) return { kind: 'problem', issue: 'singleDocument' }
  const file = data.files[0]
  if (file) {
    const issue = documentIssue(file)
    return issue ? { kind: 'problem', issue } : { kind: 'document', file }
  }
  if (data.types.includes('Files')) return { kind: 'problem', issue: 'unsupportedDocument' }
  const urls = data.getData('text/uri-list').split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))
  if (urls.length > 1) return { kind: 'problem', issue: 'invalidLink' }
  const raw = urls[0] ?? data.getData('text/plain').trim()
  if (!raw) return { kind: 'ignored' }
  const url = readPublicDropLink(raw)
  return url ? { kind: 'link', url } : { kind: 'problem', issue: 'invalidLink' }
}

export async function parseDroppedDocument(
  file: File,
  localDocs?: LocalDocuments,
): Promise<{ ok: true; document: LocalImportedDoc } | { ok: false; issue: DropIssue }> {
  const issue = documentIssue(file)
  if (issue) return { ok: false, issue }
  if (!localDocs) return { ok: false, issue: 'documentUnavailable' }
  let imported = false
  try {
    const content = await file.text()
    // Invalid byte sequences can expand when decoded and serialized as UTF-8.
    if (new TextEncoder().encode(content).byteLength > MAX_DROPPED_DOCUMENT_BYTES) {
      return { ok: false, issue: 'documentTooLarge' }
    }
    if (!content.trim()) return { ok: false, issue: 'emptyDocument' }
    const result = await localDocs.import({ fileName: file.name, content })
    if (!result.ok || !result.doc?.id) return { ok: false, issue: 'documentFailed' }
    imported = true
    const document = await localDocs.get(result.doc.id)
    return document?.id === result.doc.id
      ? { ok: true, document }
      : { ok: false, issue: 'documentOpenFailed' }
  } catch {
    return { ok: false, issue: imported ? 'documentOpenFailed' : 'documentFailed' }
  }
}
