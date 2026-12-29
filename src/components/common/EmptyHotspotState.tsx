import { EditorialButton } from '@/components/common/EditorialButton'
import { PaneState } from '@/components/common/PaneState'
import { useI18n } from '@/i18n/useI18n'

export function EmptyHotspotState({ title, description, onGoRealtime }: {
  title: string
  description: string
  onGoRealtime: () => void
}) {
  const { t } = useI18n()
  return (
    <section className="gn-sheet h-full [&_.gn-state-fill]:max-h-60">
      <PaneState kind="empty" title={title}
        action={<EditorialButton variant="primary" onClick={onGoRealtime}>{t('aiDesk.goToLiveHotspots')}</EditorialButton>}>
        {description}
      </PaneState>
    </section>
  )
}
