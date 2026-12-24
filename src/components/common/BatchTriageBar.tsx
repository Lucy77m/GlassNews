import { FolderPlus, HardDriveDownload } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { ToastFn } from '@/lib/toast-store'
import { getR21Bridge } from '@/platform/r21-bridge'
import { useI18n } from '@/i18n/useI18n'

/** Marks older entries read in the local store and reports how many changed. */
export function useBatchRead(onToast: ToastFn | undefined, onDone: () => void) {
  const { t } = useI18n()
  return async (scope: 'older_than_24h' | 'older_than_7d') => {
    const bridge = getR21Bridge()
    if (!bridge) return
    const res = await bridge.stats.batchMarkRead({ scope })
    if (res.ok) {
      onToast?.(t('r21.batch.done', { count: res.affected }), 'success')
      onDone()
    } else {
      onToast?.(res.error ?? t('r21.batch.failed'), 'error')
    }
  }
}

interface OrganizeActionBarProps {
  selectedKeys: string[]
  onToast?: ToastFn
  onDone?: () => void
  onExit: () => void
}

/** R21：整理模式多选批操作条（标已读 / 加入选题单 / 离线缓存）。 */
export function OrganizeActionBar({ selectedKeys, onToast, onDone, onExit }: OrganizeActionBarProps) {
  const { t } = useI18n()
  const none = selectedKeys.length === 0
  const run = async (action: 'read' | 'dossier' | 'offline') => {
    const bridge = getR21Bridge()
    if (!bridge || none) return
    const res = await (action === 'read'
      ? bridge.stats.batchMarkRead({ scope: 'all', itemKeys: selectedKeys })
      : action === 'dossier'
        ? bridge.stats.batchAddToDossier({ itemKeys: selectedKeys })
        : bridge.stats.batchOfflineCache({ itemKeys: selectedKeys }))
    const done = t(action === 'dossier' ? 'r21.batch.doneDossier' : 'r21.batch.done', { count: res.affected })
    onToast?.(res.ok ? done : (res.error ?? t('r21.batch.failed')), res.ok ? 'success' : 'error')
    onDone?.()
  }
  return (
    <div className="flex flex-wrap items-center gap-1 rounded-[var(--r-sm)] bg-[var(--surface-subtle)] px-2 py-1" data-r21-organize-bar="">
      <span className="gn-meta font-semibold text-[var(--ink)]">{t('r21.batch.selected', { count: selectedKeys.length })}</span>
      <EditorialButton variant="ghost" disabled={none} onClick={() => void run('read')}>{t('r21.batch.markSelectedRead')}</EditorialButton>
      <EditorialButton variant="ghost" disabled={none} icon={<FolderPlus size={14} />} onClick={() => void run('dossier')}>{t('r21.batch.addToDossier')}</EditorialButton>
      <EditorialButton variant="ghost" disabled={none} icon={<HardDriveDownload size={14} />} onClick={() => void run('offline')}>{t('r21.batch.offlineCache')}</EditorialButton>
      <EditorialButton variant="ghost" className="ml-auto" onClick={onExit}>{t('r21.batch.exitOrganize')}</EditorialButton>
    </div>
  )
}
