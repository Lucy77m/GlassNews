import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const DIR = 'pdf-cmaps'

/** pdf.js 预定义 CMap 目录（安装版在 resources/，开发与测试在仓库 resources/ 下）；找不到时返回 undefined。 */
export function resolvePdfCMapDir(): string | undefined {
  const here = import.meta.dirname
  const candidates = [
    ...(process.resourcesPath ? [join(process.resourcesPath, DIR)] : []),
    join(here, '..', '..', 'resources', DIR),
    join(here, '..', '..', '..', 'resources', DIR),
  ]
  return candidates.find((dir) => existsSync(join(dir, 'GBK-EUC-H.bcmap')))
}

/**
 * pdf.js 在 Electron 的 utility 进程里会误判为浏览器，改用 fetch 读取本地路径而失败，
 * 所以这里直接从随附目录读文件。只提供文本提取需要的 CMap。
 */
export function pdfCMapOptions(dir: string) {
  return {
    cMapUrl: dir.replaceAll('\\', '/') + '/',
    cMapPacked: true,
    useWorkerFetch: false,
    BinaryDataFactory: class {
      async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
        if (kind !== 'cMapUrl' || !/^[\w-]+\.bcmap$/.test(filename)) throw new Error(`Not provided: ${kind}`)
        return new Uint8Array(await readFile(join(dir, filename)))
      }
    },
  }
}
