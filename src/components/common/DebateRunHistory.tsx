import type { BackendDebateRun } from '@/contracts/backend'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'
import { EditorialButton } from './EditorialButton'
import { StateLine } from './PaneState'

/** Earlier runs of one topic: a failed one says why, a finished one can be shown again. */
export function DebateRunHistory({ runs, onRestore, onReload, className }: {
  runs?: BackendDebateRun[]
  onRestore?: (run: BackendDebateRun) => void
  /** Given when the saved runs could not be read. */
  onReload?: () => void
  className?: string
}) {
  const { t, locale } = useI18n()
  if (onReload) {
    return (
      <div className={cn('border-[var(--rule)]', className)}>
        <StateLine kind="error" title={t('r31.aiDesk.debateHistoryFailed')} action={<EditorialButton size="sm" onClick={onReload}>{t('common.retry')}</EditorialButton>}>
          {t('r31.state.localReadHint')}
        </StateLine>
      </div>
    )
  }
  if (!runs?.length) return null
  return (
    <section className={cn('border-[var(--rule)]', className)} aria-label={t('common.studyAndJudgeOperationHistory')}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('common.recentlyRun')}</h2>
        <span className="gn-meta tabular-nums text-[var(--ink-subtle)]">{runs.length}{' '}{t('common.strip')}</span>
      </div>
      <ul className="mt-1 divide-y divide-[var(--rule)]">
        {runs.slice(0, 6).map((run) => {
          const completed = run.status === 'completed'
          const failed = run.status === 'failed'
          return (
            <li key={run.id} className="py-2">
              <div className="gn-meta flex items-center justify-between gap-2">
                <span className="truncate font-medium text-[var(--ink)]">{run.model}</span>
                <span className={cn('shrink-0', failed ? 'text-[var(--vermilion)]' : 'text-[var(--ink-muted)]')}>
                  {completed ? t('common.completed') : failed ? t('common.fail') : t('common.inProgress')}
                </span>
              </div>
              <div className="gn-meta mt-1 flex items-center justify-between gap-2 tabular-nums text-[var(--ink-subtle)]">
                <span>{new Date(run.completedAt ?? run.startedAt).toLocaleString(locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                <span>{run.durationMs == null ? '—' : `${(run.durationMs / 1000).toFixed(1)}s`}</span>
              </div>
              {failed && (
                <p className="gn-meta mt-1 line-clamp-2 text-[var(--vermilion)]">
                  {run.errorCode ?? 'provider_request'} · {run.errorMessage ?? t('common.researchAndJudgmentFailed')}
                </p>
              )}
              {completed && onRestore && (
                <EditorialButton variant="ghost" size="sm" className="mt-1 -ml-2" onClick={() => onRestore(run)}>{t('common.restoreThisResult')}</EditorialButton>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
