import { normalizeReadUrl } from './read-state-keys'

/** Only a completion flag is persisted. Article addresses stay in volatile memory and are discarded after two distinct reads. */
export function createWelcomeProgress(wasCollapsed: boolean, persist: () => void) {
  let state: 'auto' | 'collapsed' | 'opened' = wasCollapsed ? 'collapsed' : 'auto'
  const reads = new Set<string>()
  const listeners = new Set<() => void>()
  const set = (next: typeof state) => {
    if (state === next) return
    state = next
    listeners.forEach((listener) => listener())
  }
  const collapse = () => { reads.clear(); if (!wasCollapsed) { wasCollapsed = true; persist() }; set('collapsed') }
  return {
    subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } },
    snapshot: () => state,
    reopen: () => set('opened'),
    skip: () => set('collapsed'),
    navigate: collapse,
    article(url: string) {
      if (state !== 'auto') return
      const key = normalizeReadUrl(url)
      if (!key) return
      reads.add(key)
      if (reads.size >= 2) collapse()
    },
  }
}

const flag = 'glassnews.welcome.completed'
function previouslyCompleted() {
  try { return localStorage.getItem(flag) === '1' } catch { return false }
}
export const welcomeProgress = createWelcomeProgress(previouslyCompleted(), () => {
  try { localStorage.setItem(flag, '1') } catch { /* Session-only if storage is disabled. */ }
})
