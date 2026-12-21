const DOCK_OFFSET = '--gn-audio-dock-offset'

/** Reserve the measured dock and its bottom inset, including when a status line wraps. */
export function reserveBroadsheetDock(dock: HTMLElement): () => void {
  const { documentElement: root, defaultView: viewport } = dock.ownerDocument
  const reserve = () => {
    const clearance = Math.max(0, Math.ceil(root.clientHeight - dock.getBoundingClientRect().top))
    root.style.setProperty(DOCK_OFFSET, clearance + 'px')
  }
  reserve()
  const observer = viewport?.ResizeObserver ? new viewport.ResizeObserver(reserve) : undefined
  observer?.observe(dock)
  viewport?.addEventListener('resize', reserve)
  return () => {
    observer?.disconnect()
    viewport?.removeEventListener('resize', reserve)
    root.style.removeProperty(DOCK_OFFSET)
  }
}
