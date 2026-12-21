import { getProgressBridge } from '@/platform/progress-bridge'
import { useState, type ComponentProps } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
import { BurstRadarView } from './BurstRadarView'
import { ProgressWorkspace } from './ProgressWorkspace'

type Props = Omit<ComponentProps<typeof ProgressWorkspace>, 'mode'> & { onSelectTopic: (id: string) => void }

export function RadarWorkspace({ onSelectTopic, ...props }: Props) {
  const { t } = useI18n()
  const [longRange, setLongRange] = useState(false)
  return (
    <>
      <div className="flex shrink-0 gap-1 border-b border-[var(--rule)] px-4 py-1">
        <EditorialButton size="sm" aria-pressed={!longRange} onClick={() => setLongRange(false)}>24h</EditorialButton>
        {getProgressBridge() && <EditorialButton size="sm" aria-pressed={longRange} onClick={() => setLongRange(true)}>
          {t('pulse.r16.trends')}
        </EditorialButton>}
      </div>
      {longRange ? <ProgressWorkspace {...props} mode="trend" /> : <BurstRadarView category={props.category}
        revision={props.revision} onExplore={props.onExplore} onSelectTopic={onSelectTopic} />}
    </>
  )
}

