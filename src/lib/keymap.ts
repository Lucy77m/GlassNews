import type { EditorialShortcutActionId, KeymapSettings, ShortcutActionId } from '../contracts/r20'
import { matchesAcceleratorEvent, validateAccelerator, validateEditorialKey } from '../settings/defaults'

export interface ShortcutActionDefinition {
  id: ShortcutActionId
  defaultAccelerator: string
}

export const SHORTCUT_ACTION_DEFINITIONS: readonly ShortcutActionDefinition[] = [
  { id: 'openCopilot', defaultAccelerator: 'CommandOrControl+Shift+A' },
  { id: 'openPalette', defaultAccelerator: 'CommandOrControl+K' },
  { id: 'toggleTts', defaultAccelerator: 'CommandOrControl+Shift+L' },
  { id: 'nextTab', defaultAccelerator: 'CommandOrControl+Alt+Right' },
  { id: 'closeTab', defaultAccelerator: 'CommandOrControl+W' },
  { id: 'toggleFind', defaultAccelerator: 'CommandOrControl+F' },
  { id: 'toggleSpotlight', defaultAccelerator: 'CommandOrControl+Shift+H' },
  { id: 'openQuickCapture', defaultAccelerator: 'CommandOrControl+Shift+D' },
  { id: 'cycleSplit', defaultAccelerator: 'CommandOrControl+Shift+B' },
]

export const SHORTCUT_ACTION_IDS: readonly ShortcutActionId[] = SHORTCUT_ACTION_DEFINITIONS.map((item) => item.id)

export const DEFAULT_KEYMAP: Record<ShortcutActionId, string> = Object.fromEntries(
  SHORTCUT_ACTION_DEFINITIONS.map((item) => [item.id, item.defaultAccelerator]),
) as Record<ShortcutActionId, string>

export interface EditorialShortcutActionDefinition {
  id: EditorialShortcutActionId
  defaultKey: string
}

export const EDITORIAL_SHORTCUT_DEFINITIONS: readonly EditorialShortcutActionDefinition[] = [
  { id: 'scrollToTop', defaultKey: 'Home' },
  { id: 'toggleDiscussions', defaultKey: 'C' },
]

export const EDITORIAL_SHORTCUT_ACTION_IDS: readonly EditorialShortcutActionId[] = EDITORIAL_SHORTCUT_DEFINITIONS.map((item) => item.id)

export const DEFAULT_EDITORIAL_KEYMAP: Record<EditorialShortcutActionId, string> = Object.fromEntries(
  EDITORIAL_SHORTCUT_DEFINITIONS.map((item) => [item.id, item.defaultKey]),
) as Record<EditorialShortcutActionId, string>

export function resolveEditorialKeymap(overrides?: KeymapSettings | null): Record<EditorialShortcutActionId, string> {
  const resolved = { ...DEFAULT_EDITORIAL_KEYMAP }
  if (overrides && typeof overrides === 'object') {
    for (const id of EDITORIAL_SHORTCUT_ACTION_IDS) {
      const value = overrides[id]
      if (typeof value === 'string') {
        const normalized = validateEditorialKey(value)
        if (normalized) resolved[id] = normalized
      }
    }
  }
  return resolved
}

export interface KeymapConflict {
  accelerator: string
  actions: ShortcutActionId[]
}

export function normalizeAccelerator(accelerator: string): string {
  const parts = String(accelerator ?? '')
    .split('+')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
  if (parts.length === 0) return ''
  const main = parts[parts.length - 1]
  const mods = new Set<string>()
  for (const mod of parts.slice(0, -1)) {
    if (mod === 'commandorcontrol' || mod === 'cmdorctrl') mods.add('primary')
    else if (mod === 'control') mods.add('ctrl')
    else if (mod === 'meta' || mod === 'super' || mod === 'cmd') mods.add('cmd')
    else if (mod === 'option') mods.add('alt')
    else mods.add(mod)
  }
  return [...Array.from(mods).sort(), main].join('+')
}

export function resolveKeymap(overrides?: KeymapSettings | null): Record<ShortcutActionId, string> {
  const resolved = { ...DEFAULT_KEYMAP }
  if (overrides && typeof overrides === 'object') {
    for (const id of SHORTCUT_ACTION_IDS) {
      const value = overrides[id]
      if (typeof value === 'string' && value.trim() && validateAccelerator(value.trim()).valid) {
        resolved[id] = value.trim()
      }
    }
  }
  return resolved
}

export function detectKeymapConflicts(keymap: KeymapSettings | Record<ShortcutActionId, string> | null | undefined): KeymapConflict[] {
  const resolved = resolveKeymap(keymap as KeymapSettings)
  const groups = new Map<string, { accelerator: string; actions: ShortcutActionId[] }>()
  for (const id of SHORTCUT_ACTION_IDS) {
    const accel = resolved[id]
    if (!accel) continue
    const key = normalizeAccelerator(accel)
    const existing = groups.get(key)
    if (existing) existing.actions.push(id)
    else groups.set(key, { accelerator: accel, actions: [id] })
  }
  const conflicts: KeymapConflict[] = []
  for (const group of groups.values()) {
    if (group.actions.length > 1) conflicts.push({ accelerator: group.accelerator, actions: group.actions })
  }
  return conflicts
}

export function assignKeymapAccelerator(
  currentOverrides: KeymapSettings | undefined,
  actionId: ShortcutActionId,
  rawAccelerator: string,
): { ok: true; keymap: KeymapSettings; conflicts: KeymapConflict[] } | { ok: false; keymap: KeymapSettings; error: string } {
  const base: KeymapSettings = { ...(currentOverrides ?? {}) }
  if (!SHORTCUT_ACTION_IDS.includes(actionId)) {
    return { ok: false, keymap: base, error: 'unknown_action' }
  }
  const accelerator = String(rawAccelerator ?? '').trim()
  const validation = validateAccelerator(accelerator)
  if (!validation.valid) {
    return { ok: false, keymap: base, error: validation.reason ?? 'invalid_accelerator' }
  }
  const candidate: KeymapSettings = {
    ...base,
    [actionId]: accelerator === DEFAULT_KEYMAP[actionId] ? undefined : accelerator,
  }
  for (const id of Object.keys(candidate) as ShortcutActionId[]) {
    if (candidate[id] === undefined) delete candidate[id]
  }
  const conflicts = detectKeymapConflicts(candidate)
  const ownConflict = conflicts.find((conflict) => conflict.actions.includes(actionId) && conflict.actions.length > 1)
  if (ownConflict) {
    return {
      ok: false,
      keymap: base,
      error: `conflict:${ownConflict.actions.filter((id) => id !== actionId).join(',')}`,
    }
  }
  return { ok: true, keymap: candidate, conflicts }
}

export function resetKeymapAccelerator(currentOverrides: KeymapSettings | undefined, actionId: ShortcutActionId): KeymapSettings {
  const next: KeymapSettings = { ...(currentOverrides ?? {}) }
  delete next[actionId]
  return next
}

export function resetAllKeymap(): KeymapSettings {
  return {}
}

export function findShortcutActionForEvent(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
  overrides?: KeymapSettings | null,
): ShortcutActionId | null {
  const resolved = resolveKeymap(overrides)
  for (const id of SHORTCUT_ACTION_IDS) {
    if (matchesAcceleratorEvent(event as KeyboardEvent, resolved[id])) return id
  }
  return null
}
