import { useEffect, useMemo, useState } from 'react'
import type { PredictionCapsule } from '@/contracts/glassnews'
import { resolveReviewBucket, sortCapsulesByUrgency } from '@/lib/review-queue'
import { countLedgerBuckets, filterLedgerCapsules, type LedgerQueueFilter, type VerifiedSubFilter } from './LedgerModel'

export function useLedgerQueue({
  capsules, initialQueueFilter, queueFilterToken, resetSelectionEditor,
}: {
  capsules: PredictionCapsule[]
  initialQueueFilter: LedgerQueueFilter
  queueFilterToken: number
  resetSelectionEditor: () => void
}) {
  const [queueFilter, setQueueFilter] = useState<LedgerQueueFilter>(initialQueueFilter)
  const [verifiedSubFilter, setVerifiedSubFilter] = useState<VerifiedSubFilter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(capsules[0]?.id ?? null)
  const [now, setNow] = useState(() => new Date())

  function selectCapsule(id: string | null) {
    setSelectedId(id)
    resetSelectionEditor()
  }

  const [prevQueueFilterToken, setPrevQueueFilterToken] = useState(queueFilterToken)
  if (prevQueueFilterToken !== queueFilterToken) {
    setPrevQueueFilterToken(queueFilterToken)
    if (queueFilterToken > 0) {
      setQueueFilter(initialQueueFilter)
      setVerifiedSubFilter('all')
    }
  }

  useEffect(() => {
    const refresh = () => setNow(new Date())
    const timer = window.setInterval(refresh, 60_000)
    window.addEventListener('focus', refresh)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [])

  const sortedCapsules = useMemo(
    () => sortCapsulesByUrgency(capsules, now),
    [capsules, now],
  )

  const bucketCounts = useMemo(() => countLedgerBuckets(sortedCapsules, now), [sortedCapsules, now])
  const filtered = useMemo(
    () => filterLedgerCapsules(sortedCapsules, queueFilter, verifiedSubFilter, now),
    [sortedCapsules, queueFilter, verifiedSubFilter, now],
  )

  if (filtered.length === 0) {
    if (selectedId !== null) setSelectedId(null)
  } else if (!selectedId || !filtered.some((c) => c.id === selectedId)) {
    selectCapsule(filtered[0].id)
  }

  const selected = selectedId ? filtered.find((c) => c.id === selectedId) ?? null : null
  const selectedOrdinal = selected ? capsules.findIndex((c) => c.id === selected.id) + 1 : 0
  const selectedBucket = selected ? resolveReviewBucket(selected, now) : null

  return { queueFilter, setQueueFilter, verifiedSubFilter, setVerifiedSubFilter,
    bucketCounts, filtered, selected, selectedOrdinal, selectedBucket, selectCapsule, now }
}
