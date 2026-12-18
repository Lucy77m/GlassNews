import { ArrowDown, ArrowUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { MobileTranslateFn } from './time-format'

interface MobileScrollTopButtonProps {
  visible: boolean
  returning: boolean
  hasAudioBar: boolean
  t: MobileTranslateFn
  onClick: () => void
}

/** Stage A4 W6 — extracted pure-CSS scroll-to-top / 6s return pill (zero glass hosts). */
export function MobileScrollTopButton({
  visible,
  returning,
  hasAudioBar,
  t,
  onClick,
}: MobileScrollTopButtonProps) {
  if (!visible) return null
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'gn-mobile-scroll-top',
        hasAudioBar && 'gn-mobile-scroll-top-lifted',
        returning && 'w-auto gap-1.5 px-3.5 text-xs font-medium',
      )}
      aria-label={returning ? t('mobile.a2.scrollReturn') : t('mobile.nav.scrollToTop')}
      data-testid={returning ? 'mobile-scroll-return' : 'mobile-scroll-top'}
    >
      {returning ? (
        <>
          <ArrowDown className="h-4 w-4" />
          <span>{t('mobile.a2.scrollReturn')}</span>
        </>
      ) : (
        <ArrowUp className="h-5 w-5" />
      )}
    </button>
  )
}
