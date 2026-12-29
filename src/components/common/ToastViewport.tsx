import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useRef, useState, useSyncExternalStore, type FocusEvent } from 'react'
import { Check, Info, TriangleAlert, X } from 'lucide-react'
import { GlassLayer } from '@/components/liquid-glass'
import { useI18n } from '@/i18n/useI18n'
import { dismissToast, getToasts, subscribeToast, type Toast, type ToastTone } from '@/lib/toast-store'
import { cn } from '@/lib/utils'

const TONES: Record<ToastTone, { icon: typeof Check; badge: string; border: string }> = {
  success: { icon: Check, badge: 'bg-[var(--pine)] text-[var(--surface)]', border: 'border-[var(--rule)]' },
  info: { icon: Info, badge: 'bg-[var(--surface-tint)] text-[var(--ink-muted)]', border: 'border-[var(--rule)]' },
  warning: { icon: TriangleAlert, badge: 'bg-[var(--amber-soft)] text-[var(--amber)]', border: 'border-[var(--amber-border)]' },
  error: { icon: TriangleAlert, badge: 'bg-[var(--vermilion)] text-[var(--surface)]', border: 'border-[var(--vermilion-border)]' },
}

export function ToastViewport() {
  const toasts = useSyncExternalStore(subscribeToast, getToasts, getToasts)
  if (!toasts.length) return null
  // A single glass host keeps the whole window within its optical budget.
  const glassId = toasts.find((toast) => toast.presentation !== 'paper')?.id
  return (
    <div className="pointer-events-none fixed right-7 bottom-[calc(4.25rem_+_var(--gn-audio-dock-offset,0px))] z-[60] flex max-w-[min(520px,calc(100vw-56px))] flex-col items-end gap-2">
      {toasts.map((toast) => <ToastItem key={toast.id} toast={toast} glass={toast.id === glassId} />)}
    </div>
  )
}

function ToastItem({ toast, glass }: { toast: Toast; glass: boolean }) {
  const { t } = useI18n()
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const remaining = useRef(toast.durationMs)
  const held = hovered || focused
  const { id, tone, onHoldChange } = toast

  useEffect(() => {
    if (held) {
      onHoldChange?.(true)
      return () => onHoldChange?.(false)
    }
    const started = Date.now()
    const timer = window.setTimeout(() => dismissToast(id), remaining.current)
    return () => {
      window.clearTimeout(timer)
      remaining.current = Math.max(0, remaining.current - (Date.now() - started))
    }
  }, [held, id, onHoldChange])

  const { icon: Icon, badge, border } = TONES[tone]
  const problem = tone === 'error' || tone === 'warning'
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      data-toast-tone={tone}
      data-glass-host={glass ? '' : undefined}
      data-glass-material={glass ? 'tinted' : undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event: FocusEvent<HTMLDivElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false)
      }}
      className={cn(
        'animate-toast-in gn-caption pointer-events-auto relative flex items-center gap-2.5 rounded-[18px] border bg-[var(--surface-elevated)] px-4 py-2 font-semibold text-[var(--ink)] shadow-[var(--shadow-popover)]',
        border, glass && 'backdrop-blur-md',
      )}
    >
      {glass && <GlassLayer material="tinted" tint={0.78} blur={10} swell={false} pull={false} />}
      <span data-toast-icon="" className={cn('relative z-10 grid size-5 shrink-0 place-items-center rounded-[var(--r-sm)]', badge)}>
        <Icon size={14} aria-hidden />
      </span>
      <span className="relative z-10 min-w-0 break-words">{toast.message}</span>
      {toast.actionLabel && toast.onAction && (
        <EditorialButton
          type="button"
          onClick={() => {
            const handler = toast.onAction
            dismissToast(id)
            handler?.()
          }}
          variant="plain" className="gn-meta relative z-10 ml-1 shrink-0 border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-0.5 font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft-hover)]"
        >
          {toast.actionLabel}
        </EditorialButton>
      )}
      {problem && (
        <EditorialButton type="button" aria-label={t('common.close')} title={t('common.close')} onClick={() => dismissToast(id)}
          variant="icon" className="relative z-10 size-6 shrink-0">
          <X size={14} aria-hidden />
        </EditorialButton>
      )}
    </div>
  )
}
