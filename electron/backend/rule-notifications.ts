import { Notification } from 'electron'
import { isWithinQuietHours, type AlertEvaluationSettings } from './alerts'
import type { RuleEvaluationResult } from './rule-engine'

export function showRuleNotification(
  notifications: RuleEvaluationResult['desktopNotifications'],
  reminders: AlertEvaluationSettings['reminders'],
  now = new Date(),
): number {
  const first = notifications[0]
  if (!first || !reminders.desktopNotifications || !Notification.isSupported()) return 0
  if (Date.parse(reminders.mutedUntil) > now.getTime()) return 0
  if (isWithinQuietHours(now, reminders.quietHoursEnabled, reminders.quietHoursStart, reminders.quietHoursEnd)) return 0
  new Notification({ title: first.title, body: first.body }).show()
  return 1
}

