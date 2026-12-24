import { CheckCheck, Clock, FolderPlus, HardDriveDownload } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { getR21Bridge } from '@/platform/r21-bridge'
import { useI18n } from '@/i18n/useI18n'

interface BatchReadButtonsProps {
  keys?: string[]
  onToast?: ToastFn
  onDone?: () => void
}

/** R21：紧凑批量标已读（全部当前列表 / 24h 前 / 7 天前），零玻璃宿主。 */
export function BatchReadButtons({ keys, onToast, onDone }: BatchReadButtonsProps) {
  const { t } = useI18n()
  const run = async (scope: 'all' | 'older_than_24h' | 'older_than_7d') => {
    const bridge = getR21Bridge()
    if (!bridge) return
    const res = await bridge.stats.batchMarkRead({
      scope,
      ...(scope === 'all' && keys && keys.length > 0 ? { itemKeys: keys } : {}),
    })
    if (res.ok) {
      onToast?.(t('r21.batch.done', { count: res.affected }), 'success')
      onDone?.()
    } else {
      onToast?.(res.error ?? t('r21.batch.failed'), 'error')
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-1" data-r21-batch-read="">
      <button
        type="button"
        className="gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] px-1.5 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--surface-tint)] hover:text-[var(--ink)]"
        onClick={() => void run('all')}
      >
        <CheckCheck size={12} aria-hidden />{t('r21.batch.markAllRead')}
      </button>
      <button
        type="button"
        className="gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] px-1.5 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--surface-tint)] hover:text-[var(--ink)]"
        onClick={() => void run('older_than_24h')}
      >
        <Clock size={12} aria-hidden />{t('r21.batch.markOlder24h')}
      </button>
      <button
        type="button"
        className="gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] px-1.5 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--surface-tint)] hover:text-[var(--ink)]"
        onClick={() => void run('older_than_7d')}
      >
        <Clock size={12} aria-hidden />{t('r21.batch.markOlder7d')}
      </button>
    </div>
  )
}

interface OrganizeActionBarProps {
  selectedKeys: string[]
  onToast?: ToastFn
  onDone?: () => void
}

/** R21：整理模式多选批操作条（标已读 / 加入选题单 / 离线缓存）。 */
export function OrganizeActionBar({ selectedKeys, onToast, onDone }: OrganizeActionBarProps) {
  const { t } = useI18n()
  const run = async (action: 'read' | 'dossier' | 'offline') => {
    const bridge = getR21Bridge()
    if (!bridge || selectedKeys.length === 0) return
    if (action === 'read') {
      const res = await bridge.stats.batchMarkRead({ scope: 'all', itemKeys: selectedKeys })
      onToast?.(res.ok ? t('r21.batch.done', { count: res.affected }) : (res.error ?? t('r21.batch.failed')), res.ok ? 'success' : 'error')
    } else if (action === 'dossier') {
      const res = await bridge.stats.batchAddToDossier({ itemKeys: selectedKeys })
      onToast?.(res.ok ? t('r21.batch.doneDossier', { count: res.affected }) : (res.error ?? t('r21.batch.failed')), res.ok ? 'success' : 'error')
    } else {
      const res = await bridge.stats.batchOfflineCache({ itemKeys: selectedKeys })
      onToast?.(res.ok ? t('r21.batch.done', { count: res.affected }) : (res.error ?? t('r21.batch.failed')), res.ok ? 'success' : 'error')
    }
    onDone?.()
  }
  return (
    <div className="flex flex-wrap items-center gap-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-1" data-r21-organize-bar="">
      <span className="gn-meta font-semibold text-[var(--ink)]">{t('r21.batch.selected', { count: selectedKeys.length })}</span>
      <button type="button" disabled={selectedKeys.length === 0} className="gn-meta cursor-pointer rounded-[var(--r-sm)] border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-40" onClick={() => void run('read')}>
        {t('r21.batch.markSelectedRead')}
      </button>
      <button type="button" disabled={selectedKeys.length === 0} className="gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-40" onClick={() => void run('dossier')}>
        <FolderPlus size={11} aria-hidden />{t('r21.batch.addToDossier')}
      </button>
      <button type="button" disabled={selectedKeys.length === 0} className="gn-meta inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-sm)] border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-40" onClick={() => void run('offline')}>
        <HardDriveDownload size={11} aria-hidden />{t('r21.batch.offlineCache')}
      </button>
    </div>
  )
}
