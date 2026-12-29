import type { ComponentPropsWithRef, ReactNode } from 'react'
import { cn } from '@/lib/utils'

type FilterChipProps =
  | ({ as: 'summary' } & ComponentPropsWithRef<'summary'>)
  | ({ as?: 'button'; pressed?: boolean; icon?: ReactNode } & Omit<ComponentPropsWithRef<'button'>, 'type' | 'aria-pressed'>)

export function FilterChip(props: FilterChipProps) {
  if (props.as === 'summary') {
    const { as: Tag, className, ...summary } = props
    return <Tag {...summary} className={cn('gn-chip', className)} />
  }
  const { as: Tag = 'button', pressed, icon, className, children, ...button } = props
  return (
    <Tag {...button} type="button" aria-pressed={pressed} className={cn('gn-chip', className)}>
      {icon}
      {children}
    </Tag>
  )
}
