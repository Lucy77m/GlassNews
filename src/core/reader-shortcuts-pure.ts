export const READER_SHORTCUT_VIEWS = ['realtime', 'channels', 'github', 'watchlist', 'ai_desk'] as const
const shortcuts = [...READER_SHORTCUT_VIEWS, 'search', 'settings', 'sidebar', 'right-rail', 'help'] as const
export type ReaderShortcut = typeof shortcuts[number]

export const READER_SHORTCUT_CONFIRM = 'reader-web:confirm-shortcut'

export function readerShortcutMenuCommand(shortcut: ReaderShortcut): string {
  return `reader-shortcut:${shortcut}`
}

export function readReaderShortcutMenuCommand(command: string): ReaderShortcut | undefined {
  return shortcuts.find((shortcut) => readerShortcutMenuCommand(shortcut) === command)
}

export function isReaderShortcutView(shortcut: ReaderShortcut): shortcut is typeof READER_SHORTCUT_VIEWS[number] {
  return READER_SHORTCUT_VIEWS.some((view) => view === shortcut)
}

export function resolveReaderShortcut(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'repeat'>,
  scope: 'host' | 'original-page' = 'host',
): ReaderShortcut | undefined {
  const { key, code, ctrlKey, metaKey, altKey, shiftKey } = event
  if (event.isComposing || event.repeat || altKey || (ctrlKey && metaKey) || ['Dead', 'Process', 'Unidentified'].includes(key)) return
  if (ctrlKey || metaKey) {
    if (!shiftKey && key.toLowerCase() === 'k') return 'search'
    if (!shiftKey && key === ',') return 'settings'
    if (key === '\\' || key === '|' || code === 'Backslash') return shiftKey ? 'right-rail' : 'sidebar'
    return
  }
  if (key === '?') return 'help'
  if (scope === 'original-page' && !shiftKey) {
    // R29 adds the bare aliases only in the non-editing original webpage.
    if (key === ',') return 'settings'
    if (key === '\\') return 'sidebar'
  }
  if (!shiftKey && /^[1-5]$/.test(key)) return READER_SHORTCUT_VIEWS[Number(key) - 1]
}

const inputSelector = 'input,textarea,select,option,iframe,frame,[contenteditable]:not([contenteditable="false"]),' +
  '[role~="textbox"],[role~="searchbox"],[role~="combobox"],[role~="spinbutton"],[role~="listbox"],[role~="slider"],' +
  '[role~="grid"],[role~="tree"],[role~="menu"],[role~="tablist"],[role~="application"],[role~="dialog"]'

function isEditableOrComposite(target: EventTarget | null): boolean {
  if (!target || (target as Node).nodeType !== 1) return false
  const element = target as HTMLElement
  return element.isContentEditable || Boolean(element.closest(inputSelector))
}

/** Disambiguate the actual time-of-keypress focus, not a periodically cached focus flag. */
export function hasSafeReaderShortcutFocus(doc: Document, path: EventTarget[]): boolean {
  if (!doc.hasFocus() || doc.visibilityState !== 'visible' || doc.designMode?.toLowerCase() === 'on' ||
      !path.length || path.some(isEditableOrComposite)) return false
  let active: Element | null = doc.activeElement
  while (active?.shadowRoot?.activeElement) {
    if (isEditableOrComposite(active)) return false
    active = active.shadowRoot.activeElement
  }
  if (!active || isEditableOrComposite(active)) return false
  // With no focused element, Chromium reports body as active. :focus-within also
  // detects focus inside a closed shadow root. Do not guess inside a custom editor.
  if (active === doc.body || active === doc.documentElement) {
    try { return !active.matches(':focus-within') } catch { return false }
  }
  return active.localName === 'a' || active.localName === 'button'
}
