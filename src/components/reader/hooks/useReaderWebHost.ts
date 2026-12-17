import { useCallback, useEffect, useRef, useState } from 'react'
import type { ArticleDocument, ReaderWebState } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'

export function useReaderWebHost({
  activeSource, doc, loading, settings, startInPureMode, effectiveWebViewSuppressed,
}: {
  activeSource: SourceItem
  doc: ArticleDocument | null
  loading: boolean
  settings?: SettingsV1
  startInPureMode?: boolean
  effectiveWebViewSuppressed: boolean
}) {
  const lastBounds = useRef<{ x: number; y: number; width: number; height: number } | null>(null)
  const openedWebUrl = useRef<string | null>(null)
  const [readerMode, setReaderMode] = useState<'pure' | 'web' | 'clearing-session' | 'pure-after-clear'>('pure')
  const [userPickedPure, setUserPickedPure] = useState(false)
  const [webState, setWebState] = useState<ReaderWebState | null>(null)
  const webHostRef = useRef<HTMLDivElement | null>(null)
  const readerWebApi = getPlatformAdapter().desktop?.readerWeb
  const hasValidExternalUrl = /^https?:\/\//i.test(activeSource.url)

  const isVideoOrFailed =
    doc?.status === 'login_wall' ||
    doc?.status === 'failed' ||
    activeSource.platform === 'bilibili' ||
    activeSource.platform === 'douyin'
  const shouldAutoOpenWeb = !startInPureMode &&
    Boolean(settings?.reading.autoWebViewOnFallback) &&
    Boolean(readerWebApi) &&
    hasValidExternalUrl &&
    !userPickedPure &&
    !loading &&
    Boolean(doc) &&
    isVideoOrFailed
  const [prevAutoOpenWeb, setPrevAutoOpenWeb] = useState(shouldAutoOpenWeb)
  if (prevAutoOpenWeb !== shouldAutoOpenWeb) {
    setPrevAutoOpenWeb(shouldAutoOpenWeb)
    if (shouldAutoOpenWeb) setReaderMode('web')
  }

  const measureWebBounds = useCallback(() => {
    const el = webHostRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    return {
      x: Math.max(0, Math.round(rect.left)),
      y: Math.max(0, Math.round(rect.top)),
      width: Math.max(0, Math.round(rect.width)),
      height: Math.max(0, Math.round(rect.height)),
    }
  }, [])

  useEffect(() => {
    if (!readerWebApi) return
    const unsub = readerWebApi.onState((nextState) => {
      setWebState(nextState)
    })
    return unsub
  }, [readerWebApi])

  useEffect(() => {
    if (!readerWebApi) return
    if (readerMode !== 'web' || !hasValidExternalUrl) {
      lastBounds.current = null
      openedWebUrl.current = null
      void readerWebApi.close()
      return
    }

    if (effectiveWebViewSuppressed) {
      void readerWebApi.setVisible(false)
      return
    }

    let rafId = 0
    const syncBounds = () => {
      const bounds = measureWebBounds()
      const previous = lastBounds.current
      if (!bounds || (previous && previous.x === bounds.x && previous.y === bounds.y &&
        previous.width === bounds.width && previous.height === bounds.height)) return
      lastBounds.current = bounds
      void readerWebApi.setBounds(bounds)
    }

    const openFrame = window.requestAnimationFrame(() => {
      const bounds = measureWebBounds()
      if (!bounds) return
      if (openedWebUrl.current === activeSource.url) {
        syncBounds()
        void readerWebApi.setVisible(true)
      } else {
        lastBounds.current = bounds
        openedWebUrl.current = activeSource.url
        void readerWebApi.open(activeSource.url, bounds)
      }
    })

    const hostEl = webHostRef.current
    const observer =
      hostEl && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            window.cancelAnimationFrame(rafId)
            rafId = window.requestAnimationFrame(syncBounds)
          })
        : null
    if (hostEl && observer) {
      observer.observe(hostEl)
    }
    const onResize = () => {
      window.cancelAnimationFrame(rafId)
      rafId = window.requestAnimationFrame(syncBounds)
    }
    window.addEventListener('resize', onResize)

    return () => {
      window.cancelAnimationFrame(openFrame)
      window.cancelAnimationFrame(rafId)
      observer?.disconnect()
      window.removeEventListener('resize', onResize)
    }
  }, [
    activeSource.url,
    hasValidExternalUrl,
    measureWebBounds,
    readerMode,
    readerWebApi,
    effectiveWebViewSuppressed,
  ])

  useEffect(
    () => () => {
      if (readerWebApi) {
        void readerWebApi.close()
      }
    },
    [readerWebApi],
  )
  const switchToMode = (nextMode: 'pure' | 'web') => {
    if (readerMode === 'clearing-session') return
    if (nextMode === 'pure') {
      setUserPickedPure(true)
      setReaderMode('pure')
      void readerWebApi?.close()
    } else {
      setUserPickedPure(false)
      setReaderMode('web')
    }
  }
  const clearWebSession = async (): Promise<boolean> => {
    if (!readerWebApi || readerMode !== 'web') return false
    setUserPickedPure(true)
    setReaderMode('clearing-session')
    try {
      return await readerWebApi.clearSession()
    } catch {
      return false
    } finally {
      // The native view was closed before clearing storage, even when clearing failed.
      setReaderMode((current) => current === 'clearing-session' ? 'pure-after-clear' : current)
    }
  }
  const clearingWebSession = readerMode === 'clearing-session'
  const inWebMode = (readerMode === 'web' || clearingWebSession) && Boolean(readerWebApi) && hasValidExternalUrl
  const suppressAutoTranslation = inWebMode || readerMode === 'pure-after-clear'
  const pageDomain = hasValidExternalUrl ? URL.parse(webState?.url || activeSource.url)?.hostname : undefined
  const resetWebMode = () => {
    setReaderMode('pure')
    setUserPickedPure(false)
    void readerWebApi?.close()
  }
  return { inWebMode, pageDomain, webHostRef, webState, readerWebApi, hasValidExternalUrl, switchToMode, resetWebMode, clearWebSession, clearingWebSession, suppressAutoTranslation }
}
