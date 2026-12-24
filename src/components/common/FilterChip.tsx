import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** The only capsule-shaped control: a filter that is either on or off. */
export function FilterChip({ pressed, icon, className, children, ...button }:
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'aria-pressed'> & { pressed: boolean; icon?: ReactNode }) {
  return (
    <button {...button} type="button" aria-pressed={pressed} className={cn('gn-chip', className)}>
      {icon}
      {children}
    </button>
  )
}
