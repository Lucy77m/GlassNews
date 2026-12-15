import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type {DesktopSettingsV1} from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'

export function ModelBudgets({byok}:{byok:DesktopSettingsV1['byok']}){
  const dByok=DEFAULT_SETTINGS.byok
  return (
      <section aria-label="讨论轮数与消耗上限">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          讨论轮数与消耗上限
        </h2>

        <div>
          <SettingRow
            label="多方研判默认轮数"
            description="限制观点讨论轮数，控制单次分析耗时与费用。"
            modified={byok.debateMaxRounds !== dByok.debateMaxRounds}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                byok: { ...prev.byok, debateMaxRounds: dByok.debateMaxRounds },
              }))
            }
          >
            <SegmentedControl
              ariaLabel="多方研判默认轮数"
              value={byok.debateMaxRounds}
              onChange={(debateMaxRounds) =>
                updateSettings((prev) => ({
                  ...prev,
                  byok: { ...prev.byok, debateMaxRounds },
                }))
              }
              options={[
                { value: 2, label: '2 轮（较快）' },
                { value: 3, label: '3 轮（深入）' },
              ]}
            />
          </SettingRow>

          <SettingRow label="单次访谈 Token 预算" description="每次单独计量。提示词估算可能偏低，已发出的请求可能超出预算并产生费用。">
            <SegmentedControl ariaLabel="访谈预算" value={byok.interviewTokenBudget}
              onChange={interviewTokenBudget=>updateSettings(prev=>({...prev,byok:{...prev.byok,interviewTokenBudget}}))}
              options={[2000,4000,8000].map(value=>({value,label:String(value)}))}/>
          </SettingRow>
          <SettingRow
            label="单次推演 Token 上限"
            description="单次趋势推演达到该上限后自动停止，保留已完成步骤，避免产生过高费用。"
            modified={byok.swarmTokenBudget !== dByok.swarmTokenBudget}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                byok: { ...prev.byok, swarmTokenBudget: dByok.swarmTokenBudget },
              }))
            }
          >
            <SegmentedControl
              ariaLabel="单次推演 Token 上限"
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
