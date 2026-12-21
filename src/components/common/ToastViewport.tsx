import { useEffect, useSyncExternalStore } from 'react'
import { Check } from 'lucide-react'
import { GlassLayer } from '@/components/liquid-glass'
import { dismissToast, subscribeToast, getToast } from '@/lib/toast-store'

export function ToastViewport() {
  const toast = useSyncExternalStore(subscribeToast, getToast, getToast)
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(dismissToast, toast.durationMs)
    return () => window.clearTimeout(timer)
  }, [toast])

  if (!toast) return null
  const glass = toast.presentation !== 'paper'
  return (
    <div
      role="status"
      data-glass-host={glass ? "" : undefined}
      data-glass-material={glass ? "tinted" : undefined}
      className={'animate-toast-in gn-caption fixed right-7 bottom-12 z-50 flex items-center gap-2.5 rounded-full border border-[var(--rule)] bg-[var(--surface-elevated)] px-4 py-2 font-semibold text-[var(--ink)] shadow-[var(--shadow-popover)]' + (glass ? ' backdrop-blur-md' : '')}
    >
      {glass && <GlassLayer
        material="tinted"
        tint={0.78}
        blur={10}
        swell={false}
        pull={false}
      />}
      <span className="relative z-10 grid size-5 place-items-center rounded-full bg-[var(--pine)] text-[var(--surface)]">
        <Check size={12} />
      </span>
      <span className="relative z-10">{toast.message}</span>
      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          onClick={() => {
            const handler = toast.onAction
            dismissToast()
            handler?.()
          }}
          className="gn-meta relative z-10 ml-1 cursor-pointer rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-0.5 font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft-hover)]"
        >
          {toast.actionLabel}
        </button>
      )}
    </div>
  )
}
