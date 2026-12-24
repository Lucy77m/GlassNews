import { useCallback, useEffect, useState } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import type { AlertItem } from '@/contracts/r8'
import { getPlatformAdapter } from '@/platform'

export function useAlertsState(onToast?: ToastFn) {
  const [alerts, setAlerts] = useState<AlertItem[]>([])

  useEffect(() => {
    let active = true
    const adapter = getPlatformAdapter()
    void adapter.alerts
      .list()
      .then((list) => {
        if (active) setAlerts(list)
      })
      .catch(() => {})

    const unsubscribe = adapter.alerts.onBatch((batch) => {
      if (!active || !batch?.items?.length) return
      setAlerts((prev) => {
        const seen = new Set(prev.map((item) => item.id))
        const fresh = batch.items.filter((item) => !seen.has(item.id))
        return [...fresh, ...prev].slice(0, 50)
      })
      onToast?.(batch.summaryTitle, 'info')
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [onToast])

  const dismissAlert = useCallback((id: string) => {
    setAlerts((prev) => prev.filter((item) => item.id !== id))
    void getPlatformAdapter().alerts.dismiss(id).catch(() => {})
  }, [])

  const clearAlerts = useCallback(() => {
    setAlerts([])
    void getPlatformAdapter().alerts.clear().catch(() => {})
  }, [])

  return {
    alerts,
    dismissAlert,
    clearAlerts,
  }
}
