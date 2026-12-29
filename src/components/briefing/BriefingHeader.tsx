import { Newspaper, RefreshCw, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
import { formatRelativeTimeZh } from '@/lib/format'
import { startBriefingListening } from '@/lib/audio-queues'
import { BriefingExportActions } from './BriefingExportActions'
import type { BriefingExportTarget } from './briefing-exports'
import { briefingToday } from './use-daily-briefing'

type BriefingHeaderProps = Omit<BriefingExportTarget, 't'> & {
  loading: boolean
  refresh: () => Promise<void>
  onClose: () => void
}

export function BriefingHeader({ loading, refresh, onClose, ...target }: BriefingHeaderProps) {
  const { t } = useI18n()
  const { briefing, tab, selectedDate, onToast } = target
  const dateSuffix = briefing ? ' · ' + briefing.dateKey : ''
  const status = briefing ? t('modals.generatedIn', { v0: formatRelativeTimeZh(briefing.generatedAt) }) : t('modals.loading')
  const refreshLabel = selectedDate && selectedDate !== briefingToday() ? t('modals.returnToToday') : t('modals.refreshOverview')

  function listen() {
    if (!briefing) return
    if (!startBriefingListening(briefing, t('r20.audio.queueBriefing'))) onToast(t('r20.audio.noSegments'), 'warning')
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule)] px-6 py-4">
      <div className="flex items-center gap-2.5">
        <Newspaper size={16} className="text-[var(--accent)]" aria-hidden="true" />
        <div>
          <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('modals.todaySQuickFacts2')}{dateSuffix}</h1>
          <p className="gn-meta text-[var(--ink-subtle)]">{t('modals.summaryOfLocalZeroAi')}{' '}{status}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <EditorialButton variant="secondary" size="sm" icon={<RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />}
          disabled={loading} onClick={() => void refresh()}>{refreshLabel}</EditorialButton>
        <EditorialButton variant="secondary" size="sm" disabled={tab === 'weekly' || !briefing} onClick={listen}>
          {t('r20.audio.listenBriefing')}
        </EditorialButton>
        <BriefingExportActions {...target} />
        <EditorialButton type="button" onClick={onClose} aria-label={t('modals.closeTodaySSnapshot')} variant="icon" className="size-7"><X size={14} /></EditorialButton>
      </div>
    </div>
  )
}
