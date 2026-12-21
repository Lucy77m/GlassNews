import { useLayoutEffect, type RefObject } from 'react'
import { hasReducedMotionPreference, resolveScrollBehavior } from '@/lib/scroll-top'

export interface SettingsFocusAnchor {
  anchor: string
  nonce: number
}

export const SETTINGS_FOCUS_HIGHLIGHT_MS = 1500

/** Wait for the requested panel (and any opened accordion) to commit before locating it. */
export function useSettingsFocusAnchor(
  scrollRef: RefObject<HTMLElement | null>,
  target?: SettingsFocusAnchor,
): void {
  useLayoutEffect(() => {
    if (!target) return
    let highlighted: HTMLElement | undefined
    let timeout: number | undefined
    const frame = window.requestAnimationFrame(() => {
      const pane = scrollRef.current
      if (!pane) return
      const anchor = Array.from(pane.querySelectorAll<HTMLElement>('[data-settings-anchor]'))
        .find((node) => node.dataset.settingsAnchor === target.anchor && !node.closest('[hidden]'))
      if (!anchor) return

      const motion = document.documentElement.dataset.motion
      const reduced = motion === 'off' || (motion !== 'full' && hasReducedMotionPreference())
      anchor.scrollIntoView?.({ behavior: resolveScrollBehavior(reduced), block: 'start', inline: 'nearest' })
      anchor.dataset.settingsFocusHighlight = reduced ? 'steady' : 'pulse'
      highlighted = anchor
      timeout = window.setTimeout(() => {
        delete anchor.dataset.settingsFocusHighlight
      }, SETTINGS_FOCUS_HIGHLIGHT_MS)
    })
    return () => {
      window.cancelAnimationFrame(frame)
      if (timeout !== undefined) window.clearTimeout(timeout)
      if (highlighted) delete highlighted.dataset.settingsFocusHighlight
    }
  }, [scrollRef, target])
}
