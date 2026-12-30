import { existsSync, readFileSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { writeAtomicFile } from './atomic-file'
import { serializeBackup } from './backup-file'

/**
 * R23 定时滚动本地自动备份（默认关闭）。
 * - 仅写零密钥 Backup v4 快照（由调用方注入的 buildBackup 生成，须为 v4 且已剥离凭据）；
 * - 保存至 `userData/auto-backups/`，默认滚动保留最近 5 份；
 * - 原子重命名写入（复用 atomic-file）；
 * - 便携版与测试态自动跳过。
 * 本模块零 Electron 依赖，便于纯 Node 单测。
 */

export const AUTO_BACKUP_DIR_NAME = 'auto-backups'
export const AUTO_BACKUP_PREFIX = 'glassnews-auto-'
export const AUTO_BACKUP_KEEP_DEFAULT = 5
export const AUTO_BACKUP_KEEP_MIN = 3
export const AUTO_BACKUP_KEEP_MAX = 20

const DAY_MS = 24 * 60 * 60 * 1000

export interface AutoBackupSettingsLike {
  enabled?: boolean
  cadence?: 'daily' | 'weekly'
  keepCount?: number
  lastRunAt?: string
}

export interface AutoBackupDecision {
  run: boolean
  reason: 'disabled' | 'portable' | 'test' | 'not_due' | 'due' | 'invalid'
}

export interface AutoBackupRunOptions {
  settings: AutoBackupSettingsLike | undefined
  nowMs?: number
  isPortable?: boolean
  isTest?: boolean
  dir: string
  /** 返回零密钥 Backup v4 对象（调用方负责已剥离凭据）。 */
  buildBackup: () => unknown
  /** 备份成功后回写 settings.backup.autoBackup.lastRunAt（可选）。 */
  persistLastRun?: (iso: string) => void | Promise<void>
  /** Report only the failed operation, without serializing settings or private paths. */
  onLastRunWriteError?: () => void
  /** 原子写入注入点（默认 writeAtomicFile），便于单测。 */
  writeFile?: (path: string, serialize: () => string) => Promise<void>
  keepCount?: number
}

export interface AutoBackupRunResult {
  ran: boolean
  reason: AutoBackupDecision['reason']
  filePath?: string
  pruned: string[]
  /** Local documents left out by the caps. */
  skippedDocs?: number
  /** Why no backup was made. Older copies and the schedule are untouched. */
  error?: string
}

/** 归一化保留数量到 3–20，默认 5。 */
export function normalizeKeepCount(value: unknown): number {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return AUTO_BACKUP_KEEP_DEFAULT
  return Math.min(AUTO_BACKUP_KEEP_MAX, Math.max(AUTO_BACKUP_KEEP_MIN, Math.trunc(numeric)))
}

/** 判定本次是否应运行自动备份（默认关闭、便携版/测试态强制跳过、按日/周节流）。 */
export function decideAutoBackup(
  settings: AutoBackupSettingsLike | undefined,
  nowMs: number,
  isPortable: boolean,
  isTest: boolean,
): AutoBackupDecision {
  if (!settings || settings.enabled !== true) return { run: false, reason: 'disabled' }
  if (isPortable) return { run: false, reason: 'portable' }
  if (isTest) return { run: false, reason: 'test' }
  const interval = settings.cadence === 'weekly' ? 7 * DAY_MS : DAY_MS
  const last = Date.parse(String(settings.lastRunAt ?? ''))
  if (Number.isFinite(last)) {
    if (nowMs - last < interval) return { run: false, reason: 'not_due' }
  }
  return { run: true, reason: 'due' }
}

/** 生成带 ISO 时间戳、便于字典序排序的备份文件名。 */
export function autoBackupFileName(nowMs: number): string {
  return `${AUTO_BACKUP_PREFIX}${new Date(nowMs).toISOString().replace(/[:.]/g, '-')}.json`
}

/** 列出目录中的自动备份文件名（仅本前缀），按时间从新到旧排序。 */
export function listAutoBackupFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  try {
    return readdirSync(dir)
      .filter((name) => name.startsWith(AUTO_BACKUP_PREFIX) && name.endsWith('.json'))
      .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
  } catch {
    return []
  }
}

/** 计算超出保留数量、需要删除的旧备份（保留最新 keepCount 份）。 */
export function selectAutoBackupsToPrune(names: string[], keepCount: number): string[] {
  const sorted = [...names].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
  return sorted.slice(normalizeKeepCount(keepCount))
}

/** 删除超出保留数量的旧备份文件，返回被删除的文件名。 */
export function pruneAutoBackupFiles(dir: string, keepCount: number): string[] {
  const toPrune = selectAutoBackupsToPrune(listAutoBackupFiles(dir), keepCount)
  const removed: string[] = []
  for (const name of toPrune) {
    try {
      unlinkSync(join(dir, name))
      removed.push(name)
    } catch {
      // ignore individual delete failure
    }
  }
  return removed
}

function countSkippedDocs(payload: unknown): number {
  const coverage = settingsRecord(settingsRecord(settingsRecord(settingsRecord(payload).data).r23).localImportedDocsCoverage)
  return Math.max(0, Number(coverage.total) - Number(coverage.included)) || 0
}

/** 执行一次自动备份（在已判定 due 时调用）；成功写入后滚动裁剪并回写 lastRunAt。 */
export async function runAutoBackup(options: AutoBackupRunOptions): Promise<AutoBackupRunResult> {
  const nowMs = options.nowMs ?? Date.now()
  const decision = decideAutoBackup(options.settings, nowMs, options.isPortable === true, options.isTest === true)
  if (!decision.run) return { ran: false, reason: decision.reason, pruned: [] }

  const keepCount = normalizeKeepCount(options.keepCount ?? options.settings?.keepCount)
  const fileName = autoBackupFileName(nowMs)
  const filePath = join(options.dir, fileName)
  const write = options.writeFile ?? writeAtomicFile
  let skippedDocs = 0
  try {
    const payload = options.buildBackup()
    const { text } = serializeBackup(payload)
    await write(filePath, () => text)
    // Older copies are only given up once this one is known to be whole.
    if (!options.writeFile && readFileSync(filePath, 'utf8') !== text) {
      unlinkSync(filePath)
      throw new Error('写入后的备份内容不完整')
    }
    skippedDocs = countSkippedDocs(payload)
  } catch (error) {
    return { ran: false, reason: 'invalid', pruned: [], error: error instanceof Error ? error.message : String(error) }
  }
  const pruned = pruneAutoBackupFiles(options.dir, keepCount)
  if (options.persistLastRun) {
    try {
      await options.persistLastRun(new Date(nowMs).toISOString())
    } catch {
      // The atomic backup already exists. Do not treat a lastRunAt write error as data loss.
      try { options.onLastRunWriteError?.() } catch { /* diagnostics must not invalidate a written backup */ }
    }
  }
  return { ran: true, reason: 'due', filePath, pruned, ...(skippedDocs ? { skippedDocs } : {}) }
}

export interface AutoBackupRuntimeOptions {
  readSettings: () => unknown
  writeSettings: (settings: unknown) => void | Promise<void>
  dir: string
  buildBackup: () => unknown
  isPortable?: boolean
  isTest?: boolean
  nowMs?: () => number
  onLastRunWriteError?: () => void
}

function settingsRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

/**
 * 生产调度入口：每次从磁盘读取最新设置，合并回写 lastRunAt，并合并重叠 tick。
 * 便携版/测试态的跳过仍由 decideAutoBackup 统一执行。
 */
export function createAutoBackupRunner(options: AutoBackupRuntimeOptions): () => Promise<AutoBackupRunResult> {
  let inFlight: Promise<AutoBackupRunResult> | null = null
  let completedAt: string | undefined
  return () => {
    if (inFlight) return inFlight
    // Claim before consulting the storage so a synchronous read failure cannot strand the lock.
    inFlight = Promise.resolve().then(async () => {
      const root = settingsRecord(options.readSettings())
      const backup = settingsRecord(root.backup)
      const settings = settingsRecord(backup.autoBackup)
      const nowMs = options.nowMs?.() ?? Date.now()
      const persistedAt = Date.parse(String(settings.lastRunAt ?? ''))
      const lastRunAt = completedAt && !(persistedAt >= Date.parse(completedAt)) ? completedAt : settings.lastRunAt
      const result = await runAutoBackup({
        settings: { ...settings, lastRunAt: typeof lastRunAt === 'string' ? lastRunAt : undefined },
        nowMs,
        isPortable: options.isPortable,
        isTest: options.isTest,
        dir: options.dir,
        buildBackup: options.buildBackup,
        onLastRunWriteError: options.onLastRunWriteError,
        persistLastRun: async (iso) => {
          const latestRoot = settingsRecord(options.readSettings())
          const latestBackup = settingsRecord(latestRoot.backup)
          await options.writeSettings({
            ...latestRoot,
            backup: {
              ...latestBackup,
              autoBackup: { ...settingsRecord(latestBackup.autoBackup), lastRunAt: iso },
            },
          })
        },
      })
      // A successful file still honors the schedule if its lastRunAt metadata write failed.
      if (result.ran) completedAt = new Date(nowMs).toISOString()
      return result
    }).finally(() => { inFlight = null })
    return inFlight
  }
}
