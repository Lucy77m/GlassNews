import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type {DesktopSettingsV1} from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'
import { useI18n } from '@/i18n/useI18n'

export function ModelBudgets({byok}:{byok:DesktopSettingsV1['byok']}){
  const { t } = useI18n()
  const dByok=DEFAULT_SETTINGS.byok
  return (
      <section data-settings-anchor="byok-budgets" aria-label={t('settings.discussTheNumberOfRounds')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.discussTheNumberOfRounds')}</h2>

        <div>
          <SettingRow
            label={t('settings.multiPartyResearchAndJudgment')}
            description={t('settings.limitTheNumberOfRounds')}
            modified={byok.debateMaxRounds !== dByok.debateMaxRounds}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                byok: { ...prev.byok, debateMaxRounds: dByok.debateMaxRounds },
              }))
            }
          >
            <SegmentedControl
              ariaLabel={t('settings.multiPartyResearchAndJudgment')}
              value={byok.debateMaxRounds}
              onChange={(debateMaxRounds) =>
                updateSettings((prev) => ({
                  ...prev,
                  byok: { ...prev.byok, debateMaxRounds },
                }))
              }
              options={[
                { value: 2, label: t('settings.2RoundsFaster') },
                { value: 3, label: t('settings.3RoundsDeep') },
              ]}
            />
          </SettingRow>

          <SettingRow label={t('settings.tokenBudgetForASingle')} description={t('settings.measureIndividuallyEachTimePrompt')}>
            <SegmentedControl ariaLabel={t('settings.interviewBudget')} value={byok.interviewTokenBudget}
              onChange={interviewTokenBudget=>updateSettings(prev=>({...prev,byok:{...prev.byok,interviewTokenBudget}}))}
              options={[2000,4000,8000].map(value=>({value,label:String(value)}))}/>
          </SettingRow>
          <SettingRow
            label={t('settings.theUpperLimitOfToken')}
            description={t('settings.onceASingleTrendDeduction')}
            modified={byok.swarmTokenBudget !== dByok.swarmTokenBudget}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                byok: { ...prev.byok, swarmTokenBudget: dByok.swarmTokenBudget },
              }))
            }
          >
            <SegmentedControl
              ariaLabel={t('settings.theUpperLimitOfToken')}
              value={byok.swarmTokenBudget}
              onChange={(swarmTokenBudget) =>
                updateSettings((prev) => ({
                  ...prev,
                  byok: { ...prev.byok, swarmTokenBudget },
                }))
              }
              options={[
                { value: 8000, label: '8,000' },
                { value: 16000, label: '16,000' },
                { value: 32000, label: '32,000' },
              ]}
            />
          </SettingRow>
        </div>
      </section>
  )
}
