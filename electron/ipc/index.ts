import { app, ipcMain } from 'electron'
import { registerTrustedIpc, rendererEntry } from './trusted-sender'
import { registerDesktopIpc } from './desktop-ipc'
import { registerSettingsIpc } from './settings-ipc'
import { registerBackendIpc } from './backend-ipc'
import { registerReaderIpc } from './reader-ipc'
import { registerR8WorkbenchIpc } from './r8-workbench-ipc'
import { registerSwarmIpc } from './swarm-ipc'
import { registerMcpIpc } from './mcp-ipc'
import { registerAutomationIpc } from './automation-ipc'
import { registerFrontPageIpc } from './front-page-ipc'
import { registerR18ProvenanceIpc } from './r18-provenance-ipc'
import { registerR19DossierIpc } from './r19-dossier-ipc'
import { registerR20ExperienceIpc } from './r20-experience-ipc'
import { registerR21EcosystemIpc } from './r21-ecosystem-ipc'
import { registerR22DiscussionsIpc } from './r22-discussions-ipc'
import { registerR23ExperienceIpc } from './r23-experience-ipc'
import { registerStability } from './r24-stability-ipc'
import { registerLanTransferIpc } from './lan-transfer-ipc'
import { registerR34KnowledgeIpc } from './r34-knowledge-ipc'
import { registerR35SignalIpc } from './domains/r35-signal-ipc'
import { registerR37CaptureIpc } from './domains/r37-capture-ipc'
import type { MainIpcContext } from './types'

export function registerAllIpcHandlers(ctx: MainIpcContext): void {
  const entry = rendererEntry(app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL)
  registerTrustedIpc(ipcMain, ctx, entry, () => registerDomains(ctx))
}

function registerDomains(ctx: MainIpcContext): void {
  registerDesktopIpc(ctx)
  registerSettingsIpc(ctx)
  registerBackendIpc(ctx)
  registerReaderIpc(ctx)
  registerR8WorkbenchIpc(ctx)
  registerSwarmIpc(ctx)
  registerAutomationIpc(ctx)
  registerFrontPageIpc(ctx)
  registerR18ProvenanceIpc(ctx)
  registerR19DossierIpc(ctx)
  registerR20ExperienceIpc(ctx)
  registerR21EcosystemIpc(ctx)
  registerR22DiscussionsIpc(ctx)
  registerR23ExperienceIpc(ctx)
  registerStability(ctx)
  registerLanTransferIpc(ctx)
  registerR34KnowledgeIpc(ctx)
  registerR35SignalIpc(ctx)
  registerR37CaptureIpc(ctx)
  registerMcpIpc(ctx)
}
