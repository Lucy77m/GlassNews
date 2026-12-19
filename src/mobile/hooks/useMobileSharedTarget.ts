import { useEffect, useRef } from 'react'
import { consumePendingSharedTarget, subscribeSharedTarget } from '@/mobile/native/share-target-bridge'

/**
 * Consume system SEND-share targets (cold start once + warm-start listener)
 * and forward them to the reader route.
 */
export function useMobileSharedTarget(onOpen: (url: string, title?: string) => void): void {
  const handlerRef = useRef(onOpen)
  useEffect(() => {
    handlerRef.current = onOpen
  }, [onOpen])

  useEffect(() => {
    let active = true
    void consumePendingSharedTarget().then((payload) => {
      if (active && payload) handlerRef.current(payload.url, payload.title)
    })
    const unsubscribe = subscribeSharedTarget((payload) => handlerRef.current(payload.url, payload.title))
    return () => {
      active = false
      unsubscribe()
    }
  }, [])
}
