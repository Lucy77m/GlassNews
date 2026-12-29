import { getProgressBridge } from '@/platform/progress-bridge'
import { useState, type ComponentProps } from 'react'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { useI18n } from '@/i18n/useI18n'
import { BurstRadarView } from './BurstRadarView'
import { ProgressWorkspace } from './ProgressWorkspace'
import { PulseViewToggle } from './PulseViewToggle'
import type { PulseWorkspaceModel } from './pulse-workspace-model'

type Props = Omit<ComponentProps<typeof ProgressWorkspace>, 'mode'> & {
  model: PulseWorkspaceModel
  onSelectTopic: (id: string) => void
}

export function RadarWorkspace({ model, onSelectTopic, ...props }: Props) {
  const { t } = useI18n()
  const [range, setRange] = useState<'day' | 'week' | 'month'>('day')
  return (
    <>
      <PulseViewToggle model={model}>
        {getProgressBridge() && <SegmentedControl compact ariaLabel={t('pulse.r39.range')} value={range} onChange={setRange}
          options={[
            { value: 'day', label: t('pulse.r39.rangeDay') },
            { value: 'week', label: t('pulse.r16.days', { days: 7 }) },
            { value: 'month', label: t('pulse.r16.days', { days: 30 }) },
          ]} />}
      </PulseViewToggle>
      {range !== 'day' ? <ProgressWorkspace {...props} key={range + props.category}
        days={range === 'week' ? 7 : 30} mode="trend" /> : <BurstRadarView category={props.category}
        revision={props.revision} onExplore={props.onExplore} onSelectTopic={onSelectTopic} />}
    </>
  )
}
