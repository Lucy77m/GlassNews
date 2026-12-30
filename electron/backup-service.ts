import { dialog, type BrowserWindow } from 'electron'
import type { DatabaseSync } from 'node:sqlite'
import { getDatabase } from './backend/database'
import { conflicts } from './backend/backup-evidence'
import { countMappedIds } from './backend/backup-remap'
import { describeDocRestore, planDocRestore } from './backup-docs'
import { readBackupFile, serializeBackup, type BackupFileProblem } from './backup-file'
import { atomicWriteUtf8 } from './backup-sanitize'
import { buildFullWorkspaceBackup } from './backup-export'
import { restoreFullWorkspaceBackupPayload, validateBackupPayload } from './backup-import'
import { importMobileBackupSubset, isMobileBackupV4 } from './backup-mobile-subset'
import {
  summarizeBackupCounts,
  type BackupExportResult,
  type BackupImportResult,
  type RestoreOptions,
} from './backup-types'

export * from './backup-types'
export {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  SUPPORTED_BACKUP_SCHEMA_VERSIONS,
  MAX_BACKUP_FILE_BYTES,
  sanitizeBackupUrl,
  redactWebhookUrls,
  stripSecretsDeep,
} from './backup-sanitize'
export { buildFullWorkspaceBackup } from './backup-export'
export { summarizeBackupCounts } from './backup-types'
export {
  validateBackupPayload,
  recoverPendingRestore,
  restoreFullWorkspaceBackupPayload,
} from './backup-import'

/**
 * 备份服务门面（≤350 行）：仅保留文件读写与系统对话框编排，
 * 具体类型/脱敏/导出/校验恢复分别位于 backup-types / backup-sanitize / backup-export / backup-import。
 */

export function exportFullWorkspaceBackupToFile(
  filePath: string,
  dbInstance?: DatabaseSync,
): BackupExportResult {
  try {
    const backup = buildFullWorkspaceBackup(dbInstance)
    const { text, bytes } = serializeBackup(backup)
    atomicWriteUtf8(filePath, text)
    const coverage = backup.data.r23?.localImportedDocsCoverage
    return {
      ok: true,
      filePath,
      bytes,
      counts: summarizeBackupCounts(backup),
      ...(coverage && coverage.total > coverage.included ? { skippedDocs: coverage.total - coverage.included } : {}),
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : '导出全量工作台备份失败',
    }
  }
}

const FILE_ERRORS: Record<BackupFileProblem, string> = {
  missing: '所选备份文件不存在',
  too_large: '备份文件超过 50 MB 上限，已拒绝导入',
  unreadable: '无法解析备份文件，请确认文件为合法 JSON',
}

export function restoreFullWorkspaceBackupFromFile(
  filePath: string,
  options: RestoreOptions = {},
): BackupImportResult {
  const file = readBackupFile(filePath)
  if (!file.ok) return { ok: false, error: FILE_ERRORS[file.problem] }
  const result = restoreFullWorkspaceBackupPayload(file.payload, options)
  return { ...result, filePath }
}

export async function exportBackupWithDialog(
  parentWindow?: BrowserWindow,
): Promise<BackupExportResult> {
  const dateTag = new Date().toISOString().slice(0, 10)
  const options: Electron.SaveDialogOptions = {
    title: '导出 GlassNews 全量工作台备份',
    defaultPath: `glassnews-backup-${dateTag}.json`,
    filters: [{ name: 'GlassNews 备份文件 (*.json)', extensions: ['json'] }],
  }
  const picked = parentWindow
    ? await dialog.showSaveDialog(parentWindow, options)
    : await dialog.showSaveDialog(options)
  if (picked.canceled || !picked.filePath) {
    return { ok: false, canceled: true }
  }
  return exportFullWorkspaceBackupToFile(picked.filePath)
}

export async function importBackupWithDialog(
  parentWindow?: BrowserWindow,
  beforeRestore?: () => Promise<void>,
): Promise<BackupImportResult> {
  const options: Electron.OpenDialogOptions = {
    title: '选择 GlassNews 备份文件',
    properties: ['openFile'],
    filters: [{ name: 'GlassNews 备份文件 (*.json)', extensions: ['json'] }],
  }
  const picked = parentWindow
    ? await dialog.showOpenDialog(parentWindow, options)
    : await dialog.showOpenDialog(options)
  if (picked.canceled || !picked.filePaths?.[0]) {
    return { ok: false, canceled: true }
  }
  try {
    const file = readBackupFile(picked.filePaths[0])
    if (!file.ok) return { ok: false, error: FILE_ERRORS[file.problem] }
    const { payload } = file
    if (isMobileBackupV4(payload)) {
      const preview = await dialog.showMessageBox({
        type: 'question', buttons: ['取消', '导入共有数据'], defaultId: 0, cancelId: 0,
        message: '将仅从手机版备份导入兼容的数据，不替换当前工作台',
        detail: '支持订阅与分组、收藏、关注、已读、高亮、播放进度、周报与选题单。保留桌面已有记录；不导入设置、凭据、自动规则或监测配置。',
      })
      if (preview.response !== 1) return { ok: false, canceled: true }
      await beforeRestore?.()
      return importMobileBackupSubset(payload)
    }
    const result = validateBackupPayload(payload)
    if (!result.ok) return result
    const db = getDatabase()
    const data = result.backup.data
    const e = data.evidence
    const undoless = data.r23?.topicCurationOverrides.filter((o) => o.kind === 'merge' && o.active && !o.undo?.movedSourceIds).length ?? 0
    const preview = await dialog.showMessageBox({
      type:'warning', buttons:['取消','恢复工作台'], defaultId:0,cancelId:0,
      message:'替换当前工作台，保留本地新闻缓存？',
      detail: [
        '将先创建回滚快照。订阅 '+db.prepare('SELECT COUNT(*) n FROM feeds').get()?.n+' → '+data.feeds.length,
        '研判 '+data.debateRuns.length+' · 推演 '+data.swarmRuns.length+' · 访谈 '+data.swarmInterviews.length,
        e ? '关联专题 '+e.topics.length+' · 来源 '+e.sources.length+' · 冲突另存 '+countMappedIds(conflicts(db,e)) : '旧版备份缺少关联新闻，部分历史可能无法回溯',
        describeDocRestore(planDocRestore(db, result.backup)),
        undoless ? `${undoless} 条专题合并没有来源清单，恢复后无法撤销` : '',
        '不包含离线正文和配图。'
      ].filter(Boolean).join('\n')
    })
    if (preview.response !== 1) return {ok:false,canceled:true}
    await beforeRestore?.()
    return restoreFullWorkspaceBackupPayload(payload)
  } catch (error) { return {ok:false,error:String(error)} }
}
