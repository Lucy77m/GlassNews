import type { LocalImportedDoc, R23Bridge } from '@/contracts/r23'
import { assertSafePublicUrl } from '@/core/url-safety'

export const MAX_DROPPED_DOCUMENT_BYTES = 5 * 1024 * 1024
export const MAX_DROPPED_PDF_BYTES = 20 * 1024 * 1024
const MAX_DROPPED_URL_CHARS = 2048
const SUPPORTED_DOCUMENT = /\.(md|markdown|html|htm|txt|pdf|eml)$/i
const BINARY_DOCUMENT = /\.(pdf|eml)$/i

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

export function isBinaryLocalDocument(fileName: string): boolean {
  return BINARY_DOCUMENT.test(fileName)
}

export function maxLocalDocBytesForName(fileName: string): number {
  return /\.pdf$/i.test(fileName) ? MAX_DROPPED_PDF_BYTES : MAX_DROPPED_DOCUMENT_BYTES
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  const chunkSize = 0x8000
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize))
    parts.push(String.fromCharCode(...slice))
  }
  return btoa(parts.join(''))
}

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
  if (file.size > maxLocalDocBytesForName(file.name)) return 'documentTooLarge'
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
): Promise<{ ok: true; document: LocalImportedDoc } | { ok: false; issue: DropIssue; error?: string }> {
  const issue = documentIssue(file)
  if (issue) return { ok: false, issue }
  if (!localDocs) return { ok: false, issue: 'documentUnavailable' }
  let imported = false
  try {
    let result: Awaited<ReturnType<LocalDocuments['import']>>
    if (isBinaryLocalDocument(file.name)) {
      const buffer = await file.arrayBuffer()
      if (buffer.byteLength === 0) return { ok: false, issue: 'emptyDocument' }
      if (buffer.byteLength > maxLocalDocBytesForName(file.name)) {
        return { ok: false, issue: 'documentTooLarge' }
      }
      result = await localDocs.import({
        fileName: file.name,
        content: arrayBufferToBase64(buffer),
        encoding: 'base64',
      })
    } else {
      const content = await file.text()
      // Invalid byte sequences can expand when decoded and serialized as UTF-8.
      if (new TextEncoder().encode(content).byteLength > MAX_DROPPED_DOCUMENT_BYTES) {
        return { ok: false, issue: 'documentTooLarge' }
      }
      if (!content.trim()) return { ok: false, issue: 'emptyDocument' }
      result = await localDocs.import({ fileName: file.name, content })
    }
    if (!result.ok || !result.doc?.id) {
      return { ok: false, issue: 'documentFailed', ...(result.error ? { error: result.error } : {}) }
    }
    imported = true
    const document = await localDocs.get(result.doc.id)
    return document?.id === result.doc.id
      ? { ok: true, document }
      : { ok: false, issue: 'documentOpenFailed' }
  } catch {
    return { ok: false, issue: imported ? 'documentOpenFailed' : 'documentFailed' }
  }
}
