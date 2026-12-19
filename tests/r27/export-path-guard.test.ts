import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  showSaveDialog: vi.fn(),
  exportSingleArticlePdf: vi.fn(),
  exportBroadsheetPdf: vi.fn(),
  userDataDir: '',
}))

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => mocks.userDataDir, getVersion: () => '0.1.1' },
  dialog: { showSaveDialog: mocks.showSaveDialog, showOpenDialog: vi.fn() },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      mocks.handlers.set(channel, handler)
    },
    on: vi.fn(),
    removeHandler: vi.fn(),
    removeListener: vi.fn(),
  },
  safeStorage: { isEncryptionAvailable: () => false, getSelectedStorageBackend: () => 'unknown' },
  nativeTheme: { shouldUseDarkColors: false },
  shell: { openExternal: vi.fn(), openPath: vi.fn(), showItemInFolder: vi.fn() },
  clipboard: { readText: vi.fn(), writeText: vi.fn(), readImage: vi.fn() },
  session: {
    fromPartition: vi.fn(() => ({
      clearStorageData: vi.fn(),
      clearCache: vi.fn(),
      setProxy: vi.fn(),
    })),
  },
}))

vi.mock('../../electron/backend/database', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../electron/backend/database')>()
  return { ...actual, getDatabase: vi.fn(() => ({})) }
})

vi.mock('../../electron/backend/single-article-exporter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../electron/backend/single-article-exporter')>()
  return { ...actual, exportSingleArticlePdf: mocks.exportSingleArticlePdf }
})

vi.mock('../../electron/backend/broadsheet-html-exporter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../electron/backend/broadsheet-html-exporter')>()
  return { ...actual, exportBroadsheetPdf: mocks.exportBroadsheetPdf }
})

import { registerR23ExperienceIpc } from '../../electron/ipc/domains/capture-ipc'
import { registerR21EcosystemIpc } from '../../electron/ipc/domains/ecosystem-ipc'
import type { MainIpcContext } from '../../electron/ipc/types'

function context(): MainIpcContext {
  return {
    trayEnabled: false,
    mainWindow: null,
    captureWindow: null,
    windowStateTracker: null,
    updaterService: null,
    activeCaptureShortcut: '',
    logger: null,
    isQuitting: false,
    createCaptureWindow: () => {},
    showAndFocusMainWindow: () => {},
    registerCaptureShortcut: () => ({ ok: false, activeAccelerator: '' }),
    currentTrayHintShown: false,
    readerWebController: null as never,
    syncDesktopBehaviorFlags: () => {},
    configureBackgroundSyncScheduler: () => {},
    runPostSyncAlertCheck: () => {},
    backgroundSyncInFlight: false,
    backupRestoreInFlight: false,
  }
}

beforeEach(() => {
  mocks.handlers.clear()
  mocks.showSaveDialog.mockReset()
  mocks.exportSingleArticlePdf.mockReset()
  mocks.exportBroadsheetPdf.mockReset()
  mocks.userDataDir = mkdtempSync(join(tmpdir(), 'gn-r27-export-'))
  registerR23ExperienceIpc(context())
  registerR21EcosystemIpc(context())
})

afterEach(() => {
  rmSync(mocks.userDataDir, { recursive: true, force: true })
})

describe('R27 A-01 · renderer cannot choose PDF export paths', () => {
  it('ignores renderer filePath for r23:article-export-pdf and always uses the save dialog', async () => {
    const handler = mocks.handlers.get('r23:article-export-pdf')
    expect(handler).toBeTypeOf('function')

    mocks.showSaveDialog.mockResolvedValueOnce({ canceled: true })
    const canceled = await handler!(null, {
      title: 'Article',
      blocks: [{ type: 'paragraph', text: 'hello' }],
      filePath: join(mocks.userDataDir, 'settings.json'),
    })
    expect(canceled).toEqual({ ok: false, error: 'canceled' })
    expect(mocks.exportSingleArticlePdf).not.toHaveBeenCalled()

    const chosen = join(mocks.userDataDir, 'chosen.pdf')
    mocks.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: chosen })
    mocks.exportSingleArticlePdf.mockResolvedValueOnce({ ok: true, filePath: chosen, bytes: 12 })
    const saved = await handler!(null, {
      title: 'Article',
      blocks: [],
      filePath: 'C:\\Windows\\Temp\\attacker.pdf',
    })
    expect(saved).toEqual({ ok: true, filePath: chosen, bytes: 12 })
    expect(mocks.exportSingleArticlePdf).toHaveBeenCalledTimes(1)
    expect(mocks.exportSingleArticlePdf.mock.calls[0]?.[0]).toMatchObject({ filePath: chosen })
  })

  it('ignores renderer filePath for r21:briefing-export-pdf and sanitizes the export kind', async () => {
    const handler = mocks.handlers.get('r21:briefing-export-pdf')
    expect(handler).toBeTypeOf('function')

    mocks.showSaveDialog.mockResolvedValueOnce({ canceled: true })
    const canceled = await handler!(null, {
      kind: 'daily',
      filePath: join(mocks.userDataDir, 'settings.json'),
    })
    expect(canceled).toEqual({ ok: false, error: '已取消导出' })
    expect(mocks.exportBroadsheetPdf).not.toHaveBeenCalled()

    const chosen = join(mocks.userDataDir, 'chosen.pdf')
    mocks.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: chosen })
    mocks.exportBroadsheetPdf.mockResolvedValueOnce({ ok: true, filePath: chosen, bytes: 34 })
    const saved = await handler!(null, {
      kind: '../escape',
      includeDeepLink: false,
      filePath: 'C:\\Windows\\Temp\\attacker.pdf',
    })
    expect(saved).toEqual({ ok: true, filePath: chosen, bytes: 34 })
    expect(mocks.exportBroadsheetPdf).toHaveBeenCalledTimes(1)
    expect(mocks.exportBroadsheetPdf.mock.calls[0]?.[1]).toMatchObject({
      kind: 'article',
      filePath: chosen,
      includeDeepLink: false,
    })
  })
})
