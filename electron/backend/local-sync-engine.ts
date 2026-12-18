import type { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { LocalSyncEnvelope, LocalSyncMergeStats, LocalSyncRun, LocalSyncRunResult } from '../../src/contracts/r21'
import type { SavedArticleItem, TopicTracking } from '../../src/contracts/workspace'
import type { DbRow } from './database'
import {
  applyLocalSyncEnvelope,
  buildLocalSyncEnvelope,
  decodeRemoteSyncFile,
  mergeManyLocalSyncEnvelopes,
  type SyncableWorkspaceSlice,
} from './local-sync-merge'
import { serializeSyncEnvelope } from './sync-crypto'
import { WebdavClient, type WebdavFetchImpl } from './webdav-client'

const SYNC_DIR_NAME = 'glassnews-sync'
const MANIFEST_FILE = 'manifest.json'
const DEVICES_DIR = 'devices'

export interface LocalFolderSyncOptions {
  folderPath: string
  deviceId: string
  passphrase?: string | null
  now?: Date
  settingsSubset?: Record<string, unknown>
  dbInfo?: DatabaseSync
  readWorkspace?: () => SyncableWorkspaceSlice | undefined
  writeWorkspace?: (next: { savedArticles: SavedArticleItem[]; trackings: Record<string, TopicTracking> }) => void
}

export interface LocalWebdavSyncOptions {
  webdav: {
    url: string
    username: string
    password: string
    remotePath?: string
    allowLanSelfHosted?: boolean
  }
  deviceId: string
  passphrase?: string | null
  now?: Date
  settingsSubset?: Record<string, unknown>
  fetchImpl?: WebdavFetchImpl
  dbInfo?: DatabaseSync
  readWorkspace?: () => SyncableWorkspaceSlice | undefined
  writeWorkspace?: (next: { savedArticles: SavedArticleItem[]; trackings: Record<string, TopicTracking> }) => void
}

interface SyncManifest {
  schema: 1
  updatedAt: string
  devices: Array<{ deviceId: string; file: string; updatedAt: string }>
}

function atomicWriteText(filePath: string, content: string): void {
  const dir = dirname(filePath)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  try {
    writeFileSync(tempPath, content, { encoding: 'utf8', mode: 0o600 })
    renameSync(tempPath, filePath)
  } catch (error) {
    try {
      rmSync(tempPath, { force: true })
    } catch {
      // ignore
    }
    throw error
  }
}

function safeDeviceFileName(deviceId: string): string {
  const clean = String(deviceId ?? '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64)
  return clean || 'local-device'
}

function readManifest(filePath: string): SyncManifest | null {
  if (!existsSync(filePath)) return null
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<SyncManifest>
    if (parsed && parsed.schema === 1 && Array.isArray(parsed.devices)) {
      return {
        schema: 1,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        devices: parsed.devices.filter((d): d is SyncManifest['devices'][number] =>
          Boolean(d) && typeof d === 'object' && typeof (d as { deviceId?: unknown }).deviceId === 'string',
        ),
      }
    }
  } catch {
    // ignore corrupt manifest
  }
  return null
}

function startRun(db: DatabaseSync, mode: 'folder' | 'webdav', nowIso: string): string {
  const id = randomUUID()
  db.prepare(
    `INSERT INTO local_sync_runs (id, mode, status, started_at, stats_json) VALUES (?, ?, 'running', ?, '{}')`,
  ).run(id, mode, nowIso)
  return id
}

function finishRun(
  db: DatabaseSync,
  id: string,
  status: 'completed' | 'failed' | 'aborted',
  nowIso: string,
  stats?: LocalSyncMergeStats,
  errorMessage?: string,
): void {
  db.prepare(
    `UPDATE local_sync_runs SET status = ?, completed_at = ?, stats_json = ?, error_message = ? WHERE id = ?`,
  ).run(status, nowIso, JSON.stringify(stats ?? {}), errorMessage ?? null, id)
}

export function listLocalSyncRuns(db: DatabaseSync, limit = 50): LocalSyncRun[] {
  const rows = db
    .prepare('SELECT * FROM local_sync_runs ORDER BY started_at DESC, id DESC LIMIT ?')
    .all(Math.min(200, Math.max(1, limit))) as DbRow[]
  return rows.map((row) => {
    let stats: LocalSyncMergeStats = {
      localEntities: 0, remoteEntities: 0, mergedEntities: 0, localWins: 0, remoteWins: 0, tombstones: 0, revivedBlocked: 0,
    }
    try {
      const parsed = JSON.parse(String(row.stats_json ?? '{}')) as Partial<LocalSyncMergeStats>
      stats = { ...stats, ...parsed }
    } catch {
      // ignore
    }
    return {
      id: String(row.id ?? ''),
      mode: row.mode === 'webdav' ? 'webdav' : 'folder',
      status: (row.status === 'running' || row.status === 'failed' || row.status === 'aborted' ? row.status : 'completed'),
      startedAt: String(row.started_at ?? ''),
      ...(row.completed_at == null ? {} : { completedAt: String(row.completed_at) }),
      stats,
      ...(row.error_message == null ? {} : { errorMessage: String(row.error_message) }),
    }
  })
}

/**
 * 本地同步文件夹引擎：
 * - 布局：`<folderPath>/glassnews-sync/manifest.json` + `devices/<deviceId>.json`；
 * - 每个设备只原子写自己的分设备文件（临时文件 + rename），合并其余设备文件；
 * - 可选端到端口令加密；`local_sync_runs` 审计每次运行。
 */
export function syncLocalFolderSync(
  db: DatabaseSync,
  options: LocalFolderSyncOptions,
): LocalSyncRunResult {
  const nowIso = (options.now ?? new Date()).toISOString()
  if (!options.folderPath || !options.folderPath.trim()) {
    return { ok: false, mode: 'folder', skippedReason: 'not_configured' }
  }
  const deviceId = options.deviceId || 'local-device'
  const runId = startRun(db, 'folder', nowIso)
  try {
    const rootDir = join(options.folderPath.trim(), SYNC_DIR_NAME)
    const devicesDir = join(rootDir, DEVICES_DIR)
    if (!existsSync(devicesDir)) mkdirSync(devicesDir, { recursive: true })

    const workspaceSlice = options.readWorkspace?.()
    const localEnvelope = buildLocalSyncEnvelope(db, {
      deviceId,
      now: nowIso,
      settingsSubset: options.settingsSubset,
      workspace: workspaceSlice,
    })
    const ownFileName = `${safeDeviceFileName(deviceId)}.json`
    const remoteEnvelopes: LocalSyncEnvelope[] = []
    let downloaded = false
    for (const name of readdirSync(devicesDir)) {
      if (!name.endsWith('.json')) continue
      if (name === ownFileName) continue
      const raw = readFileSync(join(devicesDir, name), 'utf8')
      const decoded = decodeRemoteSyncFile(raw, options.passphrase ?? null)
      if (!decoded.ok) {
        finishRun(db, runId, 'failed', new Date().toISOString(), undefined, decoded.error)
        return { ok: false, mode: 'folder', skippedReason: decoded.needsPassphrase ? 'no_passphrase' : undefined, error: decoded.error }
      }
      remoteEnvelopes.push(decoded.envelope)
      downloaded = true
    }

    const { merged, stats } = mergeManyLocalSyncEnvelopes(localEnvelope, remoteEnvelopes)
    applyLocalSyncEnvelope(db, merged, {
      now: nowIso,
      workspace: workspaceSlice,
      ...(options.writeWorkspace
        ? {
            onWorkspaceMerged: (next) => {
              if (next.changed) {
                options.writeWorkspace?.({
                  savedArticles: next.savedArticles,
                  trackings: next.trackings,
                })
              }
            },
          }
        : {}),
    })

    const ownEnvelope: LocalSyncEnvelope = { ...merged, deviceId, exportedAt: nowIso }
    atomicWriteText(join(devicesDir, ownFileName), serializeSyncEnvelope(ownEnvelope, options.passphrase ?? null))

    const manifest: SyncManifest = {
      schema: 1,
      updatedAt: nowIso,
      devices: readdirSync(devicesDir)
        .filter((name) => name.endsWith('.json'))
        .map((name) => ({
          deviceId: name.replace(/\.json$/, ''),
          file: `${DEVICES_DIR}/${name}`,
          updatedAt: nowIso,
        })),
    }
    atomicWriteText(join(rootDir, MANIFEST_FILE), JSON.stringify(manifest, null, 2))

    finishRun(db, runId, 'completed', nowIso, stats)
    return { ok: true, mode: 'folder', stats, uploaded: true, downloaded }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    finishRun(db, runId, 'failed', new Date().toISOString(), undefined, message)
    return { ok: false, mode: 'folder', error: message }
  }
}

function manifestFromText(text: string | null): SyncManifest | null {
  if (!text) return null
  try {
    const parsed = JSON.parse(text) as Partial<SyncManifest>
    if (parsed && parsed.schema === 1 && Array.isArray(parsed.devices)) {
      return {
        schema: 1,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        devices: parsed.devices.filter((d): d is SyncManifest['devices'][number] =>
          Boolean(d) && typeof d === 'object' && typeof (d as { deviceId?: unknown }).deviceId === 'string',
        ),
      }
    }
  } catch {
    // ignore
  }
  return null
}

/**
 * 纯 TS WebDAV 跨设备同步：
 * - 先 GET manifest 与各设备文件并合并，再以 `If-Match` 乐观锁 PUT 本设备文件与 manifest；
 * - 412 返回显式 `conflict`，绝不覆盖其他设备的并发写入。
 */
export async function syncLocalWebdav(
  db: DatabaseSync,
  options: LocalWebdavSyncOptions,
): Promise<LocalSyncRunResult> {
  const nowIso = (options.now ?? new Date()).toISOString()
  if (!options.webdav?.url) return { ok: false, mode: 'webdav', skippedReason: 'not_configured' }
  const deviceId = options.deviceId || 'local-device'
  const runId = startRun(db, 'webdav', nowIso)
  try {
    const client = new WebdavClient({
      baseUrl: options.webdav.url,
      username: options.webdav.username,
      password: options.webdav.password,
      remotePath: options.webdav.remotePath ?? '/glassnews-sync',
      allowLanSelfHosted: options.webdav.allowLanSelfHosted === true,
      fetchImpl: options.fetchImpl,
    })
    await client.ensureCollection('')
    await client.ensureCollection(`/${DEVICES_DIR}`)

    const manifestRes = await client.getText(`/${MANIFEST_FILE}`)
    const manifest = manifestFromText(manifestRes?.text ?? null)
    const ownFileName = `${safeDeviceFileName(deviceId)}.json`

    const workspaceSlice = options.readWorkspace?.()
    const localEnvelope = buildLocalSyncEnvelope(db, {
      deviceId,
      now: nowIso,
      settingsSubset: options.settingsSubset,
      workspace: workspaceSlice,
    })
    const remoteEnvelopes: LocalSyncEnvelope[] = []
    const deviceFiles = new Set<string>(
      (manifest?.devices ?? []).map((d) => d.file).filter((file) => file.startsWith(`${DEVICES_DIR}/`)),
    )
    deviceFiles.add(`${DEVICES_DIR}/${ownFileName}`)
    let ownEtag: string | null = null
    let downloaded = false
    for (const file of Array.from(deviceFiles).sort()) {
      const res = await client.getText(`/${file}`)
      if (!res) continue
      if (file === `${DEVICES_DIR}/${ownFileName}`) {
        ownEtag = res.etag
        continue
      }
      const decoded = decodeRemoteSyncFile(res.text, options.passphrase ?? null)
      if (!decoded.ok) {
        finishRun(db, runId, 'failed', new Date().toISOString(), undefined, decoded.error)
        return { ok: false, mode: 'webdav', skippedReason: decoded.needsPassphrase ? 'no_passphrase' : undefined, error: decoded.error }
      }
      remoteEnvelopes.push(decoded.envelope)
      downloaded = true
    }

    const { merged, stats } = mergeManyLocalSyncEnvelopes(localEnvelope, remoteEnvelopes)
    applyLocalSyncEnvelope(db, merged, {
      now: nowIso,
      workspace: workspaceSlice,
      ...(options.writeWorkspace
        ? {
            onWorkspaceMerged: (next) => {
              if (next.changed) {
                options.writeWorkspace?.({
                  savedArticles: next.savedArticles,
                  trackings: next.trackings,
                })
              }
            },
          }
        : {}),
    })

    const ownEnvelope: LocalSyncEnvelope = { ...merged, deviceId, exportedAt: nowIso }
    const ownBody = serializeSyncEnvelope(ownEnvelope, options.passphrase ?? null)
    const putOwn = await client.putText(`/${DEVICES_DIR}/${ownFileName}`, ownBody, {
      ifMatch: ownEtag,
    })
    if (!putOwn.ok) {
      finishRun(db, runId, 'failed', new Date().toISOString(), stats, putOwn.error)
      return {
        ok: false,
        mode: 'webdav',
        stats,
        ...(putOwn.conflict ? { skippedReason: 'conflict' as const } : {}),
        error: putOwn.error,
      }
    }

    const nextManifest: SyncManifest = {
      schema: 1,
      updatedAt: nowIso,
      devices: Array.from(
        new Map(
          [
            ...(manifest?.devices ?? []),
            { deviceId: safeDeviceFileName(deviceId), file: `${DEVICES_DIR}/${ownFileName}`, updatedAt: nowIso },
          ].map((d) => [d.file, d]),
        ).values(),
      ),
    }
    const putManifest = await client.putText(`/${MANIFEST_FILE}`, JSON.stringify(nextManifest, null, 2), {
      ifMatch: manifestRes?.etag ?? null,
    })
    if (!putManifest.ok) {
      finishRun(db, runId, 'failed', new Date().toISOString(), stats, putManifest.error)
      return {
        ok: false,
        mode: 'webdav',
        stats,
        ...(putManifest.conflict ? { skippedReason: 'conflict' as const } : {}),
        error: putManifest.error,
      }
    }

    finishRun(db, runId, 'completed', nowIso, stats)
    return {
      ok: true,
      mode: 'webdav',
      stats,
      uploaded: true,
      downloaded,
      ...(putOwn.etag ? { etag: putOwn.etag } : {}),
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    finishRun(db, runId, 'failed', new Date().toISOString(), undefined, message)
    return { ok: false, mode: 'webdav', error: message }
  }
}
