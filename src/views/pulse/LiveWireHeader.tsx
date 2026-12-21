import type { TopicCluster } from '@/contracts/glassnews'
import { GlassTabs } from '@/components/liquid-glass'
import { RankSparklinePopover } from '@/components/pulse/RankSparklinePopover'
import { useI18n } from '@/i18n/useI18n'
import type { PulseSortMode } from './LiveWireRail'

const SORT_OPTIONS = [
  ['heat', 'settings.pressHeat'],
  ['latest', 'settings.pressLatest'],
  ['gap', 'settings.accordingToTemperatureDifference'],
] as const

export function LiveWireHeader({ clusters, selectedClusterId, gapAvailable, sortMode, onSortChange }: {
  clusters: TopicCluster[]
  selectedClusterId: string
  gapAvailable: boolean
  sortMode: PulseSortMode
  onSortChange: (next: PulseSortMode) => void
}) {
  const { t } = useI18n()
  const selectedCluster = clusters.find((cluster) => cluster.id === selectedClusterId) ?? null
  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="gn-caption whitespace-nowrap font-semibold">{t('modals.hotspot')}{' '}<span className="gn-meta font-normal text-[var(--ink-subtle)]">{clusters.length}</span>
        </div>
        {selectedCluster && selectedCluster.sparkline24h.length > 0 && (
          <RankSparklinePopover points={selectedCluster.sparkline24h.map((heat) => ({ heat }))} />
        )}
      </div>
      <GlassTabs size="xs" aria-label={t('pulse.sortBy')} value={gapAvailable ? sortMode : 'heat'}
        onValueChange={(next) => { if (next === 'gap' && !gapAvailable) return; onSortChange(next) }}
        options={SORT_OPTIONS.map(([value, label]) => ({
          value,
          label: value === 'gap' && !gapAvailable
            ? <span className="opacity-45" title={t('pulse.gapSortLockedHint')}>{t(label)}</span>
            : t(label),
        }))} />
    </div>
  )
}
