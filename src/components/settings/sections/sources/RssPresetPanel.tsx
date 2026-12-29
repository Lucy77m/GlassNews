import { StateLine } from '@/components/common/PaneState'
import { Badge } from '@/components/common/Badge'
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
import { SelectField, TextField } from '@/components/common/Field'
import { useUnsavedGuard } from '@/lib/unsaved-guard'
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
  const { t, locale } = useI18n()
  const [labelDraft, setLabelDraft] = useState('')
  const [urlDraft, setUrlDraft] = useState('')
  const [categoryDraft, setCategoryDraft] = useState<Exclude<TopicCategory, 'all'>>('ai')
  const [error, setError] = useState<string | null>(null)

  useUnsavedGuard(title, Boolean(labelDraft.trim() || urlDraft.trim()))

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
          icon={<RotateCcw size={14} />}
          onClick={() => {
            setError(null)
            onReset()
          }}
        >{t('settings.restoreDefaultPreset')}</EditorialButton>
      </div>

      <div className="mt-3 flex flex-wrap items-start gap-2">
        <TextField label={t('settings.mediaName', { ariaLabel })} labelHidden className="w-40" value={labelDraft} placeholder={namePlaceholder}
          error={error && !labelDraft.trim() ? error : undefined} onChange={(value) => { setLabelDraft(value); setError(null) }} />
        <TextField type="url" label={t('settings.rssAddress', { ariaLabel })} labelHidden className="min-w-[200px] flex-1" value={urlDraft} placeholder="https://example.com/rss"
          error={error && labelDraft.trim() ? error : undefined} onChange={(value) => { setUrlDraft(value); setError(null) }}
          onKeyDown={(event) => { if (event.key === 'Enter') handleAdd() }} />
        <SelectField label={t('settings.defaultClassification', { ariaLabel })} labelHidden value={categoryDraft} onChange={setCategoryDraft}
          options={[
            { value: 'ai', label: t('settings.aiCircle') },
            { value: 'tech', label: t('settings.technologyAndDigital') },
            { value: 'finance', label: t('settings.financialNews') },
            { value: 'society', label: t('settings.societyAndPeopleSLivelihood') },
            { value: 'culture', label: t('settings.entertainmentAndCommunity') },
            { value: 'sports', label: t('settings.physicalEducation') },
            { value: 'hot', label: t('settings.comprehensiveHotList') },
          ]} />
        <EditorialButton size="md" icon={<Plus size={14} />} onClick={handleAdd}>{t('settings.addPreset')}</EditorialButton>
      </div>

      <div className="gn-panel mt-3 divide-y divide-[var(--rule)] overflow-visible px-4">
        {presets.length === 0 ? (
          <StateLine kind="empty" title={emptyHint} />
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
                    <Badge className="border-[var(--rule)] bg-[var(--surface-subtle)] text-[var(--ink-subtle)]">
                      {CATEGORY_LABELS[preset.category]}
                    </Badge>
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
                      {new Date(status.lastSyncedAt).toLocaleTimeString(locale, {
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
                    icon={<Trash2 size={14} />}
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
