import { useCallback, useEffect, useState } from 'react'
import type { DailyBriefing, DailyBriefingQuery, DailyBriefingSummary } from '@/contracts/r8'
import { useRequestScope } from '@/lib/use-request-scope'
import { getPlatformAdapter } from '@/platform'

type BriefingEdition = 'current' | 'all'

export function briefingToday() {
  return new Date().toLocaleDateString('sv-SE')
}

export function useDailyBriefing(scopeAtOpen: DailyBriefingQuery) {
  // Keep the original category context while background topic updates occur.
  const [categoryQuery] = useState(() => scopeAtOpen)
  const [edition, setEdition] = useState<BriefingEdition>(categoryQuery.category === 'all' ? 'all' : 'current')
  const [requestedDate, setRequestedDate] = useState('')
  const [summaries, setSummaries] = useState<DailyBriefingSummary[]>([])
  const [briefing, setBriefing] = useState<DailyBriefing | null>(null)
  const [selectedDate, setSelectedDate] = useState('')
  const [loading, setLoading] = useState(true)
  const [dailyFailed, setDailyFailed] = useState(false)
  const daily = useRequestScope()

  const load = useCallback(async (dateKey?: string, force = false) => {
    const valid = daily.begin()
    setDailyFailed(false)
    setLoading(true)
    setBriefing(null)
    try {
      const api = getPlatformAdapter().briefing
      const today = briefingToday()
      const isToday = !dateKey || dateKey === today
      const scoped = edition === 'current' && isToday
      const [list, existing] = await Promise.all([
        api.list(14),
        scoped || (isToday && force) ? api.generate(scoped ? categoryQuery : undefined) : api.get(dateKey || today),
      ])
      if (!valid()) return
      setSummaries(list)
      if (existing) {
        setBriefing(existing)
        setSelectedDate(existing.dateKey)
        return
      }
      if (!isToday) return
      const fresh = await api.generate()
      if (!valid()) return
      setBriefing(fresh)
      setSelectedDate(fresh.dateKey)
      const updated = await api.list(14)
      if (valid()) setSummaries(updated)
    } catch {
      if (valid()) setDailyFailed(true)
    } finally {
      daily.finish(() => setLoading(false), valid)
    }
  }, [daily, categoryQuery, edition])

  useEffect(() => {
    void load(requestedDate)
  }, [load, requestedDate])

  const historical = Boolean(requestedDate && requestedDate !== briefingToday())
  function selectEdition(next: BriefingEdition) {
    setRequestedDate('')
    setEdition(next)
  }
  async function refresh() {
    if (loading) return
    if (historical) {
      setRequestedDate('')
      return
    }
    await load('', true)
  }

  return {
    briefing, summaries, selectedDate, loading, dailyFailed, showingCurrent: edition === 'current' && !historical,
    setRequestedDate, selectEdition, refresh,
  }
}
