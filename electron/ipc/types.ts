import type { BrowserWindow } from 'electron'
import type { MainLogger } from '../logger'
import type { WindowStateTracker } from '../window-state'
import type { UpdaterService } from '../updater-service'
import type { createReaderWebController } from '../reader-webview'

export interface MainIpcContext {
  readonly trayEnabled: boolean
  readonly mainWindow: BrowserWindow | null
  readonly captureWindow: BrowserWindow | null
  readonly windowStateTracker: WindowStateTracker | null
  readonly updaterService: UpdaterService | null
  readonly activeCaptureShortcut: string
  readonly logger: MainLogger | null
  isQuitting: boolean
  readonly createCaptureWindow: () => void
  readonly showAndFocusMainWindow: () => void
  readonly registerCaptureShortcut: (accelerator: string) => { ok: boolean; activeAccelerator: string; error?: string }
  readonly currentTrayHintShown: boolean
  readonly readerWebController: ReturnType<typeof createReaderWebController>
  readonly syncDesktopBehaviorFlags: (settings: unknown) => void
  readonly configureBackgroundSyncScheduler: (settings: unknown) => void
  readonly runPostSyncAlertCheck: (settings: unknown) => void
  readonly backgroundSyncInFlight: boolean
  backupRestoreInFlight: boolean
}
