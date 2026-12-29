import { StateLine } from '@/components/common/PaneState'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ListState } from '@/components/common/PaneState'
import type { WebWatchSource } from '@/contracts/r20'
import { useI18n } from '@/i18n/useI18n'
import { requestConfirm } from '@/lib/confirm-store'
import { getR20Bridge } from '@/platform/r20-bridge'

/** Saved page watches. A new `version` reads them again. */
export function WebWatchList({ version }: { version: number }) {
  const { t } = useI18n()
  const bridge = useMemo(() => getR20Bridge(), [])
  const [watches, setWatches] = useState<WebWatchSource[]>([])
  const [loadFailed, setLoadFailed] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!bridge) return
    try {
      setWatches(await bridge.webWatch.list())
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    }
  }, [bridge])

  useEffect(() => { void refresh() }, [refresh, version])

  const change = async (id: string, run: () => Promise<unknown>) => {
    setBusyId(id)
    setError(null)
    try {
      const result = await run() as { ok?: boolean; error?: string | null } | undefined
      if (result?.ok === false) setError(t('r20.webWatch.error', { error: result.error ?? '' }))
      await refresh()
    } catch (err) {
      setError(t('r20.webWatch.error', { error: err instanceof Error ? err.message : '' }))
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (watch: WebWatchSource) => {
    if (!bridge || !await requestConfirm({
      title: t('r31.confirm.deleteWebWatchTitle', { name: watch.name }),
      body: t('r31.confirm.deleteWebWatchBody'),
      confirmLabel: t('r20.webWatch.delete'),
      danger: true,
    })) return
    await change(watch.id, () => bridge.webWatch.remove(watch.id))
  }

  return (
    <section className="space-y-1.5">
      <h3 className="gn-meta font-semibold text-[var(--ink-muted)]">{t('r20.webWatch.existing')}</h3>
      {error && <p className="gn-field-error gn-meta" role="alert">{error}</p>}
      {loadFailed ? (
        <ListState kind="error" title={t('r31.sources.webWatchesFailed')} action={<EditorialButton onClick={() => void refresh()}>{t('common.retry')}</EditorialButton>}>
          {t('r31.state.localReadHint')}
        </ListState>
      ) : watches.length === 0 ? (
        <StateLine kind="empty" title={t('r20.webWatch.empty')} />
      ) : (
        <ul className="space-y-1.5">
          {watches.map((watch) => (
            <li key={watch.id} className="flex flex-wrap items-center gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="gn-caption truncate font-medium text-[var(--ink)]">{watch.name}</p>
                <p className="gn-meta truncate text-[var(--ink-subtle)]">{watch.pageUrl} · {t('r20.webWatch.itemsCount', { count: watch.itemCount })}</p>
                {watch.lastError && <p className="gn-meta text-[var(--vermilion)]">{watch.lastError}</p>}
              </div>
              <label className="gn-caption flex items-center gap-1 text-[var(--ink-muted)]">
                <input type="checkbox" checked={watch.enabled} disabled={busyId === watch.id}
                  onChange={() => bridge && void change(watch.id, () => bridge.webWatch.update(watch.id, { enabled: !watch.enabled }))} />
                <span>{t('r20.searchWatch.enabled')}</span>
              </label>
              <EditorialButton disabled={busyId === watch.id} onClick={() => bridge && void change(watch.id, () => bridge.webWatch.syncNow(watch.id))}>
                {busyId === watch.id ? t('r20.webWatch.syncing') : t('r20.webWatch.syncNow')}
              </EditorialButton>
              <EditorialButton variant="ghost" disabled={busyId === watch.id} onClick={() => void remove(watch)}>{t('r20.webWatch.delete')}</EditorialButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
