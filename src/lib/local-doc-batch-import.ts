import type { LocalDocFormat } from '@/contracts/r23'
import {
  arrayBufferToBase64,
  isBinaryLocalDocument,
  maxLocalDocBytesForName,
} from '@/app/hooks/window-drop-input'

/**
 * R37 W4：受控本地文档批量导入队列。
 * - 单批最多 20 个文件，仅接受 5 种既有格式；
 * - 读取字节前先校验格式、扩展名与单文件大小上限；
 * - 严格顺序逐个导入（避免 PDF 独立解析进程并发峰值），随时可取消；
 * - 逐条如实给出结果（已导入 / 已更新 / 超限 / 扫描件 PDF / 不支持格式 / 失败 / 已取消）。
 */
export const LOCAL_DOC_BATCH_MAX_FILES = 20
export const LOCAL_DOC_BATCH_PAGE_SIZE = 50

export type LocalDocBatchStatus =
  | 'pending'
  | 'importing'
  | 'imported'
  | 'updated'
  | 'too_large'
  | 'scanned_pdf'
  | 'unsupported'
  | 'failed'
  | 'cancelled'

export interface LocalDocBatchEntry {
  id: string
  fileName: string
  byteSize: number
  format: LocalDocFormat | null
  status: LocalDocBatchStatus
  docId?: string
  title?: string
  /** `empty` 或主进程返回的真实失败原因。 */
  error?: string
}

export interface LocalDocBatchFileLike {
  name: string
  size: number
  arrayBuffer(): Promise<ArrayBuffer>
  text(): Promise<string>
}

export interface LocalDocBatchImportResultLike {
  ok: boolean
  doc?: {
    id: string
    title: string
    createdAt?: string
    updatedAt?: string
  }
  error?: string
}

export interface LocalDocBatchImporter {
  import(input: { fileName: string; content: string; encoding?: 'base64' }): Promise<LocalDocBatchImportResultLike>
}

export interface LocalDocBatchPlan<T extends LocalDocBatchFileLike = LocalDocBatchFileLike> {
  entries: LocalDocBatchEntry[]
  /** 与 `entries` 一一对应的已接收文件（超出单批上限的文件不计入）。 */
  files: T[]
  truncated: number
}

const SCANNED_PDF_HINT = /扫描图片版|scanned\s*pdf/i

export function detectBatchLocalDocFormat(fileName: string): LocalDocFormat | null {
  const name = String(fileName ?? '').trim()
  if (!name || /[/\\]/.test(name)) return null
  const lower = name.toLowerCase()
  if (/\.(md|markdown)$/.test(lower)) return 'md'
  if (/\.(html|htm)$/.test(lower)) return 'html'
  if (/\.txt$/.test(lower)) return 'txt'
  if (/\.pdf$/.test(lower)) return 'pdf'
  if (/\.eml$/.test(lower)) return 'eml'
  return null
}

export function isLocalDocBatchSuccess(status: LocalDocBatchStatus): boolean {
  return status === 'imported' || status === 'updated'
}

export function isScannedPdfErrorMessage(message: string | undefined): boolean {
  return typeof message === 'string' && SCANNED_PDF_HINT.test(message)
}

/**
 * 只依据文件名与 `size` 规划队列，不读取任何字节。
 * 非法格式 / 超限 / 空文件在入队时即定性，导入阶段不会为它们读盘。
 */
export function planLocalDocBatch<T extends LocalDocBatchFileLike>(
  files: readonly T[],
  maxFiles: number = LOCAL_DOC_BATCH_MAX_FILES,
): LocalDocBatchPlan<T> {
  const limit = Math.max(0, Math.floor(Number.isFinite(maxFiles) ? maxFiles : LOCAL_DOC_BATCH_MAX_FILES))
  const accepted = files.slice(0, limit)
  const truncated = Math.max(0, files.length - accepted.length)
  const entries = accepted.map((file, index): LocalDocBatchEntry => {
    const fileName = String(file?.name ?? '')
    const byteSize = Math.max(0, Number(file?.size) || 0)
    const format = detectBatchLocalDocFormat(fileName)
    const base = { id: `batch-${index + 1}`, fileName, byteSize, format }
    if (!format) return { ...base, status: 'unsupported' }
    if (byteSize > maxLocalDocBytesForName(fileName)) return { ...base, status: 'too_large' }
    if (byteSize === 0) return { ...base, status: 'failed', error: 'empty' }
    return { ...base, status: 'pending' }
  })
  return { entries, files: accepted, truncated }
}

type BatchPayloadOutcome =
  | { ok: true; input: { fileName: string; content: string; encoding?: 'base64' } }
  | { ok: false; reason: 'too_large' | 'empty' }

async function readBatchFilePayload<T extends LocalDocBatchFileLike>(
  file: T,
  format: LocalDocFormat,
): Promise<BatchPayloadOutcome> {
  const limit = maxLocalDocBytesForName(file.name)
  if (format === 'pdf' || format === 'eml' || isBinaryLocalDocument(file.name)) {
    const buffer = await file.arrayBuffer()
    if (buffer.byteLength === 0) return { ok: false, reason: 'empty' }
    if (buffer.byteLength > limit) return { ok: false, reason: 'too_large' }
    return {
      ok: true,
      input: { fileName: file.name, content: arrayBufferToBase64(buffer), encoding: 'base64' },
    }
  }
  const content = await file.text()
  // 非法字节序列解码后重新序列化可能膨胀，按真实 UTF-8 字节数复核上限。
  if (new TextEncoder().encode(content).byteLength > limit) return { ok: false, reason: 'too_large' }
  if (!content.trim()) return { ok: false, reason: 'empty' }
  return { ok: true, input: { fileName: file.name, content } }
}

function applyImportResult(entry: LocalDocBatchEntry, result: LocalDocBatchImportResultLike): void {
  if (result.ok && result.doc?.id) {
    entry.docId = result.doc.id
    entry.title = result.doc.title
    const createdAt = result.doc.createdAt
    const updatedAt = result.doc.updatedAt
    entry.status = createdAt && updatedAt && createdAt !== updatedAt ? 'updated' : 'imported'
    delete entry.error
    return
  }
  const message = typeof result.error === 'string' ? result.error : ''
  if (entry.format === 'pdf' && isScannedPdfErrorMessage(message)) {
    entry.status = 'scanned_pdf'
    entry.error = 'scanned_pdf'
    return
  }
  entry.status = 'failed'
  entry.error = message || 'failed'
}

export interface LocalDocBatchRunnerOptions<T extends LocalDocBatchFileLike> {
  files: readonly T[]
  maxFiles?: number
  onUpdate?: (entries: LocalDocBatchEntry[], truncated: number) => void
}

/**
 * 批量导入状态机：一次只跑一个队列，`run()` 内严格串行等待每个文件导入完成后再处理下一个。
 * `cancel()` 立即把尚未开始的条目记为「已取消」；正在导入的那一条仍会如实记录最终结果。
 */
export class LocalDocBatchRunner<T extends LocalDocBatchFileLike = LocalDocBatchFileLike> {
  readonly truncated: number
  private readonly entries: LocalDocBatchEntry[]
  private readonly acceptedFiles: T[]
  private readonly onUpdate?: (entries: LocalDocBatchEntry[], truncated: number) => void
  private cancelled = false
  private running = false

  constructor(options: LocalDocBatchRunnerOptions<T>) {
    const plan = planLocalDocBatch(options.files, options.maxFiles)
    this.entries = plan.entries
    this.acceptedFiles = plan.files
    this.truncated = plan.truncated
    this.onUpdate = options.onUpdate
  }

  get isRunning(): boolean {
    return this.running
  }

  get isCancelled(): boolean {
    return this.cancelled
  }

  getEntries(): LocalDocBatchEntry[] {
    return this.entries.map((entry) => ({ ...entry }))
  }

  cancel(): void {
    this.cancelled = true
    let changed = false
    for (const entry of this.entries) {
      if (entry.status === 'pending') {
        entry.status = 'cancelled'
        changed = true
      }
    }
    if (changed) this.emit()
  }

  private emit(): void {
    this.onUpdate?.(this.getEntries(), this.truncated)
  }

  async run(importer: LocalDocBatchImporter): Promise<LocalDocBatchEntry[]> {
    if (this.running) return this.getEntries()
    this.running = true
    this.emit()
    try {
      await this.processFrom(0, importer)
    } finally {
      this.running = false
      this.emit()
    }
    return this.getEntries()
  }

  /** 顺序处理：当前文件完全结束后才进入下一个（递归而非循环，语义严格串行）。 */
  private async processFrom(index: number, importer: LocalDocBatchImporter): Promise<void> {
    if (index >= this.entries.length) return
    const entry = this.entries[index]!
    if (entry.status === 'pending') {
      await this.processPending(index, entry, importer)
    }
    await this.processFrom(index + 1, importer)
  }

  private async processPending(index: number, entry: LocalDocBatchEntry, importer: LocalDocBatchImporter): Promise<void> {
    if (this.cancelled) {
      entry.status = 'cancelled'
      this.emit()
      return
    }
    const file = this.acceptedFiles[index]!
    entry.status = 'importing'
    this.emit()
    try {
      const payload = await readBatchFilePayload(file, entry.format ?? 'txt')
      if (payload.ok) {
        const result = await importer.import(payload.input)
        applyImportResult(entry, result)
      } else if (payload.reason === 'too_large') {
        entry.status = 'too_large'
      } else {
        entry.status = 'failed'
        entry.error = 'empty'
      }
    } catch (error) {
      entry.status = 'failed'
      entry.error = error instanceof Error && error.message ? error.message : 'failed'
    }
    this.emit()
  }
}
