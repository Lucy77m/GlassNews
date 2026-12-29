import { EditorialButton } from '@/components/common/EditorialButton'
import { useState, type ReactNode } from 'react'
import { Globe2, X } from 'lucide-react'
import type { NetworkMode } from '@/contracts/glassnews'
import { useI18n } from '@/i18n/useI18n'

const STORAGE_PREFIX = 'glassnews.locale-network-notice:'

function readDismissed(locale: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_PREFIX + locale) === '1'
  } catch {
    return false
  }
}

/**
 * 非中文界面的温和网络引导条：
 * 当界面语言解析为 en-US / ja-JP / ko-KR 且网络模式仍是「纯国内直连」时，
 * 在顶部展示可关闭的非阻塞提示，并提供一键切到「全球全源」；绝不静默修改用户网络模式。
 */
export function LocaleNetworkNotice({
  networkMode,
  onSwitchToGlobal,
  fallback = null,
}: {
  fallback?: ReactNode
  networkMode?: NetworkMode
  onSwitchToGlobal?: () => void
}) {
  const { locale, t } = useI18n()
  const [dismissedLocale, setDismissedLocale] = useState<string | null>(null)

  if (locale === 'zh-CN' || networkMode !== 'cn-direct' || dismissedLocale === locale || readDismissed(locale)) return fallback

  const dismiss = () => {
    try {
      localStorage.setItem(STORAGE_PREFIX + locale, '1')
    } catch {
      // ignore storage failures
    }
    setDismissedLocale(locale)
  }

  return (
    <div
      role="status"
      data-locale-network-notice="true"
      className="flex items-center gap-2.5 border-b border-[var(--rule)] bg-[var(--amber-soft)] px-4 py-1.5 text-[var(--ink)]"
    >
      <Globe2 size={14} className="shrink-0 text-[var(--amber)]" aria-hidden />
      <p className="gn-meta min-w-0 flex-1 truncate text-[var(--ink-muted)]" title={t('localeNotice.body', { language: t(localeKey(locale)) })}>
        {t('localeNotice.body', { language: t(localeKey(locale)) })}
      </p>
      {onSwitchToGlobal && (
        <EditorialButton
          type="button"
          onClick={onSwitchToGlobal}
          variant="plain" className="gn-meta shrink-0 rounded border border-[var(--amber-border)] bg-[var(--sheet)] px-2 py-0.5 font-semibold text-[var(--amber)] hover:bg-[var(--amber-soft)]"
        >
          {t('localeNotice.action')}
        </EditorialButton>
      )}
      <EditorialButton
        type="button"
        aria-label={t('localeNotice.dismiss')}
        title={t('localeNotice.dismiss')}
        onClick={dismiss}
        variant="icon" className="size-6 shrink-0"
      >
        <X size={14} aria-hidden />
      </EditorialButton>
    </div>
  )
}

function localeKey(locale: string): 'language.zh-CN' | 'language.en-US' | 'language.ja-JP' | 'language.ko-KR' {
  if (locale === 'zh-CN') return 'language.zh-CN'
  if (locale === 'ja-JP') return 'language.ja-JP'
  if (locale === 'ko-KR') return 'language.ko-KR'
  return 'language.en-US'
}
