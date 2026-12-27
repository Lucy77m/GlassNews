import { Sparkles, Square } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { FramingBriefResult } from '@/contracts/r34'
import { useI18n } from '@/i18n/useI18n'

export function FramingBriefSection({
  brief,
  loading,
  disabled,
  ready,
  hint,
  onGenerate,
  onAbort,
  onOpenModelSettings,
  onOpenCitation,
}: {
  brief: FramingBriefResult | null
  loading: boolean
  disabled: boolean
  ready: boolean
  hint: string | null
  onGenerate: () => void
  onAbort: () => void
  onOpenModelSettings?: () => void
  onOpenCitation: (sourceId: string, url: string) => void
}) {
  const { t } = useI18n()
  return (
    <section className="gn-framing-brief space-y-2.5" aria-label={t('r34.framing.aiTitle')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="gn-caption inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]">
          <Sparkles size={14} className="text-[var(--accent)]" aria-hidden />
          <span>{t('r34.framing.aiTitle')}</span>
        </div>
        <div className="flex items-center gap-2">
          {loading ? (
            <EditorialButton variant="secondary" size="sm" icon={<Square size={14} />} onClick={onAbort}>
              {t('r34.framing.aiAbort')}
            </EditorialButton>
          ) : (
            <EditorialButton
              variant="secondary"
              size="sm"
              data-testid="framing-ai-brief-btn"
              disabled={disabled}
              onClick={onGenerate}
            >
              {t('r34.framing.aiGenerate')}
            </EditorialButton>
          )}
          {!ready && onOpenModelSettings && (
            <EditorialButton variant="ghost" size="sm" onClick={onOpenModelSettings}>
              {t('r34.framing.aiOpenSettings')}
            </EditorialButton>
          )}
        </div>
      </div>

      {hint && <p className="gn-meta text-[var(--ink-muted)]">{hint}</p>}
      {loading && <p className="gn-meta text-[var(--ink-muted)]">{t('r34.framing.aiGenerating')}</p>}
      {brief && !brief.ok && brief.errorMessage && (
        <p className="gn-meta text-[var(--vermilion)]">{brief.errorMessage}</p>
      )}

      {brief?.ok && (
        <div className="space-y-2.5">
          {brief.divergences && brief.divergences.length > 0 && (
            <div>
              <div className="gn-meta font-semibold text-[var(--ink)]">{t('r34.framing.aiDivergences')}</div>
              <ul className="gn-caption mt-1 list-disc space-y-1 pl-4 text-[var(--ink-muted)]">
                {brief.divergences.map((item) => (
                  <li key={`${item.citationIds.join('-')}-${item.text.slice(0, 32)}`}>{item.text}</li>
                ))}
              </ul>
            </div>
          )}
          {brief.blindspots && brief.blindspots.length > 0 && (
            <div>
              <div className="gn-meta font-semibold text-[var(--ink)]">{t('r34.framing.aiBlindspots')}</div>
              <ul className="gn-caption mt-1 list-disc space-y-1 pl-4 text-[var(--ink-muted)]">
                {brief.blindspots.map((item) => (
                  <li key={`${item.citationIds.join('-')}-${item.text.slice(0, 32)}`}>{item.text}</li>
                ))}
              </ul>
            </div>
          )}
          {brief.citations && brief.citations.length > 0 && (
            <div className="gn-meta flex flex-wrap gap-1.5 pt-1">
              {brief.citations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onOpenCitation(c.sourceId, c.url)}
                  className="gn-framing-chip gn-framing-chip-accent cursor-pointer"
                >
                  [{c.id}] {c.sourceLabel}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
