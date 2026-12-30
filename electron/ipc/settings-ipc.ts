import { handleAsset } from '../stability/storage-fault'
import {getDatabase} from '../backend/database'
import { app, ipcMain } from 'electron'
import { clearAllCredentialsVault, deleteCredential, getDiagnosticsMeta, listCredentialSummaries, probeLocalOllama, probeProviderModels, readStoredSettings, resolveWindowThemeColors, saveCredential, writeStoredSettings } from '../settings-service'
import { readStoredWorkspace, resetStoredWorkspace, writeStoredWorkspace } from '../workspace-service'
import {migrateLegacyTopics} from '../backend/topic-identity'
import { readBackendWorkspace, writeBackendWorkspace } from '../backend-service'
import { applyBackendProxyConfig } from '../backend/net-client'
import { settleInterruptedOfflineSaves } from '../backend/offline-media'
import { syncSavedArticlesInSearchIndex } from '../backend/search-index'
import { applyUpdaterProxyConfig } from '../updater-service'
import { asRecord, applyLoginItemFromSettings } from '../desktop-settings'
import { updateWindowUiScale } from '../ui-scale'
import type { MainIpcContext } from './types'

export function registerSettingsIpc(ctx: MainIpcContext): void {
  ipcMain.handle('settings:get', () => readStoredSettings())

  ipcMain.handle('workspace:get', () => settleInterruptedOfflineSaves(migrateLegacyTopics(readBackendWorkspace() ?? readStoredWorkspace())))

  handleAsset(ipcMain, 'workspace:set', (_event, payload: unknown) => {
    writeBackendWorkspace(payload)
    writeStoredWorkspace(payload)
    if (payload && typeof payload === 'object' && Array.isArray((payload as { savedArticles?: unknown }).savedArticles)) {
      try {
        syncSavedArticlesInSearchIndex((payload as { savedArticles: unknown[] }).savedArticles)
      } catch {
        getDatabase().exec("INSERT OR REPLACE INTO schema_meta VALUES('search_dirty','1')")
      }
    }
    return true
  })

  ipcMain.handle('workspace:reset', () => {
    resetStoredWorkspace()
    writeBackendWorkspace(null)
    syncSavedArticlesInSearchIndex([])
    return true
  })

  ipcMain.handle('settings:set', async (_event, payload: unknown) => {
    const normalizedPayload =
      ctx.currentTrayHintShown && payload && typeof payload === 'object' && !Array.isArray(payload)
        ? {
            ...(payload as Record<string, unknown>),
            desktop: {
              ...asRecord((payload as Record<string, unknown>).desktop),
              trayHintShown: true,
            },
          }
        : payload
    await writeStoredSettings(normalizedPayload)
    ctx.syncDesktopBehaviorFlags(normalizedPayload)
    applyLoginItemFromSettings(normalizedPayload, ctx.logger)
    ctx.configureBackgroundSyncScheduler(normalizedPayload)
    updateWindowUiScale(ctx.mainWindow, asRecord(asRecord(normalizedPayload).appearance).uiScale)

    const nextProxy =
      payload &&
      typeof payload === 'object' &&
      'sources' in payload &&
      payload.sources &&
      typeof payload.sources === 'object' &&
      'customProxyUrl' in payload.sources &&
      typeof payload.sources.customProxyUrl === 'string'
        ? payload.sources.customProxyUrl
        : ''
    await applyBackendProxyConfig(nextProxy)
    await ctx.readerWebController.applyProxy(nextProxy)
    await applyUpdaterProxyConfig(nextProxy)
    if (ctx.mainWindow && !ctx.mainWindow.isDestroyed()) {
      const { canvas } = resolveWindowThemeColors(payload)
      ctx.mainWindow.setBackgroundColor(canvas)
    }
    return true
  })

  ipcMain.handle('credentials:list', () => listCredentialSummaries())

  ipcMain.handle('credentials:set', (_event, providerId: string, apiKey: string) =>
    saveCredential(providerId, apiKey),
  )

  ipcMain.handle('credentials:delete', (_event, providerId: string) =>
    deleteCredential(providerId),
  )

  ipcMain.handle('credentials:clear', (event) => {
    if (!ctx.mainWindow || ctx.mainWindow.isDestroyed()) return { ok: false }
    const contents = ctx.mainWindow.webContents
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame) return { ok: false }
    return clearAllCredentialsVault()
  })

  ipcMain.handle('ollama:probe', (_event, baseUrl: string) => probeLocalOllama(baseUrl))

  ipcMain.handle('provider:probe-models', (_event, payload: unknown) =>
    probeProviderModels(payload as Parameters<typeof probeProviderModels>[0]),
  )

  ipcMain.handle('app:diagnostics-meta', () => getDiagnosticsMeta())
}
