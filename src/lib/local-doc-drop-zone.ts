/**
 * R37 W4：本地文档页 / 快速采集面板的专属批量拖放区。
 *
 * 全窗拖拽保持既有单文件规则（`useWindowDropImport` 与 `window-drop-input` 不改）；
 * 只有指针落在已注册的批量拖放区内时，才由本模块在 window 捕获阶段优先接管 drop，
 * 把整批文件交给批量导入队列，其余区域的拖放行为完全不变。
 *
 * 捕获监听在应用入口（`src/main.tsx`）同步安装，早于 React 副作用注册的全窗拖拽监听。
 */
type DropZoneHandler = (files: File[]) => void

const zones = new Map<HTMLElement, DropZoneHandler>()
let installed = false

function resolveZone(target: EventTarget | null): { element: HTMLElement; handler: DropZoneHandler } | null {
  if (!target || zones.size === 0) return null
  const node = target as Node
  let matched: { element: HTMLElement; handler: DropZoneHandler } | null = null
  for (const [element, handler] of zones) {
    if (!element.isConnected) continue
    if (element === node || element.contains(node)) matched = { element, handler }
  }
  return matched
}

function handleWindowDrop(event: DragEvent): void {
  const data = event.dataTransfer
  if (!data) return
  const zone = resolveZone(event.target)
  if (!zone) return
  const files = Array.from(data.files ?? [])
  if (files.length === 0) return
  event.preventDefault()
  event.stopImmediatePropagation()
  zone.handler(files)
}

export function installLocalDocDropZoneListener(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('drop', handleWindowDrop, true)
}

export function registerLocalDocDropZone(element: HTMLElement, onFiles: DropZoneHandler): () => void {
  installLocalDocDropZoneListener()
  zones.set(element, onFiles)
  return () => {
    if (zones.get(element) === onFiles) zones.delete(element)
  }
}
