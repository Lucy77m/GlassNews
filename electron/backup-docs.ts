import type { DatabaseSync } from 'node:sqlite'
import type { GlassNewsBackupV4 } from './backup-types'

/** Local documents are the one part of a backup with a cap. Export, preview and restore all count through here. */
export const MAX_BACKUP_DOCS = 50
export const MAX_BACKUP_DOC_BYTES = 10 * 1024 * 1024

export interface BackupDocCoverage {
  total: number
  included: number
  skippedByCount: number
  skippedBySize: number
}

export function selectBackupDocs<T extends { blocks_json: string; plain_text: string }>(rows: T[], total = rows.length): BackupDocCoverage & { docs: T[] } {
  const candidates = rows.slice(0, MAX_BACKUP_DOCS)
  const docs: T[] = []
  let bytes = 0
  for (const row of candidates) {
    const size = Buffer.byteLength(row.blocks_json, 'utf8') + Buffer.byteLength(row.plain_text, 'utf8')
    if (bytes + size > MAX_BACKUP_DOC_BYTES) continue
    bytes += size
    docs.push(row)
  }
  return {
    docs, total, included: docs.length,
    skippedByCount: Math.max(0, total - candidates.length),
    skippedBySize: candidates.length - docs.length,
  }
}

/** Counts from another file are only trusted when they add up. */
export function parseDocCoverage(raw: unknown, included: number): BackupDocCoverage | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const { total, skippedByCount, skippedBySize, ...rest } = raw as Record<string, unknown>
  const counts = [total, skippedByCount, skippedBySize]
  if (rest.included !== included || !counts.every((n) => Number.isSafeInteger(n) && Number(n) >= 0)) return undefined
  if (total !== included + Number(skippedByCount) + Number(skippedBySize)) return undefined
  return { total: Number(total), included, skippedByCount: Number(skippedByCount), skippedBySize: Number(skippedBySize) }
}

export interface DocRestorePlan {
  /** A backup that never recorded documents says nothing about them, so the library's own are kept. */
  mode: 'keep' | 'replace'
  current: number
  restored: number
  /** Documents in this library that the backup does not contain and a restore would remove. */
  removed: number
  /** Missing in backups made before coverage was recorded. */
  coverage?: BackupDocCoverage
}

export function planDocRestore(db: DatabaseSync, backup: GlassNewsBackupV4): DocRestorePlan {
  const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'local_imported_docs'").get()
  const currentIds = hasTable ? db.prepare('SELECT id FROM local_imported_docs').all().map((row) => String(row.id)) : []
  const block = backup.data.r23
  if (!block || block.localImportedDocsMissing) return { mode: 'keep', current: currentIds.length, restored: 0, removed: 0 }
  const kept = new Set(selectBackupDocs(block.localImportedDocs).docs.map((doc) => doc.id))
  return {
    mode: 'replace', current: currentIds.length, restored: kept.size,
    removed: currentIds.filter((id) => !kept.has(id)).length,
    ...(block.localImportedDocsCoverage ? { coverage: block.localImportedDocsCoverage } : {}),
  }
}

/** Why documents were left out, or nothing when the backup holds them all. */
export function describeSkippedDocs(coverage: BackupDocCoverage): string {
  const reasons = [
    coverage.skippedByCount ? `${coverage.skippedByCount} 篇超过 ${MAX_BACKUP_DOCS} 篇上限` : '',
    coverage.skippedBySize ? `${coverage.skippedBySize} 篇超过合计 10 MiB 上限` : '',
  ].filter(Boolean)
  return reasons.length ? `本地文档共 ${coverage.total} 篇，收入 ${coverage.included} 篇，${reasons.join('，')}` : ''
}

export function describeDocRestore(plan: DocRestorePlan): string {
  if (plan.mode === 'keep') return `这份备份没有本地文档和纠偏记录，当前 ${plan.current} 篇文档保持不变`
  const removed = plan.removed ? `，其中 ${plan.removed} 篇不在备份里，会被移除` : ''
  const source = plan.coverage ? describeSkippedDocs(plan.coverage) : '这份备份没有记录导出时的文档总数，可能不完整'
  return [`本地文档 ${plan.current} → ${plan.restored}${removed}`, source && `备份内容：${source}`].filter(Boolean).join('\n')
}
