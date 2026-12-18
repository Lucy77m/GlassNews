import { useState } from 'react'
import { RefreshCw, Rss, Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  discoverMobileFeeds,
  saveMobileFeedSyncAccount,
  saveMobileFeedSyncSecret,
  syncAllMobileFeedSyncAccounts,
} from '@/mobile/engine'
import type { MobileRepository } from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

type AccountKind = 'freshrss' | 'miniflux'

interface MobileEcosystemCardProps {
  repo: MobileRepository | null
  t: MobileTranslateFn
  onShowToast: (msg: string) => void
}

/**
 * Stage A3 D5 — ecosystem subscriptions card: FreshRSS (Google Reader API) & Miniflux
 * (v1 REST) accounts with Keystore-only secrets, plus strictly on-demand in-site
 * RSS/Atom/JSON discovery. HTTPS-only; secrets never touch settings/SQLite/backup.
 */
export function MobileEcosystemCard({ repo, t, onShowToast }: MobileEcosystemCardProps) {
  const [kind, setKind] = useState<AccountKind>('freshrss')
  const [serverUrl, setServerUrl] = useState('')
  const [username, setUsername] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [discoverUrl, setDiscoverUrl] = useState('')
  const [discovered, setDiscovered] = useState<string[]>([])

  const addAccount = async () => {
    if (!repo || busy) return
    if (!serverUrl.trim() || !serverUrl.startsWith('https://')) {
      onShowToast(t('mobile.a3.channels.accountUrl'))
      return
    }
    setBusy(true)
    try {
      const res = await saveMobileFeedSyncAccount(repo, {
        provider: kind,
        baseUrl: serverUrl.trim(),
        username: username.trim(),
      })
      if (!res.ok || !res.account) {
        onShowToast(t('mobile.a3.channels.syncFailed'))
        return
      }
      if (secret.trim()) {
        const saved = await saveMobileFeedSyncSecret(repo, res.account.id, { apiToken: secret.trim() })
        if (!saved.ok) {
          onShowToast(t('mobile.a3.channels.syncFailed'))
          return
        }
      }
      setServerUrl('')
      setUsername('')
      onShowToast(t('mobile.a3.channels.addAccount'))
    } catch {
      onShowToast(t('mobile.a3.channels.syncFailed'))
    } finally {
      setSecret('')
      setBusy(false)
    }
  }

  const syncAll = async () => {
    if (!repo || busy) return
    setBusy(true)
    try {
      const results = await syncAllMobileFeedSyncAccounts(repo)
      if (!results.length || results.some((result) => !result.ok)) {
        onShowToast(t('mobile.a3.channels.syncFailed'))
        return
      }
      const pulled = results.reduce((total, result) => total + result.imported, 0)
      const pushed = results.reduce((total, result) => total + result.flushedOutbox, 0)
      onShowToast(t('mobile.a3.channels.syncDone', { pulled, pushed }))
    } catch {
      onShowToast(t('mobile.a3.channels.syncFailed'))
    } finally {
      setBusy(false)
    }
  }

  const runDiscovery = async () => {
    if (busy || !discoverUrl.trim()) return
    setBusy(true)
    setDiscovered([])
    try {
      const result = await discoverMobileFeeds(discoverUrl.trim())
      setDiscovered(result.candidates.map((c) => c.title || c.url))
      onShowToast(
        result.candidates.length > 0
          ? t('mobile.a3.channels.discoverFound', { count: result.candidates.length })
          : t('mobile.a3.channels.discoverNone'),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="gn-mobile-card space-y-3 p-4" data-testid="mobile-ecosystem-card">
      <div className="flex items-center gap-2">
        <Rss className="h-4 w-4" />
        <h2 className="text-sm font-semibold">{t('mobile.a3.channels.ecosystem')}</h2>
      </div>

      <div className="flex gap-1.5">
        {(['freshrss', 'miniflux'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={cn(
              'gn-mobile-capsule flex-1 justify-center',
              kind === k && 'border-[var(--ink)] font-semibold',
            )}
          >
            {t(k === 'freshrss' ? 'mobile.a3.channels.freshrss' : 'mobile.a3.channels.miniflux')}
          </button>
        ))}
      </div>

      <label className="block space-y-1">
        <span className="text-xs text-[var(--muted)]">{t('mobile.a3.channels.accountUrl')}</span>
        <input
          type="url"
          value={serverUrl}
          onChange={(e) => setServerUrl(e.target.value)}
          placeholder="https://freshrss.example.com"
          className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm"
          data-testid="ecosystem-server-url"
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <span className="text-xs text-[var(--muted)]">{t('mobile.a3.channels.accountUser')}</span>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-xs text-[var(--muted)]">{t('mobile.a3.channels.accountSecret')}</span>
          <input
            type="password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm"
          />
        </label>
      </div>
      <div className="flex gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void addAccount()}
          className="gn-mobile-capsule flex-1 justify-center"
        >
          {t('mobile.a3.channels.addAccount')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void syncAll()}
          className="gn-mobile-capsule flex-1 justify-center gap-1.5"
          data-testid="ecosystem-sync"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', busy && 'animate-spin')} />
          {t('mobile.a3.channels.syncNow')}
        </button>
      </div>

      <div className="space-y-1.5 border-t border-[var(--rule)] pt-3">
        <span className="text-xs text-[var(--muted)]">{t('mobile.a3.channels.discover')}</span>
        <div className="flex gap-2">
          <input
            type="url"
            value={discoverUrl}
            onChange={(e) => setDiscoverUrl(e.target.value)}
            placeholder={t('mobile.a3.channels.discoverPlaceholder')}
            className="gn-mobile-touch min-w-0 flex-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm"
            data-testid="ecosystem-discover-url"
          />
          <button
            type="button"
            disabled={busy || !discoverUrl.trim()}
            onClick={() => void runDiscovery()}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-lg border border-[var(--rule-strong)] px-3 disabled:opacity-50"
            aria-label={t('mobile.a3.channels.discover')}
          >
            <Search className="h-4 w-4" />
          </button>
        </div>
        {discovered.length > 0 ? (
          <ul className="space-y-1 text-xs">
            {discovered.slice(0, 6).map((title, i) => (
              <li key={`${title}-${i}`} className="truncate">
                · {title}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  )
}
