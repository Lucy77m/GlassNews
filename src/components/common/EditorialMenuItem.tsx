export function EditorialMenuItem({
  id, children, onSelect, disabled, title,
}: { id: string; children: string; onSelect: () => void; disabled?: boolean; title?: string }) {
  return <button type="button" role="menuitem" tabIndex={-1} aria-disabled={disabled || undefined}
    data-editorial-action={id} className="gn-editorial-context-menu__item"
    title={title ?? children} onClick={() => { if (!disabled) onSelect() }}>{children}</button>
}
