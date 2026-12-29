import { StateLine } from '@/components/common/PaneState'
import { Badge } from '@/components/common/Badge'
import { useState } from 'react'
import { X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'

const keywordLabels = {
  mutedKeywords: {
    title: 'settings.blockWordsAutomaticallyHiddenWhen',
    add: 'settings.addBlockingWords',
    placeholder: 'settings.enterTheKeywordAndPress',
    empty: 'settings.noBlockWordsYet',
    remove: 'settings.removeBlockWord',
  },
  boostKeywords: {
    title: 'settings.wordsOfConcernHitThe',
    add: 'settings.addWordsOfConcern',
    placeholder: 'settings.suchAsDeepseekChipsInterest',
    empty: 'settings.noWordsOfInterestYet',
    remove: 'settings.removeWordOfConcern',
  },
} as const

type KeywordField = keyof typeof keywordLabels

function SourceKeywordEditor({ field, keywords }: { field: KeywordField; keywords: readonly string[] }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState('')
  const labels = keywordLabels[field]
  const muted = field === 'mutedKeywords'

  const addKeyword = () => {
    const trimmed = draft.trim().slice(0, 60)
    if (!trimmed) return
    updateSettings((prev) => {
      const current = prev.sources[field]
      if (current.some((item) => item.toLowerCase() === trimmed.toLowerCase())) return prev
      return { ...prev, sources: { ...prev.sources, [field]: [...current, trimmed] } }
    })
    setDraft('')
  }

  const removeKeyword = (keyword: string) => {
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        [field]: prev.sources[field].filter((item) => item !== keyword),
      },
    }))
  }

  return (
    <div className="gn-panel space-y-2.5 p-4">
      <div className="gn-caption font-semibold text-[var(--ink)]">{t(labels.title)}</div>
      <div className="flex gap-1.5">
        <input type="text" aria-label={t(labels.add)} value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') addKeyword() }}
          placeholder={t(labels.placeholder)} className="gn-input gn-meta h-8 min-w-0 flex-1" />
        <EditorialButton variant="secondary" size="sm" onClick={addKeyword}>{t('settings.addTo')}</EditorialButton>
      </div>
      {keywords.length === 0 ? (
        <StateLine kind="empty" title={t(labels.empty)} />
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {keywords.map((kw) => (
            <Badge key={kw} className={cn(
              'gn-meta inline-flex items-center gap-1  border px-2 py-0.5',
              muted ? 'border-[var(--rule)] bg-[var(--surface-subtle)] text-[var(--ink)]'
                : 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]',
            )}>
              <span>{kw}</span>
              <EditorialButton type="button" aria-label={t(labels.remove, { kw })}
                onClick={() => removeKeyword(kw)}
                variant="plain" className={cn(' hover:text-[var(--vermilion)]', muted && 'text-[var(--ink-subtle)]')}>
                <X size={14} />
              </EditorialButton>
            </Badge>
          ))}
        </div>
      )}
    </div>
  )
}

export function SourceKeywordFilters({ sources }: {
  sources: Pick<DesktopSettingsV1['sources'], KeywordField>
}) {
  const { t } = useI18n()
  return (
    <section data-settings-anchor="sources-keywords" aria-label={t('settings.zeroAiKeywordNoiseReduction')}>
      <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.keywordFilteringAndPinningOnly')}</h2>
      <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
        <SourceKeywordEditor field="mutedKeywords" keywords={sources.mutedKeywords} />
        <SourceKeywordEditor field="boostKeywords" keywords={sources.boostKeywords} />
      </div>
    </section>
  )
}
