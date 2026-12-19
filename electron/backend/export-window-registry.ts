/** R27 C-08：登记离屏 PDF/HTML 导出窗口，退出时统一销毁取消。 */
export interface ExportWindowHandle {
  destroy: () => void
  isDestroyed?: () => boolean
}

const activeWindows = new Set<ExportWindowHandle>()

export function registerExportWindow(window: ExportWindowHandle): () => void {
  activeWindows.add(window)
  return () => { activeWindows.delete(window) }
}

export function destroyActiveExportWindows(): void {
  for (const window of [...activeWindows]) {
    activeWindows.delete(window)
    try {
      if (!window.isDestroyed?.()) window.destroy()
    } catch {
      // 窗口可能已被关闭或销毁
    }
  }
}

export function activeExportWindowCount(): number {
  return activeWindows.size
}
