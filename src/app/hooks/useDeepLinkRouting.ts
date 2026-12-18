import { useEffect, useRef } from 'react'
import type { DeepLinkRoute } from '@/contracts/r23'
import { setCaptureIntent } from '@/lib/capture-intent'
import { setPaletteIntent } from '@/lib/palette-intent'
import { requestPulseViewMode } from '@/lib/pulse-view-intent'
import type { Platform } from '@/contracts/glassnews'
import type { ViewId } from '@/lib/workspace-filters'
import { getR23Bridge } from '@/platform/r23-bridge'

export interface DeepLinkRoutingHandlers {
  navigateView: (view: ViewId) => void
  openChannelsAt: (platform?: Platform, sourceUrl?: string, sourceLabel?: string) => void
  setSelectedClusterId: (id: string) => void
  setDomainFilter: (value: 'all') => void
  setWatchTab: (tab: 'topics' | 'saved' | 'highlights' | 'dossiers') => void
  setQuickCaptureOpen: (open: boolean) => void
  setCommandPaletteOpen: (open: boolean) => void
}

/**
 * 消费 `glassnews://` 只读深链并分派到对应视图。
 * `clip` 只预填 QuickCaptureModal，绝不静默写库或抓取页面内容。
 */
export function useDeepLinkRouting(handlers: DeepLinkRoutingHandlers): void {
  const handlersRef = useRef(handlers)
  useEffect(() => {
    handlersRef.current = handlers
  })

  useEffect(() => {
    const deepLink = getR23Bridge()?.deepLink
    if (!deepLink) return
    let active = true
    const seen = new Set<string>()

    const dispatch = (route: DeepLinkRoute) => {
      const current = handlersRef.current
      const closePalette = () => current.setCommandPaletteOpen(false)
      if (route.kind === 'topic') {
        closePalette()
        current.setDomainFilter('all')
        current.setSelectedClusterId(route.id)
        current.navigateView('realtime')
        return
      }
      if (route.kind === 'dossier') {
        closePalette()
        current.setWatchTab('dossiers')
        current.navigateView('watchlist')
        return
      }
      if (route.kind === 'rumors' || route.kind === 'radar') {
        closePalette()
        requestPulseViewMode(route.kind, current.navigateView)
        return
      }
      if (route.kind === 'search' || route.kind === 'entity') {
        const query = route.kind === 'search' ? route.q : route.name
        setPaletteIntent(query)
        current.setCommandPaletteOpen(true)
        return
      }
      if (route.kind === 'article') {
        closePalette()
        current.openChannelsAt(undefined, route.url, route.title)
        return
      }
      if (route.kind === 'clip') {
        closePalette()
        setCaptureIntent({ input: route.url, ...(route.title ? { title: route.title } : {}) })
        current.setQuickCaptureOpen(true)
      }
    }

    const handle = (payload: { route?: DeepLinkRoute; rawUrl?: string; receivedAt?: string }) => {
      if (!active || !payload?.route) return
      const key = `${payload.rawUrl ?? ''}|${payload.receivedAt ?? ''}`
      if (key !== '|' && seen.has(key)) return
      if (key !== '|') {
        seen.add(key)
        if (seen.size > 50) {
          const first = seen.values().next().value
          if (typeof first === 'string') seen.delete(first)
        }
      }
      dispatch(payload.route)
    }

    const unsubscribe = typeof deepLink.onOpen === 'function' ? deepLink.onOpen(handle) : () => {}
    void deepLink
      .consumePending()
      .then((pending) => {
        if (!active || !Array.isArray(pending)) return
        for (const item of pending) handle(item)
      })
      .catch(() => {})

    return () => {
      active = false
      try {
        unsubscribe()
      } catch {
        // ignore unsubscribe failures
      }
    }
  }, [])
}
