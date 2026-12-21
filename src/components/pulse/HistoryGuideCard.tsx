import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
type GuideKind = 'radar' | 'trend' | 'catchUp' | 'entity'
export function HistoryGuideCard({ kind, onAction, action = 'front' }: {kind: GuideKind; onAction: () => void; action?: 'front' | 'search' | 'retry'}) {
  const { t } = useI18n()
  return <section data-history-guide={kind} aria-label={t('r29.guide.title')} className="mx-auto my-6 max-w-xl rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-5">
    <h2 className="gn-subtitle font-editorial font-semibold">{t('r29.guide.title')}</h2>
    <p className="gn-body my-3 text-[var(--ink-muted)]">{t(`r29.guide.${kind}`)}</p>
    <EditorialButton size="sm" onClick={onAction}>{t(action === 'front' ? 'r29.guide.openFront' : action === 'search' ? 'r29.guide.searchEntity' : 'common.retry')}</EditorialButton>
  </section>
}
