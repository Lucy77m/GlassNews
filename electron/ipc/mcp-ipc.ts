import { app, ipcMain } from 'electron'
import { randomBytes } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { AGENT_TOKEN_CREDENTIAL_KEY, type AgentApiStatus, type AgentClientKind } from '../../src/contracts/agent'
import { readDecryptedCredential, readStoredSettings, saveCredential } from '../settings-service'
import { GlassNewsCoreService } from '../mcp/core-service'
import { startLoopbackAgentServer, type LoopbackServerHandle } from '../mcp/loopback-server'
import type { MainIpcContext } from './types'
import { sanitizeAgentPatch, readNormalizedAgentSettings, writeAgentPatchToSettings } from './agent-settings'
import { createDesktopActions } from './agent-actions'
import { registerShutdownTask } from '../shutdown'

export function buildAgentClientConfig(kind: AgentClientKind, port: number, token: string, cliPath = 'glassnews'): string {
  const url = `http://127.0.0.1:${port}/mcp`
  if (kind === 'claude-desktop') {
    return JSON.stringify({
      mcpServers: {
        glassnews: {
          command: 'npx',
          args: ['-y', 'mcp-remote', url, '--header', `Authorization: Bearer ${token}`],
        },
      },
    }, null, 2)
  }
  if (kind === 'cursor') {
    return JSON.stringify({
      mcpServers: {
        glassnews: { url, headers: { Authorization: `Bearer ${token}` } },
      },
    }, null, 2)
  }
  if (kind === 'codex') {
    return `[mcp_servers.glassnews]\ncommand = "${cliPath}"\nargs = ["mcp"]\nenv = { GLASSNEWS_DATA_DIR = "${app.getPath('userData').replace(/\\/g, '\\\\')}", GLASSNEWS_AGENT_PORT = "${port}", GLASSNEWS_AGENT_TOKEN = "${token}" }\n`
  }
  return JSON.stringify({
    mcpServers: {
      glassnews: {
        transport: 'streamable-http',
        url,
        headers: { Authorization: `Bearer ${token}` },
        command: cliPath,
        args: ['mcp'],
      },
    },
  }, null, 2)
}

export function registerMcpIpc(ctx: MainIpcContext): void {
  let server: LoopbackServerHandle | null = null
  let lastError: string | undefined
  let lifecycle: Promise<void> = Promise.resolve()
  const userDataDir = app.getPath('userData')

  function ensureAgentToken(forceRotate = false): { ok: true; token: string } | { ok: false; error: string } {
    if (!forceRotate) {
      const existing = readDecryptedCredential(AGENT_TOKEN_CREDENTIAL_KEY)
      if (existing && existing.length >= 32) return { ok: true, token: existing }
    }
    const token = randomBytes(32).toString('hex')
    const saved = saveCredential(AGENT_TOKEN_CREDENTIAL_KEY, token)
    if (!saved.ok) return { ok: false, error: saved.error || '无法通过系统密钥环保存 Agent 令牌' }
    return { ok: true, token }
  }

  function buildStatus(): AgentApiStatus {
    const settings = readNormalizedAgentSettings(readStoredSettings())
    const token = readDecryptedCredential(AGENT_TOKEN_CREDENTIAL_KEY)
    const port = server?.ok ? server.port : settings.port
    return {
      enabled: settings.enabled,
      running: Boolean(server?.ok),
      port,
      url: `http://127.0.0.1:${port}`,
      tokenConfigured: Boolean(token),
      maskedToken: token ? `••••••••${token.slice(-4)}` : undefined,
      allowWrites: settings.allowWrites,
      allowAiExecution: settings.allowAiExecution,
      allowWebhookPush: settings.allowWebhookPush,
      error: lastError,
    }
  }

  async function stopServer(): Promise<void> {
    const current = server
    server = null
    if (current) {
      try { await current.close() } catch { /* ignore */ }
    }
  }

  async function applyLifecycle(): Promise<void> {
    lifecycle = lifecycle.then(async () => {
      await stopServer()
      lastError = undefined
      const settings = readNormalizedAgentSettings(readStoredSettings())
      if (!settings.enabled) return
      const tokenResult = ensureAgentToken(false)
      if (!tokenResult.ok) {
        lastError = tokenResult.error
        return
      }
      const core = new GlassNewsCoreService({
        dataDir: userDataDir,
        desktopActions: createDesktopActions({
          isRestoreInFlight: () => ctx.backupRestoreInFlight,
          isQuitting: () => ctx.isQuitting,
        }),
      })
      const handle = await startLoopbackAgentServer({
        port: settings.port,
        core,
        getToken: () => readDecryptedCredential(AGENT_TOKEN_CREDENTIAL_KEY),
        host: '127.0.0.1',
        onInternalError: error => ctx.logger?.error('local agent request failed', error),
      })
      if (!handle.ok) {
        lastError = handle.error
        server = null
        return
      }
      server = handle
      ctx.logger?.info('local agent loopback server started', { port: handle.port })
    }).catch((error) => {
      lastError = error instanceof Error ? error.message : '本地 Agent 服务启动失败'
    })
    await lifecycle
  }

  ipcMain.handle('mcp:get-status', () => buildStatus())

  ipcMain.handle('mcp:set-config', async (_event, rawPatch: unknown) => {
    try {
      const patch = sanitizeAgentPatch(rawPatch)
      await writeAgentPatchToSettings(patch)
      await applyLifecycle()
      return { ok: true, status: buildStatus() }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '保存 Agent 与 MCP 配置失败', status: buildStatus() }
    }
  })

  ipcMain.handle('mcp:rotate-token', async () => {
    const result = ensureAgentToken(true)
    if (!result.ok) return { ok: false, error: result.error, status: buildStatus() }
    return { ok: true, status: buildStatus() }
  })

  ipcMain.handle('mcp:get-client-config', (_event, rawKind: unknown) => {
    const kind: AgentClientKind = rawKind === 'claude-desktop' || rawKind === 'cursor' || rawKind === 'codex' || rawKind === 'openclaw'
      ? rawKind
      : 'claude-desktop'
    const token = readDecryptedCredential(AGENT_TOKEN_CREDENTIAL_KEY)
    if (!token) return { ok: false, error: '尚未生成 Agent 令牌，请先开启本地 Agent 与 MCP 端点。' }
    const settings = readNormalizedAgentSettings(readStoredSettings())
    const port = server?.ok ? server.port : settings.port
    const cliPath = isAbsolute(process.execPath) ? 'glassnews' : 'glassnews'
    return { ok: true, kind, text: buildAgentClientConfig(kind, port, token, cliPath) }
  })

  ipcMain.handle('mcp:open-endpoint-info', () => {
    const status = buildStatus()
    return { ok: true, url: `${status.url}/mcp`, health: `${status.url}/api/v1/health` }
  })

  registerShutdownTask(stopServer)
  app.once('will-quit', () => {
    void stopServer()
  })
  void applyLifecycle()
}
