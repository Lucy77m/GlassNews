import { parsePdfDocument, type ParseDocOutcome } from './backend/local-doc-parsers'

/** PDF 解析子进程：收到一份字节流，解析后回传一次结果，由父进程结束。 */
process.parentPort.once('message', ({ data }: { data: { bytes: Uint8Array; cMapDir?: string } }) => {
  void parsePdfDocument(Buffer.from(data.bytes), { cMapDir: data.cMapDir })
    .catch((): ParseDocOutcome => ({ ok: false, error: 'PDF 解析失败，请确认文件完整未损坏' }))
    .then((outcome) => process.parentPort.postMessage(outcome))
})
