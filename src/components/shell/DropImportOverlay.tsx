import { useId, useRef } from 'react'
import type { ArticleBlock } from '@/contracts/backend'
import type { LocalImportedDoc } from '@/contracts/r23'
import { useI18n } from '@/i18n/useI18n'
import { useDialogFocus } from '@/lib/use-dialog-focus'

function LocalPaperBlock({ block }: { block: ArticleBlock }) {
  switch (block.type) {
    case 'heading': return <h3 className="gn-ui">{block.text}</h3>
    case 'paragraph': return <p>{block.text}</p>
    case 'blockquote': return <blockquote>{block.text}</blockquote>
    case 'code': return <pre><code>{block.text}</code></pre>
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul'
      return <Tag>{block.items.map((item, index) => <li key={index}>{item}</li>)}</Tag>
    }
    default: return null
  }
}

export function DropImportOverlay({ dragging, localDocument, onClose }: {
  dragging: boolean
  localDocument: LocalImportedDoc | null
  onClose: () => void
}) {
  const { t } = useI18n()
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  useDialogFocus(panel, onClose, Boolean(localDocument))

  if (localDocument) {
    return (
      <div className="gn-r30-local-doc-backdrop">
        <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} data-r30-drop-document="" className="gn-r30-local-doc">
          <header>
            <span className="gn-meta">{t('r23.kind.localDoc')}</span>
            <button type="button" onClick={onClose} className="gn-r30-local-doc-close" data-autofocus>{t('common.close')}</button>
          </header>
          <article className="gn-body">
            <h2 id={titleId} className="gn-section-title">{localDocument.title}</h2>
            {localDocument.blocks.map((block, index) => <LocalPaperBlock key={index} block={block} />)}
          </article>
        </div>
      </div>
    )
  }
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
