import type { SourceItem } from '@/contracts/glassnews'
import type { ReaderTabState } from '@/contracts/r20'

export const MAX_READER_TABS = 6

export interface ReaderTabEntry extends ReaderTabState {
  source: SourceItem
}

export interface ReaderTabsSnapshot {
  tabs: ReaderTabEntry[]
  activeId: string | null
}

function normalizeTabUrl(url: string): string {
  const trimmed = String(url ?? '').trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    parsed.hash = ''
    return parsed.toString()
  } catch {
    return trimmed
  }
}

function tabIdFor(source: Pick<SourceItem, 'id' | 'url'>): string {
  return `tab:${normalizeTabUrl(source.url) || source.id}`
}

export function createReaderTab(source: SourceItem, nowIso = new Date().toISOString()): ReaderTabEntry {
  return {
    id: tabIdFor(source),
    sourceId: source.id,
    url: source.url,
    title: source.title || source.sourceLabel || source.url,
    ...(source.sourceLabel ? { sourceLabel: source.sourceLabel } : {}),
    openedAt: nowIso,
    source,
  }
}

export function addReaderTab(
  tabs: ReaderTabEntry[],
  activeId: string | null,
  source: SourceItem,
  nowIso = new Date().toISOString(),
): { tabs: ReaderTabEntry[]; activeId: string; added: boolean; replacedId?: string } {
  const existing = tabs.find(tab => tab.id === tabIdFor(source))
  if (existing) {
    return { tabs, activeId: existing.id, added: false }
  }
  const entry = createReaderTab(source, nowIso)
  if (tabs.length >= MAX_READER_TABS) {
    // 优先替换最早打开的、非当前激活标签
    const replaceIndex = tabs.reduce((oldest, tab, index) => tab.id !== activeId &&
      (oldest < 0 || Date.parse(tab.openedAt) < Date.parse(tabs[oldest].openedAt)) ? index : oldest, -1)
    const next = tabs.filter((_, index) => index !== replaceIndex)
    next.push(entry)
    return { tabs: next, activeId: entry.id, added: true, replacedId: tabs[replaceIndex]?.id }
  }
  return { tabs: [...tabs, entry], activeId: entry.id, added: true }
}

/** Ordinary navigation replaces the active article. Explicit new-tab actions use addReaderTab. */
export function replaceActiveReaderTab(
  tabs: ReaderTabEntry[], activeId: string | null, source: SourceItem, nowIso = new Date().toISOString(),
): { tabs: ReaderTabEntry[]; activeId: string } {
  const existing = tabs.find(tab => tab.id === tabIdFor(source))
  if (existing) return { tabs, activeId: existing.id }
  const entry = createReaderTab(source, nowIso)
  const index = tabs.findIndex(tab => tab.id === activeId)
  if (!tabs.length) return { tabs: [entry], activeId: entry.id }
  return { tabs: tabs.map((tab, i) => i === Math.max(0, index) ? entry : tab), activeId: entry.id }
}

export function closeReaderTab(
  tabs: ReaderTabEntry[],
  activeId: string | null,
  tabId: string,
): { tabs: ReaderTabEntry[]; activeId: string | null } {
  const index = tabs.findIndex((tab) => tab.id === tabId)
  if (index < 0) return { tabs, activeId }
  const next = tabs.filter((tab) => tab.id !== tabId)
  if (next.length === 0) return { tabs: next, activeId: null }
  if (activeId !== tabId && next.some((tab) => tab.id === activeId)) {
    return { tabs: next, activeId }
  }
  const fallback = next[Math.min(index, next.length - 1)]
  return { tabs: next, activeId: fallback?.id ?? null }
}

export function nextReaderTabId(tabs: ReaderTabEntry[], activeId: string | null, direction: 1 | -1): string | null {
  if (tabs.length === 0) return null
  const index = tabs.findIndex((tab) => tab.id === activeId)
  const base = index < 0 ? 0 : index
  const next = (base + direction + tabs.length) % tabs.length
  return tabs[next]?.id ?? null
}

// ---------------------------------------------------------------------------
// Shared renderer store (survives view switches; capped at 6 tabs)
// ---------------------------------------------------------------------------

let state: ReaderTabsSnapshot = { tabs: [], activeId: null }
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

export function getReaderTabsSnapshot(): ReaderTabsSnapshot {
  return state
}

export function subscribeReaderTabs(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function openReaderTabInDeck(
  source: SourceItem,
  nowIso = new Date().toISOString(),
): { added: boolean; replacedId?: string; id: string } {
  const result = addReaderTab(state.tabs, state.activeId, source, nowIso)
  state = { tabs: result.tabs, activeId: result.activeId }
  emit()
  return { added: result.added, ...(result.replacedId ? { replacedId: result.replacedId } : {}), id: result.activeId }
}

export function replaceReaderTabInDeck(source: SourceItem): void {
  const next = replaceActiveReaderTab(state.tabs, state.activeId, source)
  if (state.tabs === next.tabs && state.activeId === next.activeId) return
  state = next
  emit()
}

export function activateReaderTabInDeck(tabId: string): void {
  if (!state.tabs.some((tab) => tab.id === tabId)) return
  state = { ...state, activeId: tabId }
  emit()
}

export function closeReaderTabInDeck(tabId: string): ReaderTabsSnapshot {
  const result = closeReaderTab(state.tabs, state.activeId, tabId)
  state = result
  emit()
  return state
}

export function cycleReaderTabInDeck(direction: 1 | -1): string | null {
  const nextId = nextReaderTabId(state.tabs, state.activeId, direction)
  if (nextId) {
    state = { ...state, activeId: nextId }
    emit()
  }
  return nextId
}

export function clearReaderTabsInDeck(): void {
  state = { tabs: [], activeId: null }
  emit()
}

export function resetReaderTabsForTests(): void {
  state = { tabs: [], activeId: null }
  listeners.clear()
}
