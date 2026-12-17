import { Flame } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'

export function EmptyHotspotState({
  title,
  description,
  onGoRealtime,
}: {
  title: string
  description: string
  onGoRealtime: () => void
}) {
  const { t } = useI18n()
  return (
    <section className="gn-sheet flex h-full items-center justify-center p-8 text-center">
      <div className="max-w-md space-y-3">
        <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{title}</h1>
        <p className="gn-body text-[var(--ink-muted)]">{description}</p>
        <div className="pt-2">
          <EditorialButton variant="primary" size="md" icon={<Flame size={14} />} onClick={onGoRealtime}>
            {t('aiDesk.goToLiveHotspots')}
          </EditorialButton>
        </div>
      </div>
    </section>
  )
}
