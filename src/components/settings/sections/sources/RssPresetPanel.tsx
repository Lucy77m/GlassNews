import { useState } from 'react'
import { Globe2, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { BackendSyncStatus } from '@/contracts/backend'
import type { TopicCategory } from '@/contracts/glassnews'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { type RssPreset } from '@/settings/schema'
import { EditorialToggle } from '../../controls/EditorialToggle'
import { SourceHealthDetails } from './SourceHealthCheckupPanel'
import { sourceUrlKey } from '@/lib/source-url-key'
import { useI18n } from '@/i18n/useI18n'

export function RssPresetPanel({
  ariaLabel,
  title,
  emptyHint,
  namePlaceholder,
  presets,
  syncStatuses,
  onToggle,
  onAdd,
  onRemove,
  onReset,
  onProbe,
  probing,
}: {
  ariaLabel: string
  title: string
  emptyHint: string
  namePlaceholder: string
  presets: RssPreset[]
  syncStatuses: BackendSyncStatus[]
  onToggle: (id: string, enabled: boolean) => void
  onAdd: (label: string, url: string, category: Exclude<TopicCategory, 'all'>) => string | null
  onRemove: (id: string) => void
  onReset: () => void
  onProbe?: (url: string) => void
  probing: boolean
}) {
  const { t } = useI18n()
  const [labelDraft, setLabelDraft] = useState('')
  const [urlDraft, setUrlDraft] = useState('')
  const [categoryDraft, setCategoryDraft] = useState<Exclude<TopicCategory, 'all'>>('ai')
  const [error, setError] = useState<string | null>(null)

  const handleAdd = () => {
    const err = onAdd(labelDraft, urlDraft, categoryDraft)
    if (err) {
      setError(err)
      return
    }
    setError(null)
    setLabelDraft('')
    setUrlDraft('')
  }

  return (
    <section aria-label={ariaLabel} className="overflow-visible">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--rule-strong)] pb-1.5">
        <div className="flex items-center gap-2">
          <Globe2 size={14} className="text-[var(--ink-muted)]" aria-hidden />
          <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">
            {title}（{presets.filter((p) => p.enabled).length}/{presets.length}{' '}{t('settings.enabled2')}</h2>
        </div>
        <EditorialButton
          variant="ghost"
          size="sm"
          icon={<RotateCcw size={12} />}
          onClick={() => {
            setError(null)
            onReset()
          }}
        >{t('settings.restoreDefaultPreset')}</EditorialButton>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          type="text"
          aria-label={t('settings.mediaName', { ariaLabel })}
          value={labelDraft}
          onChange={(e) => setLabelDraft(e.target.value)}
          placeholder={namePlaceholder}
          className="gn-input gn-meta h-8 w-40"
        />
        <input
          type="url"
          aria-label={t('settings.rssAddress', { ariaLabel })}
          value={urlDraft}
          onChange={(e) => setUrlDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleAdd()
          }}
          placeholder="https://example.com/feed.xml"
          className="gn-input gn-meta h-8 min-w-[200px] flex-1 font-mono"
        />
        <select
          aria-label={t('settings.defaultClassification', { ariaLabel })}
          value={categoryDraft}
          onChange={(e) => setCategoryDraft(e.target.value as Exclude<TopicCategory, 'all'>)}
          className="gn-input gn-meta h-8 w-28"
        >
          <option value="ai">{t('settings.aiCircle')}</option>
          <option value="tech">{t('settings.technologyAndDigital')}</option>
          <option value="finance">{t('settings.financialNews')}</option>
          <option value="society">{t('settings.societyAndPeopleSLivelihood')}</option>
          <option value="culture">{t('settings.entertainmentAndCommunity')}</option>
          <option value="sports">{t('settings.physicalEducation')}</option>
          <option value="hot">{t('settings.comprehensiveHotList')}</option>
        </select>
        <EditorialButton variant="secondary" size="sm" icon={<Plus size={13} />} onClick={handleAdd}>{t('settings.addPreset')}</EditorialButton>
      </div>
      {error && (
        <div role="alert" className="gn-meta mt-1.5 text-[var(--vermilion)]">
          {error}
        </div>
      )}

      <div className="gn-panel mt-3 divide-y divide-[var(--rule)] overflow-visible px-4">
        {presets.length === 0 ? (
          <p className="gn-caption py-3 text-[var(--ink-subtle)]">{emptyHint}</p>
        ) : (
          presets.map((preset) => {
            const status = syncStatuses.find((item) => sourceUrlKey(item.url) === sourceUrlKey(preset.url))
            return (
              <div
                key={preset.id}
                className="flex flex-wrap items-center justify-between gap-3 overflow-visible py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="gn-caption font-semibold text-[var(--ink)]">{preset.label}</span>
                    <span className="gn-meta rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[var(--ink-subtle)]">
                      {CATEGORY_LABELS[preset.category]}
                    </span>
                    <span className="gn-meta truncate font-mono text-[var(--ink-subtle)]">
                      {preset.url}
                    </span>
                  </div>
                  <SourceHealthDetails status={status} />
                  {status?.lastError ? (
                    <div className="gn-meta mt-0.5 text-[var(--vermilion)]">{t('settings.synchronizationException')}{' '}{status.lastError}
                    </div>
                  ) : status?.lastSyncedAt ? (
                    <div className="gn-meta mt-0.5 text-[var(--ink-subtle)] tabular-nums">{t('settings.updatedOn')}{' '}
                      {new Date(status.lastSyncedAt).toLocaleTimeString('zh-CN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2 overflow-visible">
                  {onProbe && (
                    <EditorialButton variant="ghost" size="sm" disabled={probing}
                      aria-label={t('settings.speedTest') + preset.label} onClick={() => onProbe(preset.url)}>{t('settings.speedTest2')}</EditorialButton>
                  )}
                  <EditorialButton
                    variant="ghost"
                    size="sm"
                    aria-label={t('settings.deletePreset', { label: preset.label })}
                    icon={<Trash2 size={13} />}
                    onClick={() => onRemove(preset.id)}
                    className="hover:bg-[var(--vermilion-soft)] hover:text-[var(--vermilion)]"
                  >{t('settings.delete')}</EditorialButton>
                  <EditorialToggle
                    ariaLabel={t('settings.enable3', { label: preset.label })}
                    checked={preset.enabled}
                    onChange={(v) => onToggle(preset.id, v)}
                  />
                </div>
              </div>
            )
          })
        )}
      </div>
    </section>
  )
}
