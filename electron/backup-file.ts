import { existsSync, readFileSync, statSync } from 'node:fs'
import { MAX_BACKUP_FILE_BYTES } from './backup-sanitize'

const BLOCK_LABELS: Record<string, string> = {
  settings: '设置', workspace: '工作台', feeds: '订阅', debateRuns: '研判', githubTrackedRepos: 'GitHub 追踪',
  githubRepoSnapshots: 'GitHub 走势', readItems: '已读', articleHighlights: '高亮', readingProgress: '阅读进度',
  dailyBriefings: '晨报', swarmRuns: '推演', swarmInterviews: '访谈', evidence: '关联新闻', dossiers: '选题单',
  r20: '监测与副驾驶', r21: '同步与周报', r23: '本地文档与搜索',
}
const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`

function largestBlocks(backup: unknown): string {
  const data = backup && typeof backup === 'object' && 'data' in backup ? backup.data : undefined
  if (!data || typeof data !== 'object') return ''
  return Object.entries(data)
    .map(([key, value]) => ({ key, bytes: Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8') }))
    .sort((a, b) => b.bytes - a.bytes).slice(0, 3)
    .map(({ key, bytes }) => `${BLOCK_LABELS[key] ?? key} ${megabytes(bytes)}`).join('、')
}

/** The exact text both writers put on disk. Anything the importer would refuse is refused here first. */
export function serializeBackup(backup: unknown, maxBytes = MAX_BACKUP_FILE_BYTES): { text: string; bytes: number } {
  const text = JSON.stringify(backup, null, 2)
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes > maxBytes) {
    const blocks = largestBlocks(backup)
    throw new Error(`备份有 ${megabytes(bytes)}，超过 ${megabytes(maxBytes)} 上限，没有写入文件${blocks ? `。占用最多的是 ${blocks}` : ''}`)
  }
  return { text, bytes }
}

export type BackupFileProblem = 'missing' | 'too_large' | 'unreadable'

/** Reads a backup file, or says why it cannot be used. */
export function readBackupFile(filePath: string): { ok: true; payload: unknown } | { ok: false; problem: BackupFileProblem } {
  if (!existsSync(filePath)) return { ok: false, problem: 'missing' }
  try {
    if (statSync(filePath).size > MAX_BACKUP_FILE_BYTES) return { ok: false, problem: 'too_large' }
    return { ok: true, payload: JSON.parse(readFileSync(filePath, 'utf8')) as unknown }
  } catch {
    return { ok: false, problem: 'unreadable' }
  }
}
