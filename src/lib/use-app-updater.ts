import { useCallback, useEffect, useState } from 'react'
import type { AppUpdaterState } from '@/env'
import { getPlatformAdapter } from '@/platform'

const FALLBACK_STATE: AppUpdaterState = {
  status: 'unconfigured',
  currentVersion: '0.1.0',
  portable: false,
  configured: false,
  message: '当前为浏览器预览环境，应用内更新仅在桌面端可用',
}

export function useAppUpdater() {
  const [state, setState] = useState<AppUpdaterState>(FALLBACK_STATE)

  useEffect(() => {
    const updater = getPlatformAdapter().desktop?.updater
    if (!updater) return
    let active = true
    void updater
      .getState()
      .then((initial) => {
        if (active && initial) setState(initial)
      })
      .catch(() => {})
    const unsubscribe = updater.onState((next) => {
      if (active && next) setState(next)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const checkForUpdates = useCallback(async (includePrerelease = false) => {
    const updater = getPlatformAdapter().desktop?.updater
    if (!updater) return FALLBACK_STATE
    const next = await updater.check({ includePrerelease })
    setState(next)
    return next
  }, [])

  const downloadUpdate = useCallback(async () => {
    const updater = getPlatformAdapter().desktop?.updater
    if (!updater) return FALLBACK_STATE
    const next = await updater.download()
    setState(next)
    return next
  }, [])

  const installUpdate = useCallback(async () => {
    const updater = getPlatformAdapter().desktop?.updater
    if (!updater) return false
    return updater.install()
  }, [])

  const openDownloadPage = useCallback(async () => {
    const updater = getPlatformAdapter().desktop?.updater
    if (!updater) return false
    return updater.openDownloadPage()
  }, [])

  const hasUpdateBadge = state.status === 'available' || state.status === 'downloaded'

  return {
    state,
    hasUpdateBadge,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    openDownloadPage,
  }
}
