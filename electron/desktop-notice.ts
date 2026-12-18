import { Notification } from 'electron'
import { isAlertMuted, isWithinQuietHours } from './backend/alerts'
import { mainT } from './i18n-main'

export const DESKTOP_NOTICE_AUTO_DISMISS_MS = 3000
export const DESKTOP_NOTICE_DEDUPE_WINDOW_MS = 60_000
export const DESKTOP_NOTICE_MAX_ACTIVE = 3
const OVERFLOW_DEBOUNCE_MS = 250

export interface DesktopNoticeRequest {
  title: string
  body: string
  category: 'tray-hint' | 'alert-batch' | 'rule' | 'due-review' | 'overflow-summary'
  respectQuietAndMute?: boolean
  dedupe?: boolean
  onClick?: () => void
  settings?: unknown
  now?: Date
}

interface DesktopNoticeConfig {
  onFocusMainWindow: () => void
  getSettings: () => unknown
  localeT: typeof mainT
  enabled?: boolean
}
type DesktopNoticeResult = { shown: true } | {
  shown: false
  reason: 'suppressed' | 'unsupported' | 'deduped' | 'queued' | 'failed'
}

interface ActiveNotice {
  notification: Notification
  timer?: ReturnType<typeof setTimeout>
  clicked: boolean
}

const activeNotices = new Set<ActiveNotice>()
const recentTitles = new Map<string, number>()
let config: DesktopNoticeConfig | undefined
let disposed = false
let overflowCount = 0
let overflowOnReview: (() => void) | undefined
let overflowTimer: ReturnType<typeof setTimeout> | undefined

export function configureDesktopNotice(options: DesktopNoticeConfig): void {
  config = options
}

function policySuppresses(settings: unknown, now: Date): boolean {
  const reminders = (settings as { reminders?: {
    mutedUntil?: unknown
    quietHoursEnabled?: unknown
    quietHoursStart?: unknown
    quietHoursEnd?: unknown
  } } | undefined | null)?.reminders
  return isAlertMuted(typeof reminders?.mutedUntil === 'string' ? reminders.mutedUntil : '', now) ||
    isWithinQuietHours(now, reminders?.quietHoursEnabled !== false,
      typeof reminders?.quietHoursStart === 'string' ? reminders.quietHoursStart : '22:00',
      typeof reminders?.quietHoursEnd === 'string' ? reminders.quietHoursEnd : '08:00')
}

function flushOverflow(): void {
  overflowTimer = undefined
  if (disposed || !overflowCount || activeNotices.size >= DESKTOP_NOTICE_MAX_ACTIVE) return
  const count = overflowCount
  const onClick = overflowOnReview
  overflowCount = 0
  overflowOnReview = undefined
  const settings = config?.getSettings()
  if (config?.enabled === false || policySuppresses(settings, new Date()) || !Notification.isSupported()) return
  const t = config?.localeT ?? mainT
  showNativeNotice(
    t('r25.noticeOverflowTitle', settings),
    t('r25.noticeOverflowBody', settings).replace('{count}', String(count)),
    onClick,
  )
}

function scheduleOverflow(): void {
  if (disposed || overflowTimer || !overflowCount) return
  overflowTimer = setTimeout(flushOverflow, OVERFLOW_DEBOUNCE_MS)
  overflowTimer.unref?.()
}

function clearNoticeTimer(entry: ActiveNotice): void {
  clearTimeout(entry.timer)
  entry.timer = undefined
}

function releaseNotice(entry: ActiveNotice): boolean {
  if (!activeNotices.delete(entry)) return false
  clearNoticeTimer(entry)
  if (activeNotices.size < DESKTOP_NOTICE_MAX_ACTIVE) scheduleOverflow()
  return true
}

function closeNotice(entry: ActiveNotice): void {
  if (!releaseNotice(entry)) return
  try { entry.notification.close() } catch { /* The native notification may already be gone. */ }
}

function showNativeNotice(title: string, body: string, onClick?: () => void): boolean {
  let pending: ActiveNotice | undefined
  try {
    const notification = new Notification({ title, body })
    const entry: ActiveNotice = { notification, clicked: false }
    pending = entry
    notification.on('click', () => {
      if (entry.clicked || !activeNotices.has(entry)) return
      entry.clicked = true
      clearNoticeTimer(entry)
      try {
        config?.onFocusMainWindow()
        onClick?.()
      } catch {
        // A closing window must not prevent native notification cleanup.
      } finally {
        closeNotice(entry)
      }
    })
    notification.once('close', () => releaseNotice(entry))
    notification.once('failed', () => releaseNotice(entry))
    // Register before show(): a synchronous native failure must release the entry too.
    entry.timer = setTimeout(() => closeNotice(entry), DESKTOP_NOTICE_AUTO_DISMISS_MS)
    entry.timer.unref?.()
    activeNotices.add(entry)
    notification.show()
    return activeNotices.has(entry)
  } catch {
    if (pending) closeNotice(pending)
    return false
  }
}

export function showDesktopNotice(request: DesktopNoticeRequest): DesktopNoticeResult {
  if (disposed || config?.enabled === false) return { shown: false, reason: 'suppressed' }
  const now = request.now ?? new Date()
  const settings = request.settings ?? config?.getSettings()
  if (request.respectQuietAndMute !== false && policySuppresses(settings, now)) {
    return { shown: false, reason: 'suppressed' }
  }
  if (!Notification.isSupported()) return { shown: false, reason: 'unsupported' }
  const at = now.getTime()
  for (const [key, previous] of recentTitles) {
    if (at - previous >= DESKTOP_NOTICE_DEDUPE_WINDOW_MS) recentTitles.delete(key)
  }
  const key = request.dedupe === false ? '' : request.title.trim().toLowerCase()
  if (key && recentTitles.has(key)) return { shown: false, reason: 'deduped' }
  if (activeNotices.size >= DESKTOP_NOTICE_MAX_ACTIVE) {
    overflowCount += 1
    if (request.category === 'due-review') overflowOnReview ??= request.onClick
    if (key) recentTitles.set(key, at)
    scheduleOverflow()
    return { shown: false, reason: 'queued' }
  }
  if (!showNativeNotice(request.title, request.body, request.onClick)) return { shown: false, reason: 'failed' }
  if (key) recentTitles.set(key, at)
  return { shown: true }
}

export function disposeDesktopNotices(): void {
  disposed = true
  clearTimeout(overflowTimer)
  overflowTimer = undefined
  overflowCount = 0
  overflowOnReview = undefined
  for (const entry of activeNotices) closeNotice(entry)
  recentTitles.clear()
}

export function resetDesktopNoticeStateForTests(): void {
  disposeDesktopNotices()
  config = undefined
  disposed = false
}
