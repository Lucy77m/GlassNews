import { dialog, ipcMain } from 'electron'
import type {
  AudioPlaybackState,
  BatchMarkReadRequest,
  BroadsheetHtmlRequest,
  BroadsheetPdfRequest,
  FeedSyncAccountInput,
  FeedSyncSecretPayload,
  LocalSyncSettings,
  R21Bridge,
  SmtpSendRequest,
} from '../../../src/contracts/r21'
import { sanitizeLocalSyncSettings, sanitizeScheduleSlots, sanitizeSmtpSettings } from '../../../src/contracts/r21-settings'
import { getDatabase, getDatabasePath, type DbRow } from '../../backend/database'
import { asRecord } from '../../desktop-settings'
import { isExportDeepLinkEnabled } from '../../deep-link-format'
import {
  deleteFeedSyncAccount,
  exportOpmlTreeFromDb,
  importOpmlTreeToDb,
  listFeedSyncAccounts,
  saveFeedSyncAccount,
  syncFeedSyncAccount,
} from '../../backend/feed-sync-engine'
import { parseOpmlTree, buildOpmlDocumentV2 } from '../../../src/lib/opml-tree'
import {
  listLocalSyncRuns,
  syncLocalFolderSync,
  syncLocalWebdav,
} from '../../backend/local-sync-engine'
import {
  generateWeeklyReview,
  getWeeklyReview,
} from '../../backend/weekly-review'
import {
  buildBroadsheetHtml,
  exportBroadsheetPdf,
} from '../../backend/broadsheet-html-exporter'
import { sendSmtpMail } from '../../backend/smtp-client'
import {
  batchAddToDossier,
  batchMarkRead,
  disableDeadSources,
  resolveBatchOfflineUrls,
} from '../../backend/batch-triage'
import { computeLocalReadingStats } from '../../backend/reading-stats'
import { loadSourceLabelKeys } from '../../backend/source-label-keys'
import { rebuildFtsIndex, runDbDiagnostics, vacuumDatabase } from '../../backend/db-diagnostics'
import { cacheArticlesOfflineBatch } from '../../backend/offline-media'
import {
  deleteFeedSyncSecret,
  deleteSmtpSecret,
  deleteSyncPassphrase,
  deleteWebdavSyncSecret,
  readFeedSyncSecret,
  readSmtpSecret,
  readStoredSettings,
  readSyncPassphrase,
  readWebdavSyncSecret,
  saveFeedSyncSecret,
  saveSmtpSecret,
  saveSyncPassphrase,
  saveWebdavSyncSecret,
  writeStoredSettings,
} from '../../settings-service'
import { readStoredWorkspace, writeStoredWorkspace } from '../../workspace-service'
import { runtime } from '../../stability/runtime'
import { isAnySyncLeaseInFlight, tryAcquireSyncLease } from '../../sync-coordinator'
import { hasRunningSync } from '../../backend/sync-engine'
import type { MainIpcContext } from '../types'

function bounded(value: unknown, maxLen = 240): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : ''
}

function readSettingsRecord(): Record<string, unknown> {
  const stored = readStoredSettings()
  return stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {}
}

async function patchStoredSettings(mutator: (draft: Record<string, unknown>) => void): Promise<void> {
  const root = structuredClone(readSettingsRecord())
  mutator(root)
  await writeStoredSettings(root)
}

function readSyncSettingsWithFlags(): LocalSyncSettings {
  const root = readSettingsRecord()
  const settings = sanitizeLocalSyncSettings(root.sync)
  return {
    ...settings,
    hasPassphraseConfigured: Boolean(readSyncPassphrase()),
    webdav: {
      ...(settings.webdav ?? { url: '', username: '', remotePath: '/glassnews-sync', allowLanSelfHosted: false }),
      hasSecretConfigured: Boolean(readWebdavSyncSecret()),
    },
  }
}

export function registerR21EcosystemIpc(ctx: MainIpcContext): void {
  // ------------------------- Feed Sync (FreshRSS / Miniflux) -------------------------
  ipcMain.handle('r21:feed-sync-list-accounts', () =>
    listFeedSyncAccounts(getDatabase(), { hasSecret: (id) => Boolean(readFeedSyncSecret(id)) }),
  )

  ipcMain.handle('r21:feed-sync-save-account', (_event, input: unknown) =>
    saveFeedSyncAccount(getDatabase(), asRecord(input) as unknown as FeedSyncAccountInput),
  )

  ipcMain.handle('r21:feed-sync-delete-account', (_event, id: unknown) => {
    const accountId = bounded(id, 120)
    deleteFeedSyncSecret(accountId)
    return deleteFeedSyncAccount(getDatabase(), accountId)
  })

  ipcMain.handle('r21:feed-sync-save-secret', (_event, accountId: unknown, payload: unknown) => {
    const id = bounded(accountId, 120)
    const rec = asRecord(payload) as FeedSyncSecretPayload
    const clean: FeedSyncSecretPayload = {
      ...(typeof rec.password === 'string' && rec.password.trim() ? { password: rec.password.trim() } : {}),
      ...(typeof rec.apiToken === 'string' && rec.apiToken.trim() ? { apiToken: rec.apiToken.trim() } : {}),
    }
    if (!clean.password && !clean.apiToken) return { ok: false, error: '请输入密码或 API Token' }
    return saveFeedSyncSecret(id, JSON.stringify(clean))
  })

  ipcMain.handle('r21:feed-sync-delete-secret', (_event, accountId: unknown) =>
    deleteFeedSyncSecret(bounded(accountId, 120)),
  )

  ipcMain.handle('r21:feed-sync-sync-now', (_event, id: unknown) =>
    syncFeedSyncAccount(getDatabase(), bounded(id, 120), {
      readSecret: (accountId) => readFeedSyncSecret(accountId),
      now: new Date(),
      bypassCooldown: true,
      shouldCancel: () => ctx.isQuitting || ctx.backupRestoreInFlight,
    }),
  )

  // ------------------------- OPML 2.0 tree -------------------------
  ipcMain.handle('r21:opml-import-tree', (_event, xml: unknown) => {
    const tree = parseOpmlTree(typeof xml === 'string' ? xml.slice(0, 4 * 1024 * 1024) : '')
    if (tree.totalFeeds === 0) return { ok: false, totalFeeds: 0, folders: 0, error: '未找到可导入的有效订阅源' }
    const imported = importOpmlTreeToDb(getDatabase(), tree)
    return { ok: true, totalFeeds: imported.feeds, folders: imported.folders }
  })

  ipcMain.handle('r21:opml-export-tree', async () => {
    try {
      const root = readSettingsRecord()
      const sources = asRecord(root.sources)
      const customUrls = Array.isArray(sources.customRssUrls)
        ? sources.customRssUrls.filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u))
        : []
      const { groups, feeds } = exportOpmlTreeFromDb(
        getDatabase(),
        customUrls.map((url) => ({ kind: 'feed' as const, title: url, url })),
      )
      const xml = buildOpmlDocumentV2({
        title: 'GlassNews Subscriptions',
        comment: `glassnews-opml-tree groups=${groups.length}`,
        groups,
        feeds,
      })
      return { ok: true, xml }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  // ------------------------- Local-First sync -------------------------
  ipcMain.handle('r21:local-sync-get-settings', () => readSyncSettingsWithFlags())

  ipcMain.handle('r21:local-sync-save-settings', async (_event, patch: unknown) => {
    const rec = asRecord(patch)
    await patchStoredSettings((draft) => {
      const current = sanitizeLocalSyncSettings(draft.sync)
      const next = sanitizeLocalSyncSettings({
        ...current,
        ...rec,
        webdav: { ...(current.webdav ?? {}), ...(asRecord(rec.webdav) ?? {}) },
      })
      next.hasPassphraseConfigured = Boolean(readSyncPassphrase())
      next.webdav = { ...(next.webdav ?? { url: '', username: '', remotePath: '/glassnews-sync', allowLanSelfHosted: false }), hasSecretConfigured: Boolean(readWebdavSyncSecret()) }
      draft.sync = next
    })
    return { ok: true, settings: readSyncSettingsWithFlags() }
  })

  ipcMain.handle('r21:local-sync-save-passphrase', async (_event, passphrase: unknown) => {
    const result = saveSyncPassphrase(String(passphrase ?? ''))
    if (!result.ok) return { ok: false, error: result.error }
    await patchStoredSettings((draft) => {
      const current = sanitizeLocalSyncSettings(draft.sync)
      current.hasPassphraseConfigured = true
      draft.sync = current
    })
    return { ok: true }
  })

  ipcMain.handle('r21:local-sync-delete-passphrase', async () => {
    deleteSyncPassphrase()
    await patchStoredSettings((draft) => {
      const current = sanitizeLocalSyncSettings(draft.sync)
      current.hasPassphraseConfigured = false
      draft.sync = current
    })
    return { ok: true }
  })

  ipcMain.handle('r21:local-sync-save-webdav-secret', async (_event, secret: unknown) => {
    const result = saveWebdavSyncSecret(String(secret ?? ''))
    if (!result.ok) return { ok: false, error: result.error }
    await patchStoredSettings((draft) => {
      const current = sanitizeLocalSyncSettings(draft.sync)
      current.webdav = { ...(current.webdav ?? { url: '', username: '', remotePath: '/glassnews-sync', allowLanSelfHosted: false }), hasSecretConfigured: true }
      draft.sync = current
    })
    return { ok: true }
  })

  ipcMain.handle('r21:local-sync-sync-now', async () => {
    const settings = readSyncSettingsWithFlags()
    const db = getDatabase()
    if (!settings.enabled) return { ok: false, mode: settings.mode, skippedReason: 'disabled' as const }
    if (
      ctx.isQuitting || ctx.backupRestoreInFlight || runtime.safe ||
      isAnySyncLeaseInFlight() || hasRunningSync()
    ) {
      return { ok: false, mode: settings.mode, skippedReason: 'unavailable' as const, error: '正在恢复、退出或同步进行中，请稍后重试' }
    }
    const passphrase = settings.passphraseProtected ? readSyncPassphrase() : null
    if (settings.passphraseProtected && !passphrase) {
      return { ok: false, mode: settings.mode, skippedReason: 'no_passphrase' as const, error: '未配置同步口令' }
    }
    const deviceId = settings.deviceName || 'local-device'
    const readWorkspaceSlice = () => {
      try {
        const raw = readStoredWorkspace()
        const rec = asRecord(raw)
        const savedArticles = Array.isArray(rec.savedArticles) ? rec.savedArticles : []
        const trackings = rec.trackings && typeof rec.trackings === 'object' && !Array.isArray(rec.trackings)
          ? (rec.trackings as Record<string, never>)
          : {}
        return { savedArticles, trackings }
      } catch {
        return undefined
      }
    }
    const writeWorkspaceSlice = (next: { savedArticles: unknown[]; trackings: Record<string, unknown> }) => {
      try {
        const raw = readStoredWorkspace()
        const base = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : { version: 1 }
        writeStoredWorkspace({
          ...base,
          savedArticles: next.savedArticles,
          trackings: next.trackings,
          updatedAt: new Date().toISOString(),
        })
      } catch {
        // 工作区持久化失败不阻断 SQLite 同步主流程
      }
    }
    const release = tryAcquireSyncLease('local')
    if (!release) {
      return { ok: false, mode: settings.mode, skippedReason: 'in_flight' as const, error: '本地同步正在进行中，请稍候重试' }
    }
    try {
      if (settings.mode === 'webdav') {
        const webdav = settings.webdav
        const secret = readWebdavSyncSecret()
        if (!webdav?.url || !secret) return { ok: false, mode: 'webdav', skippedReason: 'not_configured', error: 'WebDAV 配置或凭据不完整' }
        return await syncLocalWebdav(db, {
          webdav: {
            url: webdav.url,
            username: webdav.username,
            password: secret,
            remotePath: webdav.remotePath,
            allowLanSelfHosted: webdav.allowLanSelfHosted,
          },
          deviceId,
          passphrase,
          now: new Date(),
          readWorkspace: readWorkspaceSlice,
          writeWorkspace: writeWorkspaceSlice,
        })
      }
      return await syncLocalFolderSync(db, {
        folderPath: settings.folderPath,
        deviceId,
        passphrase,
        now: new Date(),
        readWorkspace: readWorkspaceSlice,
        writeWorkspace: writeWorkspaceSlice,
      })
    } finally {
      release()
    }
  })

  ipcMain.handle('r21:local-sync-list-runs', (_event, limit: unknown) =>
    listLocalSyncRuns(getDatabase(), Number(limit) || 50),
  )

  // ------------------------- Audio playback state -------------------------
  ipcMain.handle('r21:audio-get-state', (_event, audioUrl: unknown) => {
    const url = bounded(audioUrl, 1024)
    if (!url) return null
    const row = getDatabase()
      .prepare('SELECT * FROM audio_playback_state WHERE audio_url = ?')
      .get(url) as DbRow | undefined
    if (!row) return null
    return {
      audioUrl: String(row.audio_url ?? ''),
      kind: row.kind === 'podcast' ? 'podcast' : 'article',
      positionSec: Number(row.position_sec ?? 0),
      durationSec: Number(row.duration_sec ?? 0),
      rate: Number(row.rate ?? 1),
      updatedAt: String(row.updated_at ?? ''),
    } satisfies AudioPlaybackState
  })

  ipcMain.handle('r21:audio-save-state', (_event, state: unknown) => {
    const rec = asRecord(state)
    const audioUrl = bounded(rec.audioUrl, 1024)
    if (!audioUrl) return { ok: false }
    const positionSec = Math.max(0, Number(rec.positionSec) || 0)
    const durationSec = Math.max(0, Number(rec.durationSec) || 0)
    const rate = Math.min(2, Math.max(0.8, Number(rec.rate) || 1))
    getDatabase()
      .prepare(
        `INSERT INTO audio_playback_state (audio_url, kind, position_sec, duration_sec, rate, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(audio_url) DO UPDATE SET kind = excluded.kind, position_sec = excluded.position_sec,
           duration_sec = excluded.duration_sec, rate = excluded.rate, updated_at = excluded.updated_at`,
      )
      .run(audioUrl, rec.kind === 'podcast' ? 'podcast' : 'article', positionSec, durationSec, rate, new Date().toISOString())
    return { ok: true }
  })

  // ------------------------- Weekly review / broadsheet export / schedule / SMTP -------------------------
  ipcMain.handle('r21:briefing-weekly-get', (_event, weekKey: unknown) =>
    getWeeklyReview(getDatabase(), bounded(weekKey, 40) || undefined),
  )

  ipcMain.handle('r21:briefing-weekly-generate', (_event, weekKey: unknown) => {
    try {
      const review = generateWeeklyReview(getDatabase(), { weekKey: bounded(weekKey, 40) || undefined, now: new Date() })
      return { ok: true, review }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('r21:briefing-export-html', (_event, request: unknown) => {
    const rec = asRecord(request) as unknown as BroadsheetHtmlRequest
    const includeDeepLink = isExportDeepLinkEnabled(readStoredSettings()) && rec.includeDeepLink !== false
    return buildBroadsheetHtml(getDatabase(), { ...rec, includeDeepLink }, { now: new Date() })
  })

  ipcMain.handle('r21:briefing-export-pdf', async (_event, request: unknown) => {
    const rec = asRecord(request) as unknown as BroadsheetPdfRequest
    const kind = rec.kind === 'daily' || rec.kind === 'weekly' || rec.kind === 'article' ? rec.kind : 'article'
    const options = {
      title: '导出大报 PDF',
      defaultPath: `glassnews-${kind}-${new Date().toISOString().slice(0, 10)}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    }
    const result = ctx.mainWindow
      ? await dialog.showSaveDialog(ctx.mainWindow, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { ok: false, error: '已取消导出' }
    const includeDeepLink = isExportDeepLinkEnabled(readStoredSettings()) && rec.includeDeepLink !== false
    // 渲染进程传入的 filePath 一律忽略：只能写入原生保存对话框选定的路径。
    return exportBroadsheetPdf(getDatabase(), { ...rec, kind, filePath: result.filePath, includeDeepLink }, {})
  })

  ipcMain.handle('r21:briefing-schedule-get', () => {
    const root = readSettingsRecord()
    const briefing = asRecord(root.briefing)
    return sanitizeScheduleSlots(briefing.scheduleSlots)
  })

  ipcMain.handle('r21:briefing-schedule-save', async (_event, slots: unknown) => {
    const clean = sanitizeScheduleSlots(slots)
    await patchStoredSettings((draft) => {
      const briefing = asRecord(draft.briefing)
      briefing.scheduleSlots = clean
      draft.briefing = briefing
    })
    return { ok: true, slots: clean }
  })

  ipcMain.handle('r21:briefing-smtp-save-secret', async (_event, password: unknown) => {
    const result = saveSmtpSecret(String(password ?? ''))
    if (!result.ok) return { ok: false, error: result.error }
    await patchStoredSettings((draft) => {
      const briefing = asRecord(draft.briefing)
      const smtp = sanitizeSmtpSettings(briefing.smtp)
      smtp.hasPasswordConfigured = true
      briefing.smtp = smtp
      draft.briefing = briefing
    })
    return { ok: true }
  })

  ipcMain.handle('r21:briefing-smtp-delete-secret', async () => {
    deleteSmtpSecret()
    await patchStoredSettings((draft) => {
      const briefing = asRecord(draft.briefing)
      const smtp = sanitizeSmtpSettings(briefing.smtp)
      smtp.hasPasswordConfigured = false
      briefing.smtp = smtp
      draft.briefing = briefing
    })
    return { ok: true }
  })

  ipcMain.handle('r21:briefing-send-email', async (_event, request: unknown) => {
    const rec = asRecord(request) as unknown as SmtpSendRequest
    const root = readSettingsRecord()
    const smtp = sanitizeSmtpSettings(asRecord(root.briefing).smtp)
    const password = readSmtpSecret()
    if (!password) return { ok: false, skippedReason: 'missing_secret' as const, error: '请先配置 SMTP 密码' }
    const reminders = asRecord(root.reminders)
    const db = getDatabase()
    const lastRow = db.prepare("SELECT value FROM schema_meta WHERE key = 'r21:smtp-last-sent'").get() as DbRow | undefined
    const lastSentAt = lastRow?.value ? Date.parse(String(lastRow.value)) : 0
    const result = await sendSmtpMail(
      {
        ...smtp,
        password,
        quietHours: {
          enabled: reminders.quietHoursEnabled !== false,
          start: String(reminders.quietHoursStart ?? '22:00'),
          end: String(reminders.quietHoursEnd ?? '08:00'),
        },
        rateLimitMs: 60_000,
      },
      {
        subject: bounded(rec.subject, 200),
        text: typeof rec.text === 'string' ? rec.text.slice(0, 200_000) : '',
        ...(typeof rec.html === 'string' && rec.html ? { html: rec.html.slice(0, 400_000) } : {}),
      },
      { now: new Date(), lastSentAt: Number.isFinite(lastSentAt) ? lastSentAt : 0 },
    )
    if (result.ok) {
      db.prepare("INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('r21:smtp-last-sent', ?)").run(new Date().toISOString())
    }
    return result
  })

  // ------------------------- Stats / batch triage -------------------------
  ipcMain.handle('r21:stats-reading', (_event, days: unknown) => {
    const db = getDatabase()
    return { ...computeLocalReadingStats(db, { days: Number(days) === 30 ? 30 : 7, now: new Date() }), labelKeys: loadSourceLabelKeys(db) }
  })

  ipcMain.handle('r21:stats-batch-mark-read', (_event, request: unknown) =>
    batchMarkRead(getDatabase(), asRecord(request) as unknown as BatchMarkReadRequest, new Date()),
  )

  ipcMain.handle('r21:stats-batch-add-dossier', (_event, request: unknown) => {
    const rec = asRecord(request)
    return batchAddToDossier(getDatabase(), {
      itemKeys: Array.isArray(rec.itemKeys) ? rec.itemKeys.filter((k): k is string => typeof k === 'string') : [],
      ...(typeof rec.dossierId === 'string' ? { dossierId: rec.dossierId } : {}),
      ...(typeof rec.title === 'string' ? { title: rec.title } : {}),
    }, new Date())
  })

  ipcMain.handle('r21:stats-batch-offline', async (_event, request: unknown) => {
    const rec = asRecord(request)
    const urls = resolveBatchOfflineUrls(getDatabase(), {
      itemKeys: Array.isArray(rec.itemKeys) ? rec.itemKeys.filter((k): k is string => typeof k === 'string') : undefined,
      limit: Number(rec.limit) || 20,
    })
    if (urls.length === 0) return { ok: true, affected: 0 }
    const root = readSettingsRecord()
    const storage = asRecord(root.storage)
    const limitMb = storage.offlineMediaLimitMb === 100 || storage.offlineMediaLimitMb === 500 ? storage.offlineMediaLimitMb : 200
    const results = await cacheArticlesOfflineBatch(urls.map((url) => ({ url })), { limitMb })
    const affected = results.filter((r) => r.ok).length
    return { ok: true, affected }
  })

  ipcMain.handle('r21:stats-disable-dead-sources', async () => {
    const db = getDatabase()
    const result = disableDeadSources(db)
    if (result.disabled.length > 0) {
      await patchStoredSettings((draft) => {
        const sources = asRecord(draft.sources)
        const enabledAdapters = asRecord(sources.enabledAdapters)
        for (const id of result.disabled) {
          if (Object.hasOwn(enabledAdapters, id)) enabledAdapters[id] = false
        }
        sources.enabledAdapters = enabledAdapters
        draft.sources = sources
      })
    }
    return result
  })

  // ------------------------- DB diagnostics -------------------------
  ipcMain.handle('r21:diagnostics-run', () => runDbDiagnostics(getDatabase(), { dbPath: getDatabasePath() }))

  ipcMain.handle('r21:diagnostics-vacuum', () =>
    vacuumDatabase(getDatabase(), { dbPath: getDatabasePath() }),
  )

  ipcMain.handle('r21:diagnostics-rebuild-fts', () => rebuildFtsIndex(getDatabase()))
}

export type R21BridgeContract = R21Bridge
