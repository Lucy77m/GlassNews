import { useState } from 'react'
import { hasBilingualTopic } from '@/core/state-honesty-pure'
import { TemperatureSpectrumBar } from '@/components/charts/TemperatureSpectrumBar'
import { Badge } from '@/components/common/Badge'
import { EditorialButton } from '@/components/common/EditorialButton'
import { RailColumn } from '@/components/common/RailColumn'
import type { TopicCluster } from '@/contracts/glassnews'
import { useI18n } from '@/i18n/useI18n'
import { computeRegionMetrics, formatShare, getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { currentPaper } from '@/settings/apply'
import { computeEffectiveMinFontPx } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { paperSpec } from '@/styles/desk-papers'
import { SAMPLE_CLUSTER } from './sample-cluster'

type SettingsInspectorProps = {
  settings: SettingsV1
  previewAppearance: Partial<SettingsV1['appearance']> | null
  cluster: TopicCluster | null
  onOpenContrast: () => void
}

/** 「外观与阅读」栏右侧的实时排版预览；其他栏不显示。 */
export function SettingsInspector({ settings, previewAppearance, cluster, onOpenContrast }: SettingsInspectorProps) {
  const { t } = useI18n()
  const [sample, setSample] = useState(false)
  return (
    <RailColumn
      ariaLabel={t('settings.previewAndStatusBarOn')}
      header={
        <>
          <div className="gn-ui flex items-center gap-2 font-semibold text-[var(--ink)]">
            <h2>{t('settings.layoutRealTimePreview')}</h2>
            {previewAppearance && <Badge tone="accent" className="px-2">{t('settings.previewing2')}</Badge>}
          </div>
          <EditorialButton size="sm" className="text-[var(--accent)]" onClick={() => setSample(!sample)}>
            {t(sample ? 'settings.previewWithCurrentIssue' : 'settings.cutToSampleEssay')}
          </EditorialButton>
        </>
      }
    >
      <BroadsheetProofCard sample={sample} settings={settings} previewAppearance={previewAppearance}
        liveCluster={cluster} onOpenContrast={onOpenContrast} />
    </RailColumn>
  )
}

function BroadsheetProofCard({
  sample,
  settings,
  previewAppearance,
  liveCluster,
  onOpenContrast,
}: {
  sample: boolean
  settings: SettingsV1
  previewAppearance: Partial<SettingsV1['appearance']> | null
  liveCluster: TopicCluster | null
  onOpenContrast: () => void
}) {
  const { t } = useI18n()

  const effective = { ...settings.appearance, ...previewAppearance }
  const activePaper = paperSpec(currentPaper(effective))
  const targetCluster = !sample && liveCluster ? liveCluster : SAMPLE_CLUSTER
  const theme = getClusterCategoryTheme(targetCluster)
  const metrics = computeRegionMetrics(targetCluster)
  const minFont = computeEffectiveMinFontPx(effective.fontScale)

  return (
    <div className="space-y-4">
      <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--sheet)] p-5 shadow-[var(--shadow-card)]">
        <div className="gn-meta flex items-center justify-between border-b border-[var(--rule)] pb-2 text-[var(--ink-subtle)] tabular-nums">
          <span className="font-semibold text-[var(--accent)]">{theme.label}{' '}{t('settings.preview')}</span>
          {hasBilingualTopic(targetCluster) && (
            <span>{t('common.temperatureDifference')}{' '}{targetCluster.temperatureGapScore}/100</span>
          )}
        </div>

        <h3
          className="font-editorial mt-3 font-semibold tracking-[-0.02em] text-[var(--ink)]"
          style={{
            fontSize: `max(12px, calc(21px * ${effective.fontScale}))`,
            lineHeight: 1.25,
          }}
        >
          {targetCluster.headline}
        </h3>

        <p
          className="mt-2.5 text-[var(--ink-muted)]"
          style={{
            fontSize: `max(12px, calc(14px * ${effective.fontScale}))`,
            lineHeight: effective.bodyLeading,
            maxWidth: `${effective.measureCh}ch`,
          }}
        >
          {targetCluster.neutralSummary}
        </p>

        <div className="mt-4 border-y border-[var(--rule)] py-3">
          <TemperatureSpectrumBar
            cluster={targetCluster}
            onOpenContrast={onOpenContrast}
            variant="card"
          />
        </div>

        <div className="mt-3 divide-y divide-[var(--rule)]">
          <div className="gn-row-py first:pt-1">
            <div className="gn-meta font-semibold text-[var(--accent)]">{t('settings.chinesePerspective')}{' '}{formatShare(metrics.cnSharePct)}
            </div>
            <p className="gn-prose mt-1 text-[var(--ink)]">{metrics.leadCnQuote?.text ?? t('settings.thereIsCurrentlyNoTraceable')}</p>
          </div>
          <div className="gn-row-py last:pb-1">
            <div className="gn-meta font-semibold text-[var(--ink-muted)]">{t('settings.englishPerspective')}{' '}{formatShare(metrics.enSharePct)}
            </div>
            <p className="font-quote gn-prose mt-1 italic text-[var(--ink)]">
              {metrics.leadEnQuote?.text ?? t('settings.thereIsCurrentlyNoTraceable2')}
            </p>
          </div>
        </div>
      </div>

      <div className="gn-panel gn-meta grid grid-cols-2 gap-3 p-3.5 tabular-nums">
        <div>
          <div className="text-[var(--ink-subtle)]">{t('settings.paperInk')}</div>
          <div className="mt-0.5 font-semibold text-[var(--ink)]">
            {activePaper.label} · {activePaper.inkLabel}
          </div>
        </div>
        <div>
          <div className="text-[var(--ink-subtle)]">{t('settings.zoomBottomLine')}</div>
          <div className="mt-0.5 font-semibold text-[var(--ink)]">
            {Math.round(effective.fontScale * 100)}% · ≥{minFont.toFixed(1)}px
          </div>
        </div>
        <div>
          <div className="text-[var(--ink-subtle)]">{t('settings.lineHeightLineWidth')}</div>
          <div className="mt-0.5 font-semibold text-[var(--ink)]">
            {effective.bodyLeading} · {effective.measureCh}ch
          </div>
        </div>
        <div>
          <div className="text-[var(--ink-subtle)]">{t('settings.interfaceDensity')}</div>
          <div className="mt-0.5 font-semibold text-[var(--ink)]">
            {effective.density === 'compact'
              ? t('settings.compact')
              : effective.density === 'relaxed'
                ? t('settings.stretch')
                : t('settings.standard')}
          </div>
        </div>
      </div>
    </div>
  )
}
