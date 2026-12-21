import { useCallback, useEffect, useState, type MouseEvent, type KeyboardEvent } from 'react'
import type { ContextAction, ContextAnchor } from './ContextActions'

export function useSubfilterContext(onMenuOpenChange: (open: boolean) => void) {
  const [menu, setMenu] = useState<{ anchor: ContextAnchor; actions: ContextAction[] } | null>(null)
  const closeMenu = useCallback(() => {
    setMenu(null)
    onMenuOpenChange(false)
  }, [onMenuOpenChange])
  useEffect(() => () => onMenuOpenChange(false), [onMenuOpenChange])

  function openMenu(event: MouseEvent<HTMLButtonElement> | KeyboardEvent<HTMLButtonElement>, actions: ContextAction[]) {
    event.preventDefault()
    const opener = event.currentTarget
    const rect = opener.getBoundingClientRect()
    setMenu({ anchor: { opener, x: 'clientX' in event ? event.clientX : rect.left,
      y: 'clientY' in event ? event.clientY : rect.bottom }, actions })
    onMenuOpenChange(true)
  }

  function options(actions: ContextAction[]) {
    return {
      onContextMenu: (event: MouseEvent<HTMLButtonElement>) => openMenu(event, actions),
      onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) openMenu(event, actions)
      },
    }
  }

  return { menu, closeMenu, options }
}
