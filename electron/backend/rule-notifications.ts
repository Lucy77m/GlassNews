import { showDesktopNotice } from '../desktop-notice'
import type { AlertEvaluationSettings } from './alerts'
import type { RuleEvaluationResult } from './rule-engine'

export function showRuleNotification(
  notifications: RuleEvaluationResult['desktopNotifications'],
  reminders: AlertEvaluationSettings['reminders'],
  now = new Date(),
): number {
  const first = notifications[0]
  if (!first || !reminders.desktopNotifications) return 0
  const result = showDesktopNotice({
    title: first.title,
    body: first.body,
    category: 'rule',
    settings: { reminders },
    now,
  })
  return result.shown ? 1 : 0
}

