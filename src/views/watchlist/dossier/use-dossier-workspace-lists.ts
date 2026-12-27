import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DossierStatus, DossierSummary } from '@/contracts/dossier'
import { consumePendingDossierId, peekPendingDossierId, subscribeOpenDossier } from '@/lib/watchlist-intent'
import { expectDossierValue, requireDossierBridge } from './use-dossier-action'
import { useDossierRead } from './use-dossier-read'

export function useDossierWorkspaceLists() {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<DossierStatus | 'all'>('all')
  const [selectedId, setSelectedId] = useState(() => peekPendingDossierId() ?? '')
  useEffect(() => {
    consumePendingDossierId()
    return subscribeOpenDossier((id) => {
      consumePendingDossierId()
      setSelectedId(id)
    })
  }, [])
  const search = query.trim()
  const readRows = useCallback(() => requireDossierBridge().list({
    status: filter, query: search || undefined, limit: 100,
  }), [filter, search])
  const reconcileSelection = useCallback((rows: DossierSummary[]) => setSelectedId((previous) =>
    rows.some((row) => row.id === previous) ? previous : rows[0]?.id ?? '',
  ), [])
  const list = useDossierRead(JSON.stringify([filter, search]), readRows, reconcileSelection)
  const readPacket = useCallback(async () => {
    const next = expectDossierValue(await requireDossierBridge().getPacket(selectedId))
    if (next.dossier.id !== selectedId) throw new Error('Wrong dossier packet')
    return next
  }, [selectedId])
  const details = useDossierRead(selectedId, readPacket, undefined, Boolean(selectedId))
  const latestList = useRef({ reload: list.reload, filtered: false })
  useLayoutEffect(() => {
    latestList.current = { reload: list.reload, filtered: filter !== 'all' || Boolean(search) }
  }, [list.reload, filter, search])

  function reloadList() { void latestList.current.reload() }
  function revealCreated(id: string) {
    setSelectedId(id)
    if (!latestList.current.filtered) reloadList()
    else { setQuery(''); setFilter('all') }
  }
  return { query, filter, selectedId, setQuery, setFilter, setSelectedId, list, details, reloadList, revealCreated }
}
