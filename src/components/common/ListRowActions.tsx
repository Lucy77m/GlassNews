import { EditorialButton } from '@/components/common/EditorialButton'
import { useState, type MouseEvent, type ReactNode } from 'react'
import { Check, Circle, Ellipsis } from 'lucide-react'
import { ContextActions, type ContextAnchor } from '@/components/common/ContextActions'
import { useI18n } from '@/i18n/useI18n'
import { editorialReadingActions, isWindowsEditorialMenu, openEditorialMenu, type EditorialSubject } from '@/lib/editorial-context-menu'

/** Shown while the row is pointed at or focused. Everything beyond read and unread lives in the menu. */
export function ListRowActions({ title, read, onToggleRead, getEditorialSubject, children }: {
  title: string
  read: boolean
  onToggleRead?: () => void
  getEditorialSubject: () => EditorialSubject
  /** One extra action that belongs to this kind of row, such as playing a podcast. */
  children?: ReactNode
}) {
  const { t } = useI18n()
  const [anchor, setAnchor] = useState<ContextAnchor | null>(null)
  const openMenu = (event: MouseEvent<HTMLButtonElement>) => {
    if (isWindowsEditorialMenu()) {
      openEditorialMenu(event.currentTarget, getEditorialSubject())
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    setAnchor({ x: rect.right, y: rect.bottom, opener: event.currentTarget })
  }
  const subject = anchor && getEditorialSubject()
  return (
    <div data-row-actions="" className="gn-list-actions">
      {children}
      {onToggleRead && (
        <EditorialButton type="button" aria-pressed={read}
          title={read ? t('channels.markAsUnread') : t('modals.markAsRead')}
          aria-label={(read ? t('channels.markAsUnread2') : t('channels.markAsRead')) + title}
          variant="icon" className="size-6" onClick={onToggleRead}>
          {read ? <Circle size={14} aria-hidden /> : <Check size={14} aria-hidden />}
        </EditorialButton>
      )}
      <EditorialButton type="button" aria-haspopup="menu" title={t('common.moreActions')}
        aria-label={t('common.moreActions') + ' ' + title}
        variant="icon" className="size-6" onClick={openMenu}>
        <Ellipsis size={16} aria-hidden />
      </EditorialButton>
      {anchor && subject && (
        <ContextActions anchor={anchor} onClose={() => setAnchor(null)}
          actions={[...editorialReadingActions(subject), ...(subject.extraGroups ?? []).flatMap(({ items }) => items)]
            .map(({ label, run }) => ({ label: t(label), run }))} />
      )}
    </div>
  )
}
