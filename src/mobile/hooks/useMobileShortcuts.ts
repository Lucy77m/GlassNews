import { useEffect, useRef } from 'react'
import {
  createMobileAppShortcutBridge,
  type MobileShortcutActionId,
} from '@/mobile/native/app-shortcut-bridge'

/**
 * Stage A3 D7 — consume zero-permission App Shortcut intents.
 * Cold-start pending action is consumed exactly once on mount; warm starts arrive
 * via the `shortcutAction` listener. Strictly whitelisted internal action IDs only.
 */
export function useMobileShortcuts(handler: (action: MobileShortcutActionId) => void): void {
  const handlerRef = useRef(handler)
  useEffect(() => {
    handlerRef.current = handler
  }, [handler])

  useEffect(() => {
    let active = true
    const bridge = createMobileAppShortcutBridge()
    void bridge.consumePendingAction().then((action) => {
      if (active && action) handlerRef.current(action)
    })
    const unsubscribe = bridge.subscribe((action) => handlerRef.current(action))
    return () => {
      active = false
      unsubscribe()
    }
  }, [])
}
