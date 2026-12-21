import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '@/i18n/useI18n'
import { showToast } from '@/lib/toast-store'
import {
  cleanEditorialLink, dismissEditorialMenu, editorialMarkdownLink, editorialReadingActions,
  type EditorialRequest, useEditorialMenuRequest,
} from '@/lib/editorial-context-menu'
import { getPlatformAdapter } from '@/platform'
import { tr } from '@/i18n/runtime'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { EditorialDossierItems } from './EditorialDossierItems'
import { EditorialMenuItem } from './EditorialMenuItem'
import { useEditorialMenuInteraction } from './useEditorialMenuInteraction'

export function EditorialContextMenu() {
  const request = useEditorialMenuRequest()
  return request ? createPortal(<OpenEditorialMenu request={request} />, document.body) : null
}

function useReaderHidden(request: EditorialRequest): boolean {
  const readerWeb = getPlatformAdapter().desktop?.readerWeb
  const [hiddenFor, setHiddenFor] = useState<EditorialRequest | null>(null)
  useEffect(() => {
    if (!readerWeb) return
    let current = true
    // The workspace already suppresses the guest for the entire request. Wait
    // for the same visibility bridge to acknowledge it before showing our portal.
    void readerWeb.setVisible(false).then(() => {
      // A false return means there is no attached article guest to hide.
      if (current) setHiddenFor(request)
    }, () => {
      if (!current) return
      dismissEditorialMenu(true, request)
      showToast(tr('r30.editorial.coverFailed'))
    })
    return () => { current = false }
  }, [readerWeb, request])
  return !readerWeb || hiddenFor === request
}

function OpenEditorialMenu({ request }: { request: EditorialRequest }) {
  const [dossierFor, setDossierFor] = useState<EditorialRequest | null>(null)
  const dossierOpen = dossierFor === request
  const menuRef = useRef<HTMLDivElement>(null)
  const readerHidden = useReaderHidden(request)
  useEditorialMenuInteraction(menuRef, request, dossierOpen, readerHidden)
  return <EditorialMenuSurface menuRef={menuRef} request={request} ready={readerHidden}
    dossierOpen={dossierOpen} showDossiers={() => {
      if (request.trigger.isConnected) setDossierFor(request)
      else dismissEditorialMenu(false, request)
    }} hideDossiers={() => setDossierFor(null)} />
}

function EditorialMenuSurface({
  menuRef, request, ready, dossierOpen, showDossiers, hideDossiers,
}: {
  menuRef: RefObject<HTMLDivElement | null>
  request: EditorialRequest
  ready: boolean
  dossierOpen: boolean
  showDossiers: () => void
  hideDossiers: () => void
}) {
  const { t } = useI18n()
  const { subject } = request
  const close = () => dismissEditorialMenu(true, request)
  const choose = (run: () => void) => {
    close()
    if (request.trigger.isConnected) run()
  }
  const link = subject.url && cleanEditorialLink(subject.url)
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      showToast(t('r30.editorial.copied'))
    } catch {
      showToast(t('r30.editorial.copyFailed'))
    }
  }
  const groups = [{ id: 'reading', items: editorialReadingActions(subject) }, ...(subject.extraGroups ?? [])]
  const canAdd = Boolean(subject.dossier && getDossierBridge())

  return (
    <div ref={menuRef} role="menu" aria-label={t('r30.editorial.menu')} tabIndex={-1}
      aria-hidden={!ready || undefined} data-waiting-for-reader={!ready || undefined}
      data-editorial-context-menu="" className="gn-editorial-context-menu">
      {dossierOpen && subject.dossier ? (
        <EditorialDossierItems input={subject.dossier} onBack={hideDossiers} onDone={close} />
      ) : (
        <>
          {groups.map(({ id, items }) => items.length > 0 && (
            <div key={id} role="group">
              {items.map((action) => (
                <EditorialMenuItem key={action.id} id={action.id} onSelect={() => choose(action.run)}>
                  {t(action.label)}
                </EditorialMenuItem>
              ))}
            </div>
          ))}
          {(canAdd || link) && <div role="group">
            {canAdd && <EditorialMenuItem id="dossier" onSelect={showDossiers}>{t('dossier.addToDossier')}</EditorialMenuItem>}
            {link && <EditorialMenuItem id="copy-link" onSelect={() => choose(() => void copy(link))}>{t('r30.editorial.copyLink')}</EditorialMenuItem>}
            {link && <EditorialMenuItem id="copy-markdown" onSelect={() => choose(() => void copy(editorialMarkdownLink(subject.title, link)))}>{t('r30.editorial.copyMarkdown')}</EditorialMenuItem>}
          </div>}
        </>
      )}
    </div>
  )
}
