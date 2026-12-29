import type { LibraryFiltersInput } from '@/contracts/library-match'
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { SearchScope, SearchTimeRange } from '@/contracts/r8'
import type { SavedSearch } from '@/contracts/r23'
import { useLayer } from '@/lib/layer-stack'
import { getR23Bridge } from '@/platform/r23-bridge'
import { showToast } from '@/lib/toast-store'
import { useI18n } from '@/i18n/useI18n'

function sortSavedSearches(list: SavedSearch[]): SavedSearch[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
  })
}

/** Saved searches of the palette, including the short in-place edit that names a new one. */
export function usePaletteSavedSearches({ query, scope, timeRange, inputRef, library }: {
  library: LibraryFiltersInput
  query: string
  scope: SearchScope
  timeRange: SearchTimeRange
  inputRef: RefObject<HTMLInputElement | null>
}) {
  const { t } = useI18n()
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([])
  const [namingSaved, setNamingSaved] = useState(false)
  const [savedName, setSavedName] = useState('')
  const savedNameRef = useRef<HTMLInputElement>(null)

  const refreshSavedSearches = async () => {
    const bridge = getR23Bridge()
    if (!bridge) return
    try {
      setSavedSearches(sortSavedSearches(await bridge.savedSearches.list()))
    } catch { /* keep previous list */ }
  }

  useEffect(() => {
    const bridge = getR23Bridge()
    if (!bridge) return
    let cancelled = false
    bridge.savedSearches
      .list()
      .then((list) => {
        if (!cancelled) setSavedSearches(sortSavedSearches(list))
      })
      .catch(() => { /* keep empty list when bridge unavailable */ })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (namingSaved) savedNameRef.current?.focus()
  }, [namingSaved])
  const cancelNaming = () => {
    setNamingSaved(false)
    inputRef.current?.focus({ preventScroll: true })
  }
  useLayer(namingSaved, cancelNaming, { kind: 'inline', covers: false })

  const saveCurrentSearch = async () => {
    const name = savedName.trim()
    const trimmed = query.trim()
    if (!name || !trimmed) return
    const bridge = getR23Bridge()
    if (!bridge) {
      showToast(t('r23.palette.savedFailed'), 'error')
      return
    }
    try {
      const res = await bridge.savedSearches.save({
        name,
        query: trimmed,
        scope,
        filters: { timeRange, ...(scope === 'library' ? library : {}) },
      })
      if (!res.ok || !res.item) {
        showToast(res.error ?? t('r23.palette.savedFailed'), 'error')
        return
      }
      const savedItem = res.item
      setSavedSearches((prev) => sortSavedSearches([...prev.filter((item) => item.id !== savedItem.id), savedItem]))
      cancelNaming()
      setSavedName('')
      showToast(t('r23.palette.savedToast', { name }), 'success')
    } catch {
      showToast(t('r23.palette.savedFailed'), 'error')
    }
  }

  const toggleSavedPinned = async (saved: SavedSearch) => {
    const bridge = getR23Bridge()
    if (!bridge) return
    try {
      const res = await bridge.savedSearches.setPinned(saved.id, !saved.pinned)
      if (res.ok) await refreshSavedSearches()
    } catch { /* ignore transient failure */ }
  }

  const removeSavedSearch = async (saved: SavedSearch) => {
    const bridge = getR23Bridge()
    if (!bridge) return
    try {
      const res = await bridge.savedSearches.remove(saved.id)
      if (res.ok) {
        setSavedSearches((prev) => prev.filter((item) => item.id !== saved.id))
        showToast(t('r23.palette.savedRemovedToast'), 'success')
      }
    } catch { /* ignore transient failure */ }
  }

  return {
    savedSearches, toggleSavedPinned, removeSavedSearch, namingSaved, savedNameRef, savedName,
    setSavedName, saveCurrentSearch, setNamingSaved, cancelNaming,
  }
}
