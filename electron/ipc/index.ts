import { registerDesktopIpc } from './desktop-ipc'
import { registerSettingsIpc } from './settings-ipc'
import { registerBackendIpc } from './backend-ipc'
import { registerReaderIpc } from './reader-ipc'
import { registerR8WorkbenchIpc } from './r8-workbench-ipc'
import { registerSwarmIpc } from './swarm-ipc'
import { registerMcpIpc } from './mcp-ipc'
import { registerAutomationIpc } from './automation-ipc'
import { registerFrontPageIpc } from './front-page-ipc'
import type { MainIpcContext } from './types'

export function registerAllIpcHandlers(ctx: MainIpcContext): void {
  registerDesktopIpc(ctx)
  registerSettingsIpc(ctx)
  registerBackendIpc(ctx)
  registerReaderIpc(ctx)
  registerR8WorkbenchIpc(ctx)
  registerSwarmIpc(ctx)
  registerAutomationIpc(ctx)
  registerFrontPageIpc(ctx)
  registerMcpIpc(ctx)
}
