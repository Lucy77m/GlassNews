import type { ComponentPropsWithRef } from 'react'
import { cn } from '@/lib/utils'

const tones = {
  neutral: 'text-[var(--ink-muted)] border-[var(--rule)] bg-[var(--surface-subtle)]',
  accent: 'text-[var(--accent)] border-[var(--accent-border)] bg-[var(--accent-soft)]',
  positive: 'text-[var(--pine)] border-[var(--pine-border)] bg-[var(--pine-soft)]',
  warning: 'text-[var(--amber)] border-[var(--amber-border)] bg-[var(--amber-soft)]',
  danger: 'text-[var(--vermilion)] border-[var(--vermilion-border)] bg-[var(--vermilion-soft)]',
}

type BadgeProps = ComponentPropsWithRef<'span'> & {
  tone?: keyof typeof tones
  size?: 'sm' | 'md'
  variant?: 'filled' | 'outline'
}

export function Badge({ tone = 'neutral', size = 'sm', variant = 'filled', className, ...props }: BadgeProps) {
  return <span {...props} className={cn(
    'inline-flex items-center gap-1 rounded-[var(--r-xs)] border font-medium leading-none whitespace-nowrap',
    size === 'sm' ? 'gn-meta px-1.5 py-0.5' : 'gn-caption px-2.5 py-1',
    tones[tone], variant === 'outline' && 'bg-transparent', className,
  )} />
}
