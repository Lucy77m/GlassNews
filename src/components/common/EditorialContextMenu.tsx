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
import { EditorialCurationMenu, type CurationMenuPage } from './EditorialCurationMenu'
import { EditorialDossierItems } from './EditorialDossierItems'
import { EditorialMenuItem } from './EditorialMenuItem'
import { useEditorialMenuInteraction } from './useEditorialMenuInteraction'

type EditorialPage = 'main' | 'dossier' | CurationMenuPage
const PAGE_ACTION: Record<Exclude<EditorialPage, 'main'>, string> = {
  dossier: 'dossier', interests: 'curation-interests', keywords: 'curation-keywords', 'mute-sources': 'curation-mute', 'demote-sources': 'curation-demote',
}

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
    // The workspace keeps the guest suppressed until dismissal. Confirm the
    // same native hide before exposing or focusing anything in the portal.
    void readerWeb.setVisible(false).then(() => {
      if (current) setHiddenFor(request) // false from the bridge means no attached reader
    }, () => {
      if (!current) return
      dismissEditorialMenu(true, request)
      showToast(tr('r30.editorial.coverFailed'), 'error')
    })
    return () => { current = false }
  }, [readerWeb, request])
  return !readerWeb || hiddenFor === request
}

function OpenEditorialMenu({ request }: { request: EditorialRequest }) {
  const [route, setRoute] = useState<{ request: EditorialRequest; page: EditorialPage } | null>(null)
  const page = route?.request === request ? route.page : 'main'
  const menuRef = useRef<HTMLDivElement>(null)
  const readerHidden = useReaderHidden(request)
  useEditorialMenuInteraction(menuRef, request, page === 'main' ? undefined : PAGE_ACTION[page], readerHidden)
  return <EditorialMenuSurface menuRef={menuRef} request={request} ready={readerHidden}
    page={page} go={(next) => {
      if (request.trigger.isConnected) setRoute(next === 'main' ? null : { request, page: next })
      else dismissEditorialMenu(false, request)
    }} />
}

function EditorialMenuSurface({
  menuRef, request, ready, page, go,
}: {
  menuRef: RefObject<HTMLDivElement | null>
  request: EditorialRequest
  ready: boolean
  page: EditorialPage
  go: (page: EditorialPage) => void
}) {
  const { t } = useI18n()
  const { subject, curationOnly } = request
  const close = () => dismissEditorialMenu(true, request)
  const choose = (run: () => void) => {
    close()
    if (request.trigger.isConnected) run()
  }

  return (
    <div ref={menuRef} role="menu" aria-label={t(curationOnly ? 'r30.curation.group' : 'r30.editorial.menu')} tabIndex={-1}
      aria-hidden={!ready || undefined} data-waiting-for-reader={!ready || undefined}
      data-editorial-context-menu="" className="gn-editorial-context-menu">
      {page === 'dossier' && subject.dossier && (
        <EditorialDossierItems input={subject.dossier} onBack={() => go('main')} onDone={close} />
      )}
      {page === 'main' && !curationOnly && (
        <EditorialReadingItems request={request} choose={choose} openDossiers={() => go('dossier')} />
      )}
      {page !== 'dossier' && subject.curation && (
        <EditorialCurationMenu target={subject.curation} page={page === 'main' ? undefined : page}
          open={go} back={() => go('main')} onApply={choose} />
      )}
      {curationOnly && !subject.curation && <p role="status">{t('r30.curation.none')}</p>}
    </div>
  )
}

function EditorialReadingItems({ request, choose, openDossiers }: {
  request: EditorialRequest; choose: (run: () => void) => void; openDossiers: () => void
}) {
  const { t } = useI18n()
  const { subject } = request
  const link = subject.url && cleanEditorialLink(subject.url)
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      showToast(t('r30.editorial.copied'), 'success')
    } catch {
      showToast(t('r30.editorial.copyFailed'), 'error')
    }
  }
  const groups = [{ id: 'reading', items: editorialReadingActions(subject) }, ...(subject.extraGroups ?? [])]
  const canAdd = Boolean(subject.dossier && getDossierBridge())
  return <>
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
      {canAdd && <EditorialMenuItem id="dossier" onSelect={openDossiers}>{t('dossier.addToDossier')}</EditorialMenuItem>}
      {link && <EditorialMenuItem id="copy-link" onSelect={() => choose(() => void copy(link))}>{t('r30.editorial.copyLink')}</EditorialMenuItem>}
      {link && <EditorialMenuItem id="copy-markdown" onSelect={() => choose(() => void copy(editorialMarkdownLink(subject.title, link)))}>{t('r30.editorial.copyMarkdown')}</EditorialMenuItem>}
    </div>}
  </>
}
