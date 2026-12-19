import { useState } from 'react'
import { Plus, Sparkles, X } from 'lucide-react'
import { normalizeBlocklistKeywords } from '@/core'
import type { MobileSettings } from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

interface MobileKeywordsCardProps {
  settings: MobileSettings
  t: MobileTranslateFn
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
}

export function MobileKeywordsCard({
  settings,
  t,
  onUpdateSettings,
}: MobileKeywordsCardProps) {
  const [mutedInput, setMutedInput] = useState('')
  const [spotlightInput, setSpotlightInput] = useState('')

  const addMuted = async () => {
    const clean = mutedInput.trim()
    if (!clean) return
    const next = normalizeBlocklistKeywords([...settings.mutedKeywords, clean])
    setMutedInput('')
    await onUpdateSettings({ mutedKeywords: next })
  }

  const removeMuted = async (kw: string) => {
    await onUpdateSettings({
      mutedKeywords: settings.mutedKeywords.filter((item) => item !== kw),
    })
  }

  const addSpotlight = async () => {
    const clean = spotlightInput.trim()
    if (!clean) return
    const next = normalizeBlocklistKeywords([...settings.spotlightKeywords, clean])
    setSpotlightInput('')
    await onUpdateSettings({ spotlightKeywords: next })
  }

  const removeSpotlight = async (kw: string) => {
    await onUpdateSettings({
      spotlightKeywords: settings.spotlightKeywords.filter((item) => item !== kw),
    })
  }

  return (
    <div className="gn-mobile-card space-y-4 p-4" data-testid="mobile-keywords-card">
      <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
        <Sparkles className="h-4 w-4" />
        <span>{t('mobile.a2.keywords.section')}</span>
      </h2>

      <div className="space-y-2">
        <p className="text-xs font-medium text-[var(--ink)]">{t('mobile.a2.keywords.mutedTitle')}</p>
        <div className="flex gap-2">
          <input
            type="text"
            value={mutedInput}
            onChange={(e) => setMutedInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void addMuted()
            }}
            placeholder={t('mobile.a2.keywords.inputPlaceholder')}
            className="gn-mobile-touch min-w-0 flex-1 rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
          />
          <button
            type="button"
            onClick={() => void addMuted()}
            className="gn-mobile-touch inline-flex items-center gap-1 rounded-lg border border-[var(--ink)] bg-[var(--ink)] px-3.5 text-xs font-medium text-[var(--canvas)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('mobile.a2.keywords.add')}</span>
          </button>
        </div>
        {settings.mutedKeywords.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">{t('mobile.a2.keywords.empty')}</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {settings.mutedKeywords.map((kw) => (
              <button
                key={kw}
                type="button"
                onClick={() => void removeMuted(kw)}
                className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-xs text-[var(--ink)]"
              >
                <span>{kw}</span>
                <X className="h-3.5 w-3.5 text-[var(--muted)]" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-[var(--rule)] pt-3">
        <p className="text-xs font-medium text-[var(--ink)]">
          {t('mobile.a2.keywords.spotlightTitle')}
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            value={spotlightInput}
            onChange={(e) => setSpotlightInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void addSpotlight()
            }}
            placeholder={t('mobile.a2.keywords.inputPlaceholder')}
            className="gn-mobile-touch min-w-0 flex-1 rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
          />
          <button
            type="button"
            onClick={() => void addSpotlight()}
            className="gn-mobile-touch inline-flex items-center gap-1 rounded-lg border border-[var(--ink)] bg-[var(--ink)] px-3.5 text-xs font-medium text-[var(--canvas)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('mobile.a2.keywords.add')}</span>
          </button>
        </div>
        {settings.spotlightKeywords.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">{t('mobile.a2.keywords.empty')}</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {settings.spotlightKeywords.map((kw) => (
              <button
                key={kw}
                type="button"
                onClick={() => void removeSpotlight(kw)}
                className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-xs text-[var(--ink)]"
              >
                <span className="gn-mobile-spotlight">{kw}</span>
                <X className="h-3.5 w-3.5 text-[var(--muted)]" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
