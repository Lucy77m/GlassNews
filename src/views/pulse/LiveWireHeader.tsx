import type { ReactNode } from 'react'
import type { TopicCluster } from '@/contracts/glassnews'
import { GlassTabs } from '@/components/liquid-glass'
import { RankSparklinePopover } from '@/components/pulse/RankSparklinePopover'
import { useI18n } from '@/i18n/useI18n'
import type { PulseSortMode } from './LiveWireRail'

const SORT_OPTIONS = [
  ['heat', 'r31.pulse.sortHeat'],
  ['latest', 'r31.pulse.sortLatest'],
  ['gap', 'r31.pulse.sortGap'],
] as const

/** Two rows at most: title, count and order first; the reading controls below. */
export function LiveWireHeader({ calmMode, clusters, selectedClusterId, gapAvailable, sortMode, onSortChange, children }: {
  calmMode?: boolean
  clusters: TopicCluster[]
  selectedClusterId: string
  gapAvailable: boolean
  sortMode: PulseSortMode
  onSortChange: (next: PulseSortMode) => void
  children: ReactNode
}) {
  const { t } = useI18n()
  const selectedCluster = clusters.find((cluster) => cluster.id === selectedClusterId) ?? null
  return (
    <div data-pulse-list-header="" className="relative flex w-full min-w-0 flex-col gap-1">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="gn-ui whitespace-nowrap font-semibold">{t('r31.pulse.listTitle')}{!calmMode && <span className="gn-meta ml-2 font-normal text-[var(--ink-subtle)]">{clusters.length}</span>}
          </div>
          {selectedCluster && selectedCluster.sparkline24h.length > 0 && (
            <RankSparklinePopover points={selectedCluster.sparkline24h.map((heat) => ({ heat }))} />
          )}
        </div>
        <GlassTabs size="xs" aria-label={t('pulse.sortBy')} value={sortMode === 'gap' && !gapAvailable ? 'heat' : sortMode}
          onValueChange={(next) => { if (next === 'gap' && !gapAvailable) return; onSortChange(next) }}
          options={SORT_OPTIONS.map(([value, label]) => ({
            value,
            label: value === 'gap' && !gapAvailable
              ? <span className="opacity-45" title={t('pulse.gapSortLockedHint')}>{t(label)}</span>
              : t(label),
          }))} />
      </div>
      <div className="flex min-h-7 items-center gap-1">{children}</div>
    </div>
  )
}
