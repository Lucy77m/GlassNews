import type { ParseDocOutcome } from './local-doc-parsers'

export const PDF_PARSE_TIMEOUT_MS = 60_000
export const PDF_TIMEOUT_ERROR = 'PDF 解析超过 60 秒，已停止；可拆分后重新导入'
export const PDF_CRASH_ERROR = 'PDF 解析进程意外退出，未写入任何内容'
export const PDF_CANCELLED_ERROR = 'PDF 导入已取消'

/** 只取 Electron UtilityProcess 用到的部分，便于在单测中替换。 */
export interface PdfParseChild {
  postMessage(message: unknown): void
  kill(): boolean
  on(event: 'message', listener: (outcome: ParseDocOutcome) => void): unknown
  on(event: 'exit', listener: (code: number) => void): unknown
}

export interface PdfProcessOptions {
  fork: () => PdfParseChild
  cMapDir?: string
  signal?: AbortSignal
  timeoutMs?: number
}

/** 每份 PDF 用一个一次性子进程解析；结果、超时、取消、崩溃四者只取最先发生的一个，并确保子进程结束。 */
export function parsePdfInProcess(buffer: Buffer, options: PdfProcessOptions): Promise<ParseDocOutcome> {
  const { fork, cMapDir, signal, timeoutMs = PDF_PARSE_TIMEOUT_MS } = options
  if (signal?.aborted) return Promise.resolve({ ok: false, error: PDF_CANCELLED_ERROR })
  return new Promise((resolve) => {
    let child: PdfParseChild
    try {
      child = fork()
    } catch {
      resolve({ ok: false, error: PDF_CRASH_ERROR })
      return
    }
    let settled = false
    const finish = (outcome: ParseDocOutcome) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      child.kill()
      resolve(outcome)
    }
    const cancel = () => finish({ ok: false, error: PDF_CANCELLED_ERROR })
    const timer = setTimeout(() => finish({ ok: false, error: PDF_TIMEOUT_ERROR }), timeoutMs)
    signal?.addEventListener('abort', cancel, { once: true })
    child.on('message', finish)
    child.on('exit', () => finish({ ok: false, error: PDF_CRASH_ERROR }))
    try {
      child.postMessage({ bytes: new Uint8Array(buffer), cMapDir })
    } catch {
      finish({ ok: false, error: PDF_CRASH_ERROR })
    }
  })
}
