import { EditorialButton } from '@/components/common/EditorialButton'
import { useRef } from 'react'
import { X } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'

export function TopicUnavailableDrawer({ exiting = false, onClose }: { exiting?: boolean; onClose: () => void }) {
  const { t } = useI18n()
  const drawerRef = useRef<HTMLElement>(null)
  useDialogFocus(drawerRef, onClose, !exiting)
  return (
    <dialog open aria-modal="true" aria-label={t('r31.topic.unavailable')}
      className={cn(
        'fixed inset-x-0 top-[44px] bottom-0 z-40 m-0 flex h-auto w-auto max-h-none max-w-none justify-end border-0 bg-[var(--scrim)] pt-1 pr-2.5 pb-3 pl-4',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}>
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={onClose} className="absolute inset-0 cursor-default" />
      <aside ref={drawerRef} data-topic-unavailable=""
        className={cn(
          'relative flex h-full w-[min(480px,calc(100vw-24px))] flex-col rounded-[var(--r-lg)] border border-[var(--rule)] bg-[var(--paper)] shadow-[var(--shadow-popover)]',
          exiting ? 'animate-drawer-out' : 'animate-drawer-in',
        )}>
        <div className="flex items-start justify-between gap-4 border-b border-[var(--rule)] px-7 py-5">
          <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('r31.topic.unavailable')}</h2>
          <EditorialButton type="button" data-autofocus aria-label={t('common.close')} title={t('common.close')} onClick={onClose} variant="icon" className="size-8">
            <X size={16} aria-hidden />
          </EditorialButton>
        </div>
        <p role="status" className="gn-body px-7 py-6 text-[var(--ink-muted)]">{t('r31.topic.unavailableHint')}</p>
      </aside>
    </dialog>
  )
}
