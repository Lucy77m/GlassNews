import { useEffect, useState } from 'react'
import type { ArticleDocument, ReaderWebState } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useNativeReaderWebFrame } from './useNativeReaderWebFrame'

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
  const [readerMode, setReaderMode] = useState<'pure' | 'web' | 'clearing-session' | 'pure-after-clear'>('pure')
  const [userPickedPure, setUserPickedPure] = useState(false)
  const [webState, setWebState] = useState<ReaderWebState | null>(null)
  const readerWebApi = getPlatformAdapter().desktop?.readerWeb
  const hasValidExternalUrl = /^https?:\/\//i.test(activeSource.url)

  const shouldAutoOpenWeb = shouldPreferOriginal({
    settings, startInPureMode, readerWebAvailable: Boolean(readerWebApi),
    hasValidExternalUrl, userPickedPure, loading, doc, platform: activeSource.platform,
  })
  const [prevAutoOpenWeb, setPrevAutoOpenWeb] = useState(shouldAutoOpenWeb)
  if (prevAutoOpenWeb !== shouldAutoOpenWeb) {
    setPrevAutoOpenWeb(shouldAutoOpenWeb)
    if (shouldAutoOpenWeb) setReaderMode('web')
  }

  useEffect(() => {
    if (!readerWebApi) return
    const unsub = readerWebApi.onState((nextState) => {
      setWebState(nextState)
    })
    return unsub
  }, [readerWebApi])

  const webHostRef = useNativeReaderWebFrame(
    readerWebApi, activeSource.url, readerMode === 'web' && hasValidExternalUrl, effectiveWebViewSuppressed,
  )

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

function shouldPreferOriginal({ settings, startInPureMode, readerWebAvailable, hasValidExternalUrl, userPickedPure, loading, doc, platform }: {
  settings?: SettingsV1; startInPureMode?: boolean; readerWebAvailable: boolean; hasValidExternalUrl: boolean
  userPickedPure: boolean; loading: boolean; doc: ArticleDocument | null; platform: SourceItem['platform']
}) {
  if (startInPureMode || !settings?.reading.autoWebViewOnFallback || !readerWebAvailable ||
    !hasValidExternalUrl || userPickedPure || loading || !doc) return false
  return doc.status === 'login_wall' || doc.status === 'failed' || platform === 'bilibili' || platform === 'douyin'
}
