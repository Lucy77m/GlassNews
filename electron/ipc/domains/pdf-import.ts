import { join } from 'node:path'
import { app, utilityProcess, type WebContents } from 'electron'
import type { ParseDocOutcome } from '../../backend/local-doc-parsers'
import { resolvePdfCMapDir } from '../../backend/pdf-cmaps'
import { parsePdfInProcess } from '../../backend/pdf-process'

/** 在独立进程解析 PDF；发起导入的页面被关闭或重新加载时取消。 */
export async function parsePdfIsolated(buffer: Buffer, sender: WebContents): Promise<ParseDocOutcome> {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  sender.once('destroyed', cancel)
  sender.once('did-navigate', cancel)
  try {
    return await parsePdfInProcess(buffer, {
      fork: () => utilityProcess.fork(join(app.getAppPath(), 'out', 'main', 'pdf-worker.js'), [], {
        serviceName: 'GlassNews PDF', stdio: 'ignore',
      }),
      cMapDir: resolvePdfCMapDir(),
      signal: controller.signal,
    })
  } finally {
    sender.off('destroyed', cancel)
    sender.off('did-navigate', cancel)
  }
}
