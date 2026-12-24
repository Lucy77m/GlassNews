import { useId, useRef } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { useConfirmRequest } from '@/lib/confirm-store'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { EditorialButton } from './EditorialButton'

type Pending = NonNullable<ReturnType<typeof useConfirmRequest>>

export function ConfirmDialogHost() {
  const request = useConfirmRequest()
  return request ? <ConfirmDialog key={request.id} request={request} /> : null
}

function ConfirmDialog({ request }: { request: Pending }) {
  const { t } = useI18n()
  const id = useId()
  const panel = useRef<HTMLDialogElement>(null)
  useDialogFocus(panel, () => request.settle(false))
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-[var(--scrim)] p-6">
      <dialog open ref={panel} role="alertdialog" aria-modal="true" aria-labelledby={id + '-title'} aria-describedby={id + '-body'}
        className="gn-confirm">
        <h2 id={id + '-title'} className="gn-section-title font-semibold break-words">{request.title}</h2>
        <p id={id + '-body'} className="gn-confirm-body">{request.body}</p>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <EditorialButton size="md" data-autofocus="" onClick={() => request.settle(false)}>{t('common.cancel')}</EditorialButton>
          <EditorialButton size="md" variant={request.danger ? 'danger' : 'primary'} onClick={() => request.settle(true)}>
            {request.confirmLabel}
          </EditorialButton>
        </div>
      </dialog>
    </div>
  )
}
