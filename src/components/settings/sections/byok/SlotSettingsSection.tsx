import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1, SlotKey } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { SettingRow } from '../../SettingRow'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

const SLOT_META: Array<{ key: SlotKey; title: string; subtitle: string }> = [
  {
    key: 'clusterModel',
    get title() { return tr('settings.hotSpotClassificationAndTemperature2') },
    get subtitle() { return tr('settings.forCrossLanguageTopicClassification') },
  },
  {
    key: 'translateModel',
    get title() { return tr('settings.foreignLanguageNewsTranslation') },
    get subtitle() { return tr('settings.forForeignLanguageCitationsAnd') },
  },
  {
    key: 'fastDebateModel',
    get title() { return tr('settings.multiPartyResearchAndAnalysis') },
    get subtitle() { return tr('settings.multipleRoundsOfOpinionDiscussions') },
  },
  {
    key: 'swarmAgentModel',
    get title() { return tr('settings.trendDeductionSimulation') },
    get subtitle() { return tr('settings.usedToSimulateMultiGroup') },
  },
  {
    key: 'reportModel',
    get title() { return tr('settings.summaryAndReview2') },
    get subtitle() { return tr('settings.usedToGenerateAnalysisSummaries') },
  },
]

export function SlotSettingsSection({ settings }: { settings: SettingsV1 }) {
  const { t } = useI18n()
  const { byok } = settings
  const dByok = DEFAULT_SETTINGS.byok

  return (
      <section aria-label={t('settings.modelSettingsForEachLink')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.modelSettingsForEachLink')}</h2>

        <div>
          {SLOT_META.map((slot) => {
            const current = byok.slots[slot.key]
            const def = dByok.slots[slot.key]
            const activeProvider =
              byok.providers.find((p) => p.id === current.providerId) ?? byok.providers[0]
            const isModified =
              current.providerId !== def.providerId || current.model !== def.model

            return (
              <SettingRow
                key={slot.key}
                label={slot.title}
                description={slot.subtitle}
                modified={isModified}
                onReset={() =>
                  updateSettings((prev) => ({
                    ...prev,
                    byok: {
                      ...prev.byok,
                      slots: { ...prev.byok.slots, [slot.key]: def },
                    },
                  }))
                }
              >
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={t('settings.services', { title: slot.title })}
                    value={activeProvider.id}
                    onChange={(ev) => {
                      const nextProv =
                        byok.providers.find((p) => p.id === ev.target.value) ?? byok.providers[0]
                      updateSettings((prev) => ({
                        ...prev,
                        byok: {
                          ...prev.byok,
                          slots: {
                            ...prev.byok.slots,
                            [slot.key]: {
                              providerId: nextProv.id,
                              model: nextProv.models[0] ?? 'default-model',
                            },
                          },
                        },
                      }))
                    }}
                    className="gn-input gn-caption h-8 cursor-pointer font-medium"
                  >
                    {byok.providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label={t('settings.model', { title: slot.title })}
                    value={current.model}
                    onChange={(ev) =>
                      updateSettings((prev) => ({
                        ...prev,
                        byok: {
                          ...prev.byok,
                          slots: {
                            ...prev.byok.slots,
                            [slot.key]: {
                              providerId: activeProvider.id,
                              model: ev.target.value,
                            },
                          },
                        },
                      }))
                    }
                    className="gn-input gn-meta h-8 min-w-[160px] cursor-pointer font-mono"
                  >
                    {activeProvider.models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </SettingRow>
            )
          })}
        </div>
      </section>
  )
}
