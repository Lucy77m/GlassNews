import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import type { TopicDomainTheme } from '@/contracts/glassnews'
import type { CaptureTargetMode } from '@/lib/workspace-actions'
import { DOMAIN_LABELS } from '@/lib/workspace-filters'

import type { useCapturePanel } from './useCapturePanel'

export function CaptureTarget({ model }: { model: ReturnType<typeof useCapturePanel> }) {
  const {
    clusters,
    t,
    targetMode,
    setTargetMode,
    selectedClusterId,
    setSelectedClusterId,
    newHeadline,
    setNewHeadline,
    domainTheme,
    setDomainTheme,
  } = model
  return (
    <div className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)]/85 p-3.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="gn-meta font-medium text-[var(--ink-muted)]">{t('modals.writeTarget')}</span>
      <SegmentedControl<CaptureTargetMode>
        ariaLabel={t('modals.importWriteTarget')}
        compact
        value={targetMode}
        onChange={(next) => {
          if (next === 'existing' && clusters.length === 0) return
          setTargetMode(next)
        }}
        options={
          clusters.length > 0
            ? [
                { value: 'existing', label: t('modals.appendToExistingHotspot') },
                { value: 'new', label: t('modals.createANewLocalHotspot') },
              ]
            : [{ value: 'new', label: t('modals.createANewLocalHotspot') }]
        }
      />
    </div>

    {targetMode === 'existing' ? (
      <select
        aria-label={t('modals.selectTargetIssue')}
        value={selectedClusterId}
        onChange={(event) => setSelectedClusterId(event.target.value)}
        className="gn-input gn-caption h-9 w-full cursor-pointer font-medium"
      >
        {clusters.map((item) => (
          <option key={item.id} value={item.id}>
            {item.headline}
          </option>
        ))}
      </select>
    ) : (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px]">
        <input
          type="text"
          aria-label={t('modals.newIssueTitle')}
          value={newHeadline}
          onChange={(event) => setNewHeadline(event.target.value)}
          placeholder={t('modals.newTopicTitleLeaveIt')}
          className="gn-input gn-caption h-9 w-full"
        />
        <select
          aria-label={t('modals.newTopicArea')}
          value={domainTheme}
          onChange={(event) => setDomainTheme(event.target.value as TopicDomainTheme)}
          className="gn-input gn-caption h-9 w-full cursor-pointer"
        >
          <option value="ai">{DOMAIN_LABELS.ai}</option>
          <option value="finance">{DOMAIN_LABELS.finance}</option>
          <option value="governance">{DOMAIN_LABELS.governance}</option>
          <option value="creator">{DOMAIN_LABELS.creator}</option>
        </select>
      </div>
    )}
  </div>
  )
}
