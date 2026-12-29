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
  const [range, setRange] = useState<'day' | 'trend'>('day')
  return (
    <>
      <PulseViewToggle model={model}>
        {getProgressBridge() && <SegmentedControl compact ariaLabel={t('pulse.r39.range')} value={range} onChange={setRange}
          options={[
            { value: 'day', label: t('pulse.r39.rangeDay') },
            { value: 'trend', label: t('pulse.r39.rangeTrend') },
          ]} />}
      </PulseViewToggle>
      {range === 'trend' ? <ProgressWorkspace {...props} mode="trend" /> : <BurstRadarView category={props.category}
        revision={props.revision} onExplore={props.onExplore} onSelectTopic={onSelectTopic} />}
    </>
  )
}
