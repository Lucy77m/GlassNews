import { ArrowLeft, RefreshCw, Search, WifiOff } from 'lucide-react'
import { cn } from '@/lib/utils'

interface MobileAppHeaderProps {
  title: string
  modeLabel: string
  offlineLabel: string
  refreshLabel: string
  syncing: boolean
  showBack: boolean
  backLabel: string
  searchLabel: string
  isOnline: boolean
  onBack: () => void
  onRefresh: () => void
  onOpenSearch: () => void
}

/** Stage A4 W1 — extracted mobile header to keep MobileApp under its 350-line guard. */
export function MobileAppHeader({
  title,
  modeLabel,
  offlineLabel,
  refreshLabel,
  syncing,
  showBack,
  backLabel,
  searchLabel,
  isOnline,
  onBack,
  onRefresh,
  onOpenSearch,
}: MobileAppHeaderProps) {
  return (
    <header className="gn-mobile-header px-4 pb-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {showBack ? (
            <button
              type="button"
              onClick={onBack}
              className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] px-2.5 text-[var(--ink)]"
              aria-label={backLabel}
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : null}
          <div className="min-w-0">
            <h1 className="gn-mobile-masthead-title truncate text-xl font-semibold">{title}</h1>
            <span className="text-xs text-[var(--muted)]">{modeLabel}</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!showBack ? (
            <button
              type="button"
              onClick={onOpenSearch}
              className="gn-mobile-touch gn-mobile-capsule font-medium"
              aria-label={searchLabel}
              data-testid="mobile-header-search"
            >
              <Search className="h-4 w-4" />
            </button>
          ) : null}
          <button
            type="button"
            disabled={syncing}
            onClick={onRefresh}
            className="gn-mobile-touch gn-mobile-capsule font-medium disabled:opacity-60"
            aria-label={refreshLabel}
          >
            <RefreshCw className={cn('h-4 w-4', syncing && 'animate-spin')} />
            <span>{refreshLabel}</span>
          </button>
        </div>
      </div>

      {!isOnline ? (
        <div className="mt-2 flex items-center gap-2 rounded-lg border border-[var(--rule)] bg-[var(--sheet)] px-3 py-1.5 text-xs text-[var(--muted)]">
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>{offlineLabel}</span>
        </div>
      ) : null}
    </header>
  )
}
