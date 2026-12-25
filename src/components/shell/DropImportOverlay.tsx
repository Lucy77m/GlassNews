import { useId, useLayoutEffect, useRef } from 'react'
import type { ArticleBlock } from '@/contracts/backend'
import type { LocalImportedDoc } from '@/contracts/r23'
import { useI18n } from '@/i18n/useI18n'
import { useLayer } from '@/lib/layer-stack'
import { articleBlockIdentity, withContentKeys } from '@/lib/reader-content-keys'

function LocalPaperBlock({ block }: { block: ArticleBlock }) {
  switch (block.type) {
    case 'heading': return <h3 className="gn-ui">{block.text}</h3>
    case 'paragraph': return <p>{block.text}</p>
    case 'blockquote': return <blockquote>{block.text}</blockquote>
    case 'code': return <pre><code>{block.text}</code></pre>
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul'
      return <Tag>{withContentKeys(block.items, (item) => item).map(({ key, item }) => <li key={key}>{item}</li>)}</Tag>
    }
    default: return null
  }
}

function LocalPaperDialog({ document, onClose }: { document: LocalImportedDoc; onClose: () => void }) {
  const { t } = useI18n()
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  useLayer(true, onClose, { kind: 'dialog' })

  useLayoutEffect(() => {
    const panel = dialog.current
    if (!panel) return
    const prior = panel.ownerDocument.activeElement
    if (!panel.open) panel.showModal()
    return () => {
      if (panel.open) panel.close()
      // AppShell removes its explicit background inert attribute after the dialog closes.
      window.requestAnimationFrame(() => {
        if (prior instanceof HTMLElement && prior.isConnected && !prior.closest('[inert]') &&
          !panel.ownerDocument.querySelector('[aria-modal="true"]')) {
          prior.focus({ preventScroll: true })
        }
      })
    }
  }, [])

  return (
    <dialog
      ref={dialog} aria-modal="true" aria-labelledby={titleId}
      data-r30-drop-document="" className="gn-r30-local-doc"
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <header>
        <span className="gn-meta">{t('r23.kind.localDoc')}</span>
        <button type="button" onClick={onClose} className="gn-r30-local-doc-close">{t('common.close')}</button>
      </header>
      <article className="gn-body">
        <h2 id={titleId} className="gn-section-title">{document.title}</h2>
        {withContentKeys(document.blocks, articleBlockIdentity).map(({ key, item }) => <LocalPaperBlock key={key} block={item} />)}
      </article>
    </dialog>
  )
}

export function DropImportOverlay({ dragging, localDocument, onClose }: {
  dragging: boolean
  localDocument: LocalImportedDoc | null
  onClose: () => void
}) {
  const { t } = useI18n()
  if (localDocument) return <LocalPaperDialog document={localDocument} onClose={onClose} />
  if (!dragging) return null
  return (
    <div className="gn-r30-drop-backdrop" data-r30-drop-overlay="">
      <div className="gn-r30-drop-hint" role="status">
        <strong className="gn-ui">{t('r30.drop.title')}</strong>
        <span className="gn-caption">{t('r30.drop.hint')}</span>
      </div>
    </div>
  )
}
