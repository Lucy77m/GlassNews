import { Children, Fragment, isValidElement, type ComponentProps, type ReactNode } from 'react'
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from '@/components/liquid-glass'

function actions(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((child): ReactNode[] => {
    if (!isValidElement<{ hidden?: boolean; children?: ReactNode }>(child)) return []
    if (child.props.hidden || child.type === GlassButtonGroupSeparator) return []
    return child.type === Fragment ? actions(child.props.children) : [child]
  })
}

export function GlassCapsule({ children, ...props }: ComponentProps<typeof GlassButtonGroup>) {
  const items = actions(children)
  if (items.length >= 2) return <GlassButtonGroup {...props}>{children}</GlassButtonGroup>
  const item = items[0]
  if (!isValidElement<ComponentProps<'button'>>(item) || item.type !== GlassButtonGroupItem) return item ?? null
  const { className, ...button } = item.props
  return <button type="button" {...button} className={['app-no-drag gn-icon-btn', className].join(' ')} />
}
