import { useEffect, useRef } from 'react'
import { createMobileWidgetBridge } from '@/mobile/native/widget-bridge'

/**
 * Stage A4 W4 — consume whitelisted front-page widget topic launch intents.
 * Cold-start topics are consumed once on mount; warm starts arrive via the native listener.
 */
export function useMobileWidgetTopic(onOpen: (topicId: string) => void): void {
  const handlerRef = useRef(onOpen)
  useEffect(() => {
    handlerRef.current = onOpen
  }, [onOpen])

  useEffect(() => {
    let active = true
    const bridge = createMobileWidgetBridge()
    void bridge.consumePendingTopic().then((topicId) => {
      if (active && topicId) handlerRef.current(topicId)
    })
    const unsubscribe = bridge.subscribe((topicId) => {
      if (active) handlerRef.current(topicId)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])
}
