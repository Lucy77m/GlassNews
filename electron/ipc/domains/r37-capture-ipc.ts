import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app, clipboard, ipcMain, shell } from 'electron'
import {
  CLIPPER_BRIDGE_DEFAULT_PORT,
  CLIPPER_BRIDGE_HOST,
  sanitizeClipperBridgePort,
  type ClipIncomingPayload,
  type ClipperBridgeActionResult,
  type ClipperBridgeConfigureInput,
  type ClipperBridgeSettings,
  type ClipperBridgeStatus,
  type ClipperBridgeTokenResult,
  type LocalDocFormat,
  type LocalDocsPageQuery,
} from '../../../src/contracts/r37'
import { getDatabase } from '../../backend/database'
import { queryLocalDocsPage } from '../../backend/local-doc-importer'
import { ClipperBridgeServer } from '../../clipper-bridge'
import { registerShutdownTask } from '../../shutdown'
import {
  ensureClipperBridgeToken,
  readClipperBridgeToken,
  readStoredSettings,
  rotateClipperBridgeToken,
  writeStoredSettings,
} from '../../settings-service'
import type { MainIpcContext } from '../types'

const LOCAL_DOC_FORMATS: readonly LocalDocFormat[] = ['md', 'html', 'txt', 'pdf', 'eml']

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function readClipperBridgeSettings(): ClipperBridgeSettings {
  const desktop = asRecord(asRecord(readStoredSettings()).desktop)
  const raw = asRecord(desktop.clipperBridge)
  return {
    enabled: raw.enabled === true,
    port: sanitizeClipperBridgePort(raw.port, CLIPPER_BRIDGE_DEFAULT_PORT),
  }
}

export function parseLocalDocsPageQuery(raw: unknown): LocalDocsPageQuery {
  const rec = asRecord(raw)
  const query: LocalDocsPageQuery = {}
  if (typeof rec.query === 'string' && rec.query.trim()) {
    query.query = rec.query.trim().slice(0, 200)
  }
  const formatRaw = typeof rec.format === 'string' ? rec.format : 'all'
  query.format = (LOCAL_DOC_FORMATS as readonly string[]).includes(formatRaw)
    ? (formatRaw as LocalDocFormat)
    : 'all'
  const limit = Number(rec.limit)
  if (Number.isFinite(limit)) query.limit = limit
  const offset = Number(rec.offset)
  if (Number.isFinite(offset)) query.offset = offset
  return query
}

function resolveExtensionDir(): string | null {
  const candidates = [
    join(app.getAppPath(), 'out', 'extensions'),
    join(process.cwd(), 'out', 'extensions'),
    join(app.getAppPath(), 'extensions', 'glassnews-clipper'),
    join(process.cwd(), 'extensions', 'glassnews-clipper'),
  ]
  return candidates.find((candidate) => existsSync(candidate)) ?? null
}

/**
 * R37 受控 IPC 域：仅注册 `r37:clipper-bridge` 与 `r37:local-docs-query` 两条通道，
 * 由 registerTrustedIpc 统一校验调用方；回环桥默认关闭，口令明文只留主进程。
 */
export function registerR37CaptureIpc(ctx: MainIpcContext): void {
  let server: ClipperBridgeServer | null = null
  let lastError: string | null = null
  let queue: Promise<unknown> = Promise.resolve()

  const enqueue = <T,>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task)
    queue = run.then(() => undefined, () => undefined)
    return run
  }

  const getServer = (): ClipperBridgeServer => {
    if (server) return server
    server = new ClipperBridgeServer({
      getToken: () => readClipperBridgeToken(),
      onClip: (clip) => deliverClip(clip),
      onError: () => {
        // 内部异常只留在主进程，不向回环对端回显细节。
      },
    })
    return server
  }

  const deliverClip = (clip: ClipIncomingPayload): void => {
    if (ctx.isQuitting) return
    try {
      ctx.showAndFocusMainWindow()
    } catch {
      // 聚焦失败不影响已入队剪藏，渲染进程可经 consume-pending 取走。
    }
    try {
      const win = ctx.mainWindow
      if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
        win.webContents.send('r37:clip-incoming', clip)
      }
    } catch {
      // 窗口尚未就绪时保留在待确认队列。
    }
  }

  const applyBridge = async (enabled: boolean, port: number): Promise<void> => {
    const current = getServer()
    if (!enabled) {
      lastError = null
      await current.close()
      return
    }
    lastError = null
    if (current.isRunning() && current.getPort() === port) return
    if (current.isRunning()) await current.close()
    const started = await current.start(port)
    if (!started.ok) {
      lastError = started.error ?? 'start_failed'
    }
  }

  const status = (): ClipperBridgeStatus => {
    const settings = readClipperBridgeSettings()
    const running = Boolean(server?.isRunning())
    const port = running && server ? server.getPort() : settings.port
    let tokenConfigured = false
    try {
      tokenConfigured = Boolean(readClipperBridgeToken())
    } catch {
      tokenConfigured = false
    }
    return {
      enabled: settings.enabled,
      running,
      host: CLIPPER_BRIDGE_HOST,
      port,
      url: running ? `http://${CLIPPER_BRIDGE_HOST}:${port}` : null,
      tokenConfigured,
      pendingCount: server?.pendingCount() ?? 0,
      ...(lastError ? { lastError } : {}),
    }
  }

  ipcMain.handle(
    'r37:clipper-bridge',
    async (_event, raw: unknown): Promise<ClipperBridgeStatus | ClipIncomingPayload[] | ClipperBridgeTokenResult | ClipperBridgeActionResult | null> => {
      const rec = asRecord(raw)
      const action = typeof rec.action === 'string' ? rec.action : ''
      if (action === 'status') return status()
      if (action === 'consume-pending') return server ? server.consumePending() : []
      if (action === 'rotate-token') {
        const rotated = rotateClipperBridgeToken()
        if (!rotated.ok) {
          return { ok: false, tokenConfigured: Boolean(readClipperBridgeToken()), error: rotated.error }
        }
        return { ok: true, tokenConfigured: true, generated: true }
      }
      if (action === 'copy-token') {
        const ensured = ensureClipperBridgeToken()
        if (!ensured.ok) {
          return { ok: false, tokenConfigured: Boolean(readClipperBridgeToken()), error: ensured.error }
        }
        try {
          clipboard.writeText(ensured.token)
        } catch {
          return { ok: false, tokenConfigured: true, error: 'clipboard_failed' }
        }
        return { ok: true, tokenConfigured: true, ...(ensured.generated ? { generated: true } : {}) }
      }
      if (action === 'open-extension-dir') {
        const dir = resolveExtensionDir()
        if (!dir) return { ok: false, error: 'extension_dir_missing' }
        try {
          const message = await shell.openPath(dir)
          return message ? { ok: false, path: dir, error: message } : { ok: true, path: dir }
        } catch {
          return { ok: false, path: dir, error: 'open_failed' }
        }
      }
      if (action === 'configure') {
        const current = readClipperBridgeSettings()
        const input: ClipperBridgeConfigureInput = rec as ClipperBridgeConfigureInput
        const nextEnabled = typeof input.enabled === 'boolean' ? input.enabled : current.enabled
        const nextPort = input.port !== undefined
          ? sanitizeClipperBridgePort(input.port, current.port)
          : current.port
        await enqueue(async () => {
          try {
            const root = asRecord(readStoredSettings())
            const desktop = asRecord(root.desktop)
            const updated = {
              ...root,
              desktop: { ...desktop, clipperBridge: { enabled: nextEnabled, port: nextPort } },
            }
            await writeStoredSettings(updated)
          } catch {
            lastError = 'settings_write_failed'
            return
          }
          await applyBridge(nextEnabled, nextPort)
        })
        return status()
      }
      return null
    },
  )

  ipcMain.handle('r37:local-docs-query', (_event, raw: unknown) =>
    queryLocalDocsPage(parseLocalDocsPageQuery(raw), getDatabase()),
  )

  registerShutdownTask(async () => {
    await enqueue(async () => {
      if (server) await server.close()
    })
  })

  const initial = readClipperBridgeSettings()
  if (initial.enabled) {
    void enqueue(() => applyBridge(true, initial.port))
  }
}
