import type { LocalImportedDocMeta } from '@/contracts/r23'
import type { useI18n } from '@/i18n/useI18n'
import { formatDateZh } from '@/lib/format'

/** 内容日期、文件日期与导入日期含义不同，分别标明。 */
export function localDocDate(doc: LocalImportedDocMeta, t: ReturnType<typeof useI18n>['t']): string {
  if (doc.publishedAt) return formatDateZh(doc.publishedAt)
  const fileDate = doc.sourceMeta?.fileDate
  return typeof fileDate === 'string'
    ? t('r35.localDocs.fileDate', { date: formatDateZh(fileDate) })
    : t('r35.localDocs.importedAt', { date: formatDateZh(doc.updatedAt) })
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${bytes} B`
}
