import type { ArticleBlock } from '../../src/contracts/backend'
import { registerExportWindow } from './export-window-registry'
import {
  buildSingleArticleHtml,
  buildSingleArticleMarkdown,
  sanitizeSingleArticleExportBlocks,
  type SingleArticleExportInput,
} from '../../src/lib/single-article-export'

export {
  buildSingleArticleHtml,
  buildSingleArticleMarkdown,
  sanitizeSingleArticleExportBlocks,
  escapeSingleArticleHtml,
} from '../../src/lib/single-article-export'
export type { SingleArticleExportInput } from '../../src/lib/single-article-export'

export interface SingleArticlePdfWindowLike {
  loadURL: (url: string) => Promise<void>
  webContents: {
    printToPDF: (options: Record<string, unknown>) => Promise<Uint8Array | Buffer>
  }
  destroy: () => void
}

export interface SingleArticlePdfDeps {
  createWindow?: () => Promise<SingleArticlePdfWindowLike>
  writeFile?: (filePath: string, data: Uint8Array) => void
}

export interface SingleArticlePdfResult {
  ok: boolean
  filePath?: string
  bytes?: number
  error?: string
}

/**
 * 单篇纯净离屏无 JS 沙箱 PDF：零脚本、零事件属性、100% 转义的纯净 HTML，
 * 在 `sandbox: true` + `javascript: false` + `nodeIntegration: false` +
 * `contextIsolation: true` + `webSecurity: true` + `offscreen: true` 窗口内打印。
 */
export async function exportSingleArticlePdf(
  input: SingleArticleExportInput,
  deps: SingleArticlePdfDeps = {},
): Promise<SingleArticlePdfResult> {
  const filePath = String(input?.filePath ?? '').trim()
  if (!filePath) return { ok: false, error: 'missing_export_path' }
  const safeInput: SingleArticleExportInput = {
    title: String(input?.title ?? '').trim().slice(0, 300),
    subtitle: typeof input?.subtitle === 'string' ? input.subtitle.trim().slice(0, 400) : undefined,
    blocks: sanitizeSingleArticleExportBlocks(input?.blocks),
    sourceUrl: typeof input?.sourceUrl === 'string' ? input.sourceUrl.trim().slice(0, 2048) : undefined,
    exportedAt: typeof input?.exportedAt === 'string' ? input.exportedAt.trim().slice(0, 64) : undefined,
  }
  const html = buildSingleArticleHtml(safeInput)
  let win: SingleArticlePdfWindowLike | null = null
  let unregisterExportWindow: (() => void) | null = null
  try {
    if (deps.createWindow) {
      win = await deps.createWindow()
    } else {
      const electron = await import('electron')
      const BrowserWindowCtor = electron.BrowserWindow
      if (!BrowserWindowCtor) return { ok: false, error: 'pdf_export_unavailable' }
      win = new BrowserWindowCtor({
        show: false,
        width: 900,
        height: 1200,
        webPreferences: {
          sandbox: true,
          javascript: false,
          nodeIntegration: false,
          contextIsolation: true,
          webSecurity: true,
          offscreen: true,
        },
      }) as unknown as SingleArticlePdfWindowLike
    }
    unregisterExportWindow = registerExportWindow(win)
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { marginType: 'default' },
      preferCSSPageSize: true,
    })
    const buffer = Buffer.isBuffer(pdf) ? pdf : Buffer.from(pdf)
    if (deps.writeFile) {
      deps.writeFile(filePath, buffer)
    } else {
      const { mkdirSync, writeFileSync } = await import('node:fs')
      const { dirname } = await import('node:path')
      const dir = dirname(filePath)
      mkdirSync(dir, { recursive: true })
      writeFileSync(filePath, buffer)
    }
    return { ok: true, filePath, bytes: buffer.length }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  } finally {
    unregisterExportWindow?.()
    try {
      win?.destroy()
    } catch {
      // ignore destroy failure
    }
  }
}

export function normalizeSingleArticlePdfInput(raw: unknown): {
  title: string
  subtitle?: string
  blocks: ArticleBlock[]
  sourceUrl?: string
  filePath?: string
} {
  const rec = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {}
  return {
    title: String(rec.title ?? '').trim().slice(0, 300),
    ...(typeof rec.subtitle === 'string' && rec.subtitle.trim()
      ? { subtitle: rec.subtitle.trim().slice(0, 400) }
      : {}),
    blocks: sanitizeSingleArticleExportBlocks(rec.blocks),
    ...(typeof rec.sourceUrl === 'string' && rec.sourceUrl.trim()
      ? { sourceUrl: rec.sourceUrl.trim().slice(0, 2048) }
      : {}),
    ...(typeof rec.filePath === 'string' && rec.filePath.trim()
      ? { filePath: rec.filePath.trim().slice(0, 1024) }
      : {}),
  }
}
