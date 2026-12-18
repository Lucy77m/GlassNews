import type { MobileStackRoute, MobileTabId } from '@/mobile/MobileApp'

/** Stable scroll-restore key for the current tab / route stack top. */
export function viewScrollKey(tab: MobileTabId, stack: MobileStackRoute[]): string {
  const top = stack[stack.length - 1]
  if (!top) return `tab:${tab}`
  if (top.kind === 'topic') return `route:${stack.length}:topic:${top.topicId}`
  if (top.kind === 'channel') return `route:${stack.length}:channel:${top.channelId}`
  if (top.kind === 'reader') return `route:${stack.length}:reader:${top.url}`
  if (top.kind === 'dossier') return `route:${stack.length}:dossier:${top.dossierId}`
  return `route:${stack.length}:${top.kind}`
}
