import { useEffect, useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type {
  TranslationDisplayMode,
  TranslationEngineKind,
  TranslationStyle,
  TranslationTargetLang,
} from '@/contracts/translation'
import { formatDateZh } from '@/lib/format'
import { isReminderMuted } from '@/lib/review-queue'
import { TRANSLATION_TARGET_LANG_OPTIONS } from '@/lib/translation-lang'
import { setSessionDisplayMode } from '@/lib/translation-store'
import { CATEGORY_LABELS, CATEGORY_ORDER } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import { DEFAULT_SETTINGS, formatExportFilename } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { EditorialToggle } from '../../controls/EditorialToggle'
import { SegmentedControl } from '../../controls/SegmentedControl'
import { SettingRow } from '../../SettingRow'
import { SiyuanExportSettings } from '../SiyuanExportSettings'
import { TtsAudioSettings } from '../TtsAudioSettings'
import { useI18n } from '@/i18n/useI18n'

const TEMPLATE_TOKENS = ['{id}', '{date}', '{domain}', '{format}']

export function BriefingRemindersSection({ settings }: { settings: SettingsV1 }) {
  const { t } = useI18n()
  const rem = settings.reminders
  const drem = DEFAULT_SETTINGS.reminders
  const b = settings.briefing
  const db = DEFAULT_SETTINGS.briefing
  const isMuted = isReminderMuted(rem.mutedUntil)

  const patchReminders = (patch: Partial<SettingsV1['reminders']>) => {
    updateSettings((prev) => ({
      ...prev,
      reminders: { ...prev.reminders, ...patch },
    }))
  }

  const patchBriefing = (patch: Partial<SettingsV1['briefing']>) => {
    updateSettings((prev) => ({
      ...prev,
      briefing: { ...prev.briefing, ...patch },
    }))
  }

  return (
    <>
      <section aria-label={t('settings.todaySQuickViewSettings')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.todaySQuickViewSettings')}</h2>

        <div>
          <SettingRow
            label={t('settings.automaticallyGenerateTodaySQuick')}
            description={t('settings.afterReachingTheSetTime')}
            modified={b.enabled !== db.enabled}
            onReset={() => patchBriefing({ enabled: db.enabled })}
          >
            <EditorialToggle
              ariaLabel={t('settings.automaticallyGenerateTodaySQuick')}
              checked={b.enabled}
              onChange={(enabled) => patchBriefing({ enabled })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.dailyGenerationTime')}
            description={t('settings.afterReachingTheLocalTime')}
            modified={b.scheduleTime !== db.scheduleTime}
            onReset={() => patchBriefing({ scheduleTime: db.scheduleTime })}
          >
            <input
              type="time"
              aria-label={t('settings.dailyGenerationTime')}
              value={b.scheduleTime}
              onChange={(ev) => patchBriefing({ scheduleTime: ev.target.value || db.scheduleTime })}
              className="gn-input gn-caption h-8 w-28 font-mono"
            />
          </SettingRow>

          <SettingRow
            label={t('settings.frontPageInclusionLimit')}
            description={t('settings.theMostPopularTopicsIncluded')}
            modified={b.maxTopics !== db.maxTopics}
            onReset={() => patchBriefing({ maxTopics: db.maxTopics })}
          >
            <SegmentedControl
              ariaLabel={t('settings.frontPageInclusionLimit')}
              value={b.maxTopics}
              onChange={(maxTopics) => patchBriefing({ maxTopics })}
              options={[
                { value: 5, label: t('settings.5Items') },
                { value: 8, label: t('settings.8Items') },
                { value: 12, label: t('settings.12Items') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.automaticOfflineCachingWhenGenerating')}
            description={t('settings.afterTheQuickGlanceIs')}
            modified={b.autoOfflineOnGenerate !== db.autoOfflineOnGenerate}
            onReset={() => patchBriefing({ autoOfflineOnGenerate: db.autoOfflineOnGenerate })}
          >
            <EditorialToggle
              ariaLabel={t('settings.automaticOfflineCachingWhenGenerating')}
              checked={b.autoOfflineOnGenerate}
              onChange={(autoOfflineOnGenerate) => patchBriefing({ autoOfflineOnGenerate })}
            />
          </SettingRow>
        </div>
      </section>
      <section aria-label={t('settings.localReminderSettings')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.localReminderSettings')}</h2>

        <div>
          <SettingRow
            label={t('settings.inAppExpirationReminder')}
            description={t('settings.whenEnteringTheForecastReview')}
            modified={rem.inAppDueBanner !== drem.inAppDueBanner}
            onReset={() => patchReminders({ inAppDueBanner: drem.inAppDueBanner })}
          >
            <EditorialToggle
              ariaLabel={t('settings.inAppExpirationReminder')}
              checked={rem.inAppDueBanner}
              onChange={(inAppDueBanner) => patchReminders({ inAppDueBanner })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.systemDesktopNotificationExpiryPrediction')}
            description={t('settings.desktopRemindersAreOnlyTriggered')}
            modified={rem.desktopNotifications !== drem.desktopNotifications}
            onReset={() => patchReminders({ desktopNotifications: drem.desktopNotifications })}
          >
            <EditorialToggle
              ariaLabel={t('settings.systemDesktopNotificationExpiryPrediction')}
              checked={rem.desktopNotifications}
              onChange={(desktopNotifications) => patchReminders({ desktopNotifications })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.aggregateExpirationForecastsAtStartup')}
            description={t('settings.afterTurningOnTheSystem')}
            modified={rem.notifyOnStartup !== drem.notifyOnStartup}
            onReset={() => patchReminders({ notifyOnStartup: drem.notifyOnStartup })}
          >
            <EditorialToggle
              ariaLabel={t('settings.aggregateExpirationForecastsAtStartup')}
              checked={rem.notifyOnStartup}
              onChange={(notifyOnStartup) => patchReminders({ notifyOnStartup })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.onlyRemindRelevantPredictionsOf')}
            description={t('settings.systemDesktopNotificationsAreOnly')}
            modified={rem.onlyPinnedTopics !== drem.onlyPinnedTopics}
            onReset={() => patchReminders({ onlyPinnedTopics: drem.onlyPinnedTopics })}
          >
            <EditorialToggle
              ariaLabel={t('settings.onlyRemindRelevantPredictionsOf')}
              checked={rem.onlyPinnedTopics}
              onChange={(onlyPinnedTopics) => patchReminders({ onlyPinnedTopics })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.payAttentionToKeywordHit')}
            description={t('settings.whenTheBackgroundSynchronizationCaptures')}
            modified={rem.boostKeywordAlerts !== drem.boostKeywordAlerts}
            onReset={() => patchReminders({ boostKeywordAlerts: drem.boostKeywordAlerts })}
          >
            <EditorialToggle
              ariaLabel={t('settings.payAttentionToKeywordHit')}
              checked={rem.boostKeywordAlerts}
              onChange={(boostKeywordAlerts) => patchReminders({ boostKeywordAlerts })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.payAttentionToTopicUpdate')}
            description={t('settings.mergeRemindersWhenNewInformation')}
            modified={rem.watchedTopicAlerts !== drem.watchedTopicAlerts}
            onReset={() => patchReminders({ watchedTopicAlerts: drem.watchedTopicAlerts })}
          >
            <EditorialToggle
              ariaLabel={t('settings.payAttentionToTopicUpdate')}
              checked={rem.watchedTopicAlerts}
              onChange={(watchedTopicAlerts) => patchReminders({ watchedTopicAlerts })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.githubTrackingWarehouseNewVersion')}
            description={t('settings.whenRefreshingTheTrackingWarehouse')}
            modified={rem.githubReleaseAlerts !== drem.githubReleaseAlerts}
            onReset={() => patchReminders({ githubReleaseAlerts: drem.githubReleaseAlerts })}
          >
            <EditorialToggle
              ariaLabel={t('settings.githubTrackingWarehouseNewVersion')}
              checked={rem.githubReleaseAlerts}
              onChange={(githubReleaseAlerts) => patchReminders({ githubReleaseAlerts })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.todaySQuickGlanceReady')}
            description={t('settings.aLightweightReminderIsSent')}
            modified={rem.dailyBriefingAlerts !== drem.dailyBriefingAlerts}
            onReset={() => patchReminders({ dailyBriefingAlerts: drem.dailyBriefingAlerts })}
          >
            <EditorialToggle
              ariaLabel={t('settings.todaySQuickGlanceReady')}
              checked={rem.dailyBriefingAlerts}
              onChange={(dailyBriefingAlerts) => patchReminders({ dailyBriefingAlerts })}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.doNotDisturbPeriod')}
            description={t('settings.suspendSystemDesktopNotificationsDuring')}
            modified={
              rem.quietHoursEnabled !== drem.quietHoursEnabled ||
              rem.quietHoursStart !== drem.quietHoursStart ||
              rem.quietHoursEnd !== drem.quietHoursEnd
            }
            onReset={() =>
              patchReminders({
                quietHoursEnabled: drem.quietHoursEnabled,
                quietHoursStart: drem.quietHoursStart,
                quietHoursEnd: drem.quietHoursEnd,
              })
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <EditorialToggle
                ariaLabel={t('settings.turnOnDoNotDisturb')}
                checked={rem.quietHoursEnabled}
                onChange={(quietHoursEnabled) => patchReminders({ quietHoursEnabled })}
              />
              {rem.quietHoursEnabled && (
                <>
                  <input
                    type="time"
                    aria-label={t('settings.doNotDisturbStartTime')}
                    value={rem.quietHoursStart}
                    onChange={(ev) => patchReminders({ quietHoursStart: ev.target.value || drem.quietHoursStart })}
                    className="gn-input gn-caption h-8 w-24 font-mono"
                  />
                  <span className="gn-meta text-[var(--ink-subtle)]">{t('settings.to')}</span>
                  <input
                    type="time"
                    aria-label={t('settings.doNotDisturbEndTime')}
                    value={rem.quietHoursEnd}
                    onChange={(ev) => patchReminders({ quietHoursEnd: ev.target.value || drem.quietHoursEnd })}
                    className="gn-input gn-caption h-8 w-24 font-mono"
                  />
                </>
              )}
            </div>
          </SettingRow>

          <SettingRow
            label={t('settings.reminderSilentControl')}
            description={
              isMuted
                ? t('settings.inAppAndDesktopExpiry', { v0: formatDateZh(rem.mutedUntil) })
                : t('settings.whenTemporarilyReducingRemindersYou')
            }
            modified={isMuted}
            onReset={() => patchReminders({ mutedUntil: '' })}
          >
            {isMuted ? (
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() => patchReminders({ mutedUntil: '' })}
              >{t('settings.restoreReminderNow')}</EditorialButton>
            ) : (
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() =>
                  patchReminders({
                    mutedUntil: new Date(Date.now() + 7 * 24 * 3_600_000).toISOString(),
                  })
                }
              >{t('settings.snoozeRemindersFor7Days')}</EditorialButton>
            )}
          </SettingRow>
        </div>
      </section>
    </>
  )
}
