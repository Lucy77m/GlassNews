import { Bookmark, Compass, Flame, Settings } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { MobileTabId } from '@/mobile/MobileApp'
import type { MobileTranslateFn } from './time-format'

interface MobileTabBarProps {
  activeTab: MobileTabId
  hasActiveRoute: boolean
  t: MobileTranslateFn
  onSelectTab: (tab: MobileTabId) => void
}

/** Stage A4 W6 — strict four-tab bottom navigation (no fifth tab, zero glass hosts). */
export function MobileTabBar({ activeTab, hasActiveRoute, t, onSelectTab }: MobileTabBarProps) {
  const tabs = [
    { id: 'hot' as const, label: t('mobile.nav.hot'), icon: Flame },
    { id: 'channels' as const, label: t('mobile.nav.channels'), icon: Compass },
    { id: 'library' as const, label: t('mobile.nav.library'), icon: Bookmark },
    { id: 'settings' as const, label: t('mobile.nav.settings'), icon: Settings },
  ]
  return (
    <nav className="gn-mobile-tabbar" aria-label={t('mobile.appName')}>
      <div className="grid grid-cols-4">
        {tabs.map((tab) => {
          const Icon = tab.icon
          const active = activeTab === tab.id && !hasActiveRoute
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              data-testid={`mobile-tab-${tab.id}`}
              onClick={() => onSelectTab(tab.id)}
              className={cn(
                'gn-mobile-touch flex flex-col items-center justify-center gap-0.5 py-2 text-xs font-medium',
                active ? 'text-[var(--ink)]' : 'text-[var(--muted)]',
              )}
            >
              <Icon className="h-5 w-5" />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
