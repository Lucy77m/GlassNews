import { StateLine } from '@/components/common/PaneState'
import { useEffect, useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
import { selectContinueReading, type ContinueReadingEntry } from '@/lib/continue-reading'
import { useRequestScope } from '@/lib/use-request-scope'
import { getPlatformAdapter } from '@/platform'
import { getR23Bridge } from '@/platform/r23-bridge'

type Props = {
  revision: string
  recordHistory: boolean
  onResume: (entry: ContinueReadingEntry, trigger: HTMLButtonElement) => void
  beforeChange: (entry: ContinueReadingEntry) => void
}

export function ContinueReadingPanel({ revision, recordHistory, onResume, beforeChange }: Props) {
  const { t } = useI18n()
  const scope = useRequestScope()
  const [rows, setRows] = useState<ContinueReadingEntry[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [operationError, setOperationError] = useState(false)
  const [working, setWorking] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const retry = () => setRefresh((value) => value + 1)

  useEffect(() => {
    let cancelled = false
    const current = scope.begin()
    setStatus('loading')
    const load = async () => {
      try {
        const history = recordHistory ? getR23Bridge()?.readingHistory : undefined
        const labels = history?.list({ limit: 200 }).then((result) => result.ok ? result.items : []).catch(() => [])
        const [progress, titles] = await Promise.all([getPlatformAdapter().readingProgress.list(500), labels])
        if (cancelled) return
        if (!current()) return
        setRows(selectContinueReading(progress, titles))
        setStatus('ready')
      } catch {
        if (cancelled) return
        if (current()) setStatus('failed')
      }
    }
    void load()
    return () => { cancelled = true }
  }, [scope, revision, refresh, recordHistory])

  const change = async (entry: ContinueReadingEntry, action: 'complete' | 'remove') => {
    const current = scope.begin()
    setWorking(true)
    setOperationError(false)
    try {
      beforeChange(entry)
      const result = await getPlatformAdapter().readingProgress.save({
        action,
        articleUrl: entry.progress.articleUrl,
        expectedUpdatedAt: entry.progress.updatedAt,
      })
      if (!scope.active()) return
      if (!result) setOperationError(true)
      else if (current()) setRows((items) => items.filter(({ progress }) => progress.normalizedUrl !== entry.progress.normalizedUrl))
    } catch {
      if (scope.active()) setOperationError(true)
    } finally {
      scope.finish(setWorking)
      if (scope.active()) retry()
    }
  }

  return (
    <section className="shrink-0 border-b border-[var(--rule)] px-4 py-3" aria-labelledby="r30-continue-reading"
      data-continue-reading="" aria-busy={status === 'loading' || working}>
      <h2 id="r30-continue-reading" className="gn-caption mb-1 font-semibold">{t('r30.reading.continue')}</h2>
      {operationError && <p className="gn-meta mb-1 text-[var(--vermilion)]" role="alert">{t('r30.reading.updateFailed')}</p>}
      {status === 'failed' ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="gn-meta text-[var(--vermilion)]" role="alert">{t('r30.reading.loadFailed')}</p>
          <EditorialButton size="sm" onClick={retry}>{t('common.retry')}</EditorialButton>
        </div>
      ) : rows.length ? (
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {rows.map((entry) => {
            const percent = Math.round(entry.progress.scrollRatio * 100)
            return (
              <li className="w-56 shrink-0 rounded-[var(--r-sm)] border border-[var(--rule)] p-2" key={entry.progress.normalizedUrl}>
                <EditorialButton type="button" variant="link" className="gn-meta w-full truncate text-start font-semibold underline-offset-2 hover:underline"
                  disabled={working} onClick={(event) => onResume(entry, event.currentTarget)} title={entry.source.title} data-continue-open="">
                  {entry.source.title}
                </EditorialButton>
                <div className="flex items-center gap-1">
                  <progress max={100} value={percent} aria-label={t('common.readingProgress')} className="h-1 min-w-0 flex-1 accent-[var(--accent)]" />
                  <span className="gn-meta tabular-nums">{percent}%</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  <EditorialButton size="sm" variant="ghost" data-continue-complete="" disabled={working || status === 'loading'}
                    onClick={() => void change(entry, 'complete')}>{t('r30.reading.complete')}</EditorialButton>
                  <EditorialButton size="sm" variant="ghost" data-continue-remove="" disabled={working || status === 'loading'}
                    onClick={() => void change(entry, 'remove')}>{t('r30.reading.remove')}</EditorialButton>
                </div>
              </li>
            )
          })}
        </ul>
      ) : <StateLine kind={status === 'loading' ? 'loading' : 'empty'} title={t(status === 'loading' ? 'common.loading' : 'r30.reading.empty')} />}
    </section>
  )
}
