import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type EditorialButtonVariant = 'secondary' | 'ghost' | 'danger' | 'primary' | 'link' | 'icon' | 'plain'
export type EditorialButtonSize = 'sm' | 'md'

export type EditorialButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: EditorialButtonVariant
  size?: EditorialButtonSize
  icon?: ReactNode
  iconPosition?: 'start' | 'end'
  iconOnly?: boolean
  /** Why the action is unavailable. The button stays reachable by keyboard so the reason can be read. */
  blockedReason?: string
}

const SIZE_CLASSES: Record<EditorialButtonSize, string> = {
  sm: 'h-7 px-2.5 gn-meta gap-1.5',
  md: 'h-8 px-3.5 gn-ui gap-1.5',
}

const ICON_ONLY_SIZE_CLASSES: Record<EditorialButtonSize, string> = {
  sm: 'h-7 w-7 px-0 gn-meta',
  md: 'h-8 w-8 px-0 gn-ui',
}

const VARIANT_CLASSES: Record<EditorialButtonVariant, string> = {
  plain: 'cursor-pointer rounded-[var(--r-sm)] transition-colors disabled:cursor-not-allowed',
  link: 'cursor-pointer rounded-[var(--r-xs)] text-[var(--accent)] transition-colors hover:underline disabled:cursor-not-allowed',
  icon: 'gn-icon-btn size-7',
  secondary:
    'border border-[var(--rule-strong)] bg-[var(--surface)] text-[var(--ink)] shadow-[var(--inset-highlight-strong),var(--shadow-card)] hover:border-[var(--input-border)] hover:bg-[var(--surface-tint)]',
  ghost:
    'border border-transparent bg-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]',
  danger:
    'border border-[var(--vermilion-border)] bg-[var(--surface)] text-[var(--vermilion)] shadow-[var(--shadow-card)] hover:border-[var(--vermilion)] hover:bg-[var(--vermilion-soft)] hover:text-[var(--vermilion-hover)]',
  primary:
    'border border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)] shadow-[var(--inset-highlight-soft),var(--shadow-card)] hover:border-[var(--accent-hover)] hover:bg-[var(--accent-hover)]',
}

export const EditorialButton = forwardRef<HTMLButtonElement, EditorialButtonProps>(
  function EditorialButton(
    {
      variant = 'secondary',
      size = 'sm',
      icon,
      iconPosition = 'start',
      iconOnly = false,
      type = 'button',
      className,
      children,
      disabled,
      blockedReason,
      ...rest
    },
    ref,
  ) {
    const flat = variant === 'plain' || variant === 'link' || variant === 'icon'
    const isIconOnly = iconOnly || (children === undefined || children === null)
    return (
      <button
        ref={ref}
        data-editorial-variant={variant}
        type={type}
        disabled={disabled}
        className={cn(
          !flat && 'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[var(--r-sm)] font-medium whitespace-nowrap transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] select-none active:translate-y-[0.5px] active:scale-[0.98] disabled:cursor-not-allowed disabled:active:translate-y-0 disabled:active:scale-100',
          blockedReason && 'cursor-not-allowed',
          !flat && (isIconOnly ? ICON_ONLY_SIZE_CLASSES[size] : SIZE_CLASSES[size]),
          variant === 'primary' && (disabled || blockedReason)
            ? 'border border-[var(--rule-strong)] bg-[var(--surface-subtle)] text-[var(--ink-subtle)]'
            : VARIANT_CLASSES[variant],
          variant !== 'primary' && (blockedReason ? 'opacity-60' : 'disabled:opacity-45'),
          className,
        )}
        {...rest}
        {...(blockedReason && { 'aria-disabled': true, title: blockedReason, onClick: undefined })}
      >
        {icon && iconPosition === 'start' && (
          <span aria-hidden className="inline-flex shrink-0 items-center">
            {icon}
          </span>
        )}
        {flat ? children : children !== undefined && children !== null && <span>{children}</span>}
        {icon && iconPosition === 'end' && (
          <span aria-hidden className="inline-flex shrink-0 items-center">
            {icon}
          </span>
        )}
      </button>
    )
  },
)
