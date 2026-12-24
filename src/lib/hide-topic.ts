import { tr } from '@/i18n/runtime'
import { getSettingsSnapshot, updateSettings } from '@/settings/store'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { showToast } from './toast-store'
import { UNDO_MS } from './undo-window'

function withHiddenTopics(settings: DesktopSettingsV1, change: (ids: string[]) => string[]): DesktopSettingsV1 {
  return { ...settings, reading: { ...settings.reading, hiddenTopicIds: change(settings.reading.hiddenTopicIds ?? []) } }
}

/** Hides one topic. Undo takes back this topic only and leaves the rest of the list as it is by then. */
export function hideTopicWithUndo(topicId: string): void {
  const hidden = () => getSettingsSnapshot().settings.reading.hiddenTopicIds ?? []
  if (hidden().includes(topicId)) return
  updateSettings((current) => withHiddenTopics(current, (ids) => ids.includes(topicId) ? ids : [...ids, topicId]))
  if (!hidden().includes(topicId)) return
  showToast({
    presentation: 'paper', tone: 'success', message: tr('r31.pulse.topicHidden'), durationMs: UNDO_MS,
    actionLabel: tr('r30.curation.undo'),
    onAction: () => updateSettings((current) => withHiddenTopics(current, (ids) => ids.filter((id) => id !== topicId))),
  })
}
