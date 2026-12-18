import { ipcMain } from 'electron'
import type {
  LanTransferGnxferExportInput,
  LanTransferGnxferImportInput,
  LanTransferSessionInfo,
  LanTransferStartResult,
} from '../../src/contracts/lan-transfer'
import {
  exportDesktopGnxferPackage,
  importDesktopGnxferPackage,
  startLanTransferServer,
  type LanTransferSession,
} from '../backend/lan-transfer-server'
import type { MainIpcContext } from './types'

let activeSession: LanTransferSession | null = null

function toSessionInfo(session: LanTransferSession): LanTransferSessionInfo {
  return {
    host: session.host,
    port: session.port,
    certFp: session.certFp,
    code: session.code,
    pairingUri: session.pairingUri,
    qrSvg: session.qrSvg,
    startedAt: session.startedAt,
    expiresAt: session.expiresAt,
  }
}

async function stopActiveSession(): Promise<void> {
  const current = activeSession
  activeSession = null
  if (!current) return
  try {
    await current.stop()
  } catch {
    // ignore shutdown errors
  }
}

export function registerLanTransferIpc(_ctx: MainIpcContext): void {
  ipcMain.handle('lan-transfer:start-session', async (): Promise<LanTransferStartResult> => {
    await stopActiveSession()
    try {
      const session = await startLanTransferServer({ autoCloseOnFirstSync: true })
      activeSession = session
      return { ok: true, session: toSessionInfo(session) }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to start LAN transfer session'
      return { ok: false, error: message }
    }
  })

  ipcMain.handle('lan-transfer:stop-session', async () => {
    await stopActiveSession()
    return { ok: true }
  })

  ipcMain.handle('lan-transfer:status', async () => {
    if (!activeSession || activeSession.isClosed()) {
      activeSession = null
      return { active: false }
    }
    return {
      active: true,
      session: toSessionInfo(activeSession),
      syncCount: activeSession.getSyncCount(),
    }
  })

  ipcMain.handle('lan-transfer:export-gnxfer', async (_event, input: unknown) => {
    const rec = input && typeof input === 'object' ? (input as Partial<LanTransferGnxferExportInput>) : {}
    const passphrase = typeof rec.passphrase === 'string' ? rec.passphrase : ''
    if (passphrase.length < 8) {
      return { ok: false, byteSize: 0, error: 'Migration passphrase must be at least 8 characters' }
    }
    return exportDesktopGnxferPackage({
      passphrase,
      includeCredentials: rec.includeCredentials === true,
    })
  })

  ipcMain.handle('lan-transfer:import-gnxfer', async (_event, input: unknown) => {
    const rec = input && typeof input === 'object' ? (input as Partial<LanTransferGnxferImportInput>) : {}
    const packageText = typeof rec.packageText === 'string' ? rec.packageText : ''
    const passphrase = typeof rec.passphrase === 'string' ? rec.passphrase : ''
    if (!packageText.trim()) {
      return { ok: false, error: 'Migration package content is required' }
    }
    return importDesktopGnxferPackage(packageText, passphrase)
  })
}
