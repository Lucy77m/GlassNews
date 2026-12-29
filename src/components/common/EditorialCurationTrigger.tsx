import { EditorialButton } from '@/components/common/EditorialButton'
import { Ellipsis } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { openEditorialCurationMenu, type EditorialSubject } from '@/lib/editorial-context-menu'
import { cn } from '@/lib/utils'

export function EditorialCurationTrigger({ subject, className }: {
  subject: () => EditorialSubject
  className?: string
}) {
  const { t } = useI18n()
  const label = t('r30.curation.more')
  return <EditorialButton type="button" aria-haspopup="menu" aria-label={label} title={label}
    variant="icon" className={cn(' gn-row-action size-7', className)}
    onClick={(event) => openEditorialCurationMenu(event.currentTarget, subject())}>
    <Ellipsis size={16} aria-hidden />
  </EditorialButton>
}
