import { EmptyArt } from '@/components/common/EmptyArt'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
type GuideKind = 'radar' | 'trend' | 'catchUp' | 'entity'
export function HistoryGuideCard({ kind, onAction, action = 'front' }: {kind: GuideKind; onAction: () => void; action?: 'front' | 'search' | 'retry'}) {
  const { t } = useI18n()
  const illustrated = kind === 'trend' || kind === 'radar'
  return <section data-history-guide={kind} aria-label={t('r29.guide.title')} className={illustrated ? 'gn-pill-actions mx-auto my-8 max-w-xl p-5 text-center' : 'mx-auto my-6 max-w-xl rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-5'}>
    {illustrated && <EmptyArt art="trends" />}
    <h2 className="gn-subtitle font-editorial font-semibold">{t('r29.guide.title')}</h2>
    <p className="gn-body my-3 text-[var(--ink-muted)]">{t(`r29.guide.${kind}`)}</p>
    <EditorialButton variant={illustrated ? 'primary' : 'secondary'} size="sm" onClick={onAction}>{t(action === 'front' ? 'r29.guide.openFront' : action === 'search' ? 'r29.guide.searchEntity' : 'common.retry')}</EditorialButton>
  </section>
}
