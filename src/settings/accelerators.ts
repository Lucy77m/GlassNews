import { tr } from '@/i18n/runtime'

const VALID_MODIFIERS = new Set(['commandorcontrol', 'ctrl', 'control', 'alt', 'shift', 'cmd', 'super', 'meta'])
const FORBIDDEN_MAIN_KEYS = new Set(['escape', 'esc', 'tab', 'enter', 'return', 'backspace', 'capslock'])

export function validateAccelerator(accelerator: string): { valid: boolean; reason?: string } {
  const trimmed = accelerator.trim()
  if (!trimmed) {
    return { valid: false, reason: tr('settings.shortcutRequired') }
  }
  const parts = trimmed.split('+').map((p) => p.trim()).filter(Boolean)
  if (parts.length < 2) {
    return { valid: false, reason: tr('settings.shortcutNeedModifier') }
  }
  const mods = parts.slice(0, -1)
  const mainKey = parts[parts.length - 1]
  if (!mods.every((m) => VALID_MODIFIERS.has(m.toLowerCase()))) {
    return { valid: false, reason: tr('settings.shortcutUnsupportedModifier') }
  }
  if (VALID_MODIFIERS.has(mainKey.toLowerCase()) || FORBIDDEN_MAIN_KEYS.has(mainKey.toLowerCase())) {
    return { valid: false, reason: tr('settings.shortcutInvalidMainKey') }
  }
  return { valid: true }
}

export function formatAcceleratorForDisplay(accelerator: string, isMac: boolean): string {
  const parts = accelerator
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
  const mapped = parts.map((part) => {
    const lower = part.toLowerCase()
    if (lower === 'commandorcontrol' || lower === 'cmdorctrl') {
      return isMac ? '⌘' : 'Ctrl'
    }
    if (lower === 'ctrl' || lower === 'control') return isMac ? '⌃' : 'Ctrl'
    if (lower === 'shift') return isMac ? '⇧' : 'Shift'
    if (lower === 'alt' || lower === 'option') return isMac ? '⌥' : 'Alt'
    if (lower === 'super' || lower === 'meta' || lower === 'cmd') return isMac ? '⌘' : 'Win'
    return part.length === 1 ? part.toUpperCase() : part
  })
  return isMac ? mapped.join(' ') : mapped.join(' + ')
}

export function matchesAcceleratorEvent(event: KeyboardEvent, accelerator: string): boolean {
  const parts = accelerator.split('+').map((p) => p.trim().toLowerCase()).filter(Boolean)
  if (parts.length < 2) return false
  const mainKey = parts[parts.length - 1]
  const mods = new Set(parts.slice(0, -1))

  const needCmdOrCtrl = mods.has('commandorcontrol') || mods.has('cmdorctrl')
  const needCtrl = mods.has('ctrl') || mods.has('control')
  const needMeta = mods.has('cmd') || mods.has('meta') || mods.has('super')
  const needShift = mods.has('shift')
  const needAlt = mods.has('alt') || mods.has('option')

  const hasCmdOrCtrl = event.ctrlKey || event.metaKey
  if (needCmdOrCtrl && !hasCmdOrCtrl) return false
  if (!needCmdOrCtrl && needCtrl !== event.ctrlKey) return false
  if (!needCmdOrCtrl && needMeta !== event.metaKey) return false
  if (needShift !== event.shiftKey) return false
  if (needAlt !== event.altKey) return false

  const keyLower = event.key.toLowerCase()
  if (mainKey === 'space') return keyLower === ' ' || event.code === 'Space'
  return keyLower === mainKey || event.code.toLowerCase() === `key${mainKey}`
}
