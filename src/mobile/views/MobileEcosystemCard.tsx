import type { DiscoveredFeedCandidate } from '@/contracts/provenance'
import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Rss, Search, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  deleteMobileFeedSyncAccount,
  deleteMobileFeedSyncSecret,
  discoverMobileFeeds,
  listMobileFeedSyncAccounts,
  saveMobileFeedSyncAccount,
  saveMobileFeedSyncSecret,
  syncAllMobileFeedSyncAccounts,
} from '@/mobile/engine'
import type { FeedSyncAccount } from '@/contracts/r21'
import { normalizeArticleUrl, sha256Hex } from '@/core'
import type { FeedDiscoveryResult } from '@/contracts/provenance'
import type { MobileRepository } from '@/mobile/storage'
import { MobileConfirmSheet } from './MobileConfirmSheet'
import type { MobileTranslateFn } from './time-format'

type AccountKind = 'freshrss' | 'miniflux'
type Candidate = FeedDiscoveryResult['candidates'][number]

interface MobileEcosystemCardProps {
  repo: MobileRepository | null
  t: MobileTranslateFn
  onReloadSnapshot?: () => Promise<void>
  onShowToast: (msg: string) => void
}

/**
 * Stage A4 W1 — ecosystem subscriptions card: saved FreshRSS/Miniflux accounts with
 * status/error/outbox counters, delete+clear secret, LAN HTTPS opt-in, distinct
 * password (FreshRSS) vs apiToken (Miniflux) inputs and one-click discovered-feed subscribe.
 */
export function MobileEcosystemCard({ repo, t, onReloadSnapshot, onShowToast }: MobileEcosystemCardProps) {
  const [kind, setKind] = useState<AccountKind>('freshrss')
  const [serverUrl, setServerUrl] = useState('')
  const [username, setUsername] = useState('')
  const [secret, setSecret] = useState('')
  const [allowLan, setAllowLan] = useState(false)
  const [busy, setBusy] = useState(false)
  const [discoverUrl, setDiscoverUrl] = useState('')
  const [discovered, setDiscovered] = useState<Candidate[]>([])
  const [accounts, setAccounts] = useState<Array<FeedSyncAccount & { outboxCount: number }>>([])
  const [pendingDelete, setPendingDelete] = useState<FeedSyncAccount | null>(null)

  const reloadAccounts = useCallback(async () => {
    if (!repo) return
    const list = await listMobileFeedSyncAccounts(repo)
    const withOutbox = await Promise.all(
      list.map(async (acc) => ({
        ...acc,
        outboxCount: (await repo.listFeedSyncOutbox(acc.id)).length,
      })),
    )
    setAccounts(withOutbox)
  }, [repo])

  useEffect(() => {
    void reloadAccounts()
  }, [reloadAccounts])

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
        allowLanSelfHosted: allowLan,
      })
      if (!res.ok || !res.account) {
        onShowToast(res.error ?? t('mobile.a3.channels.syncFailed'))
        return
      }
      if (secret.trim()) {
        const payload = kind === 'freshrss' ? { password: secret.trim() } : { apiToken: secret.trim() }
        const saved = await saveMobileFeedSyncSecret(repo, res.account.id, payload)
        if (!saved.ok) {
          onShowToast(t('mobile.a3.channels.syncFailed'))
          return
        }
      }
      setServerUrl('')
      setUsername('')
      setAllowLan(false)
      await reloadAccounts()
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
      await reloadAccounts()
      onShowToast(t('mobile.a3.channels.syncDone', { pulled, pushed }))
    } catch {
      onShowToast(t('mobile.a3.channels.syncFailed'))
    } finally {
      setBusy(false)
    }
  }

  const doDeleteAccount = async () => {
    if (!repo || !pendingDelete) return
    const target = pendingDelete
    setPendingDelete(null)
    await deleteMobileFeedSyncSecret(repo, target.id)
    await deleteMobileFeedSyncAccount(repo, target.id)
    await reloadAccounts()
  }

  const clearSecretOnly = async (account: FeedSyncAccount) => {
    if (!repo) return
    await deleteMobileFeedSyncSecret(repo, account.id)
    await reloadAccounts()
  }

  const runDiscovery = async () => {
    if (busy || !discoverUrl.trim()) return
    setBusy(true)
    setDiscovered([])
    try {
      const result = await discoverMobileFeeds(discoverUrl.trim())
      setDiscovered(result.candidates)
      onShowToast(
        result.candidates.length > 0
          ? t('mobile.a3.channels.discoverFound', { count: result.candidates.length })
          : t('mobile.a3.channels.discoverNone'),
      )
    } finally {
      setBusy(false)
    }
  }

  const subscribeCandidate = async (candidate: Candidate) => {
    if (!repo) return
    try {
      const normalized = normalizeArticleUrl(candidate.url)
      const id = `feed-${sha256Hex(normalized).slice(0, 16)}`
      await repo.upsertFeed({
        id,
        url: candidate.url,
        title: (candidate.title || candidate.url).slice(0, 120),
        category: 'general',
        enabled: 1,
        last_synced_at: null,
        last_error: null,
        created_at: new Date().toISOString(),
      })
      if (onReloadSnapshot) await onReloadSnapshot()
      onShowToast(t('mobile.a3.channels.subscribed'))
    } catch {
      onShowToast(t('mobile.channels.rssInvalid'))
    }
  }

  return (
    <div className="gn-mobile-card space-y-3 p-4" data-testid="mobile-ecosystem-card">
      <div className="flex items-center gap-2">
        <Rss className="h-4 w-4" />
        <h2 className="text-sm font-semibold">{t('mobile.a3.channels.ecosystem')}</h2>
      </div>

      {renderFeedAccounts({ t, accounts, clearSecretOnly, setPendingDelete })}

      <div className="flex gap-1.5">
        {(['freshrss', 'miniflux'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={cn('gn-mobile-capsule flex-1 justify-center', kind === k && 'border-[var(--ink)] font-semibold')}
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
          <span className="text-xs text-[var(--muted)]">
            {t(kind === 'freshrss' ? 'mobile.a3.channels.passwordLabel' : 'mobile.a3.channels.apiTokenLabel')}
          </span>
          <input
            type="password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm"
            data-testid="ecosystem-secret-input"
          />
        </label>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={allowLan}
        onClick={() => setAllowLan((v) => !v)}
        className="gn-mobile-touch flex w-full items-center justify-between rounded-lg border border-[var(--rule)] px-3 py-2 text-xs text-[var(--ink)]"
        data-testid="ecosystem-allow-lan"
      >
        <span>{t('mobile.a3.channels.allowLan')}</span>
        <span className="font-semibold">{allowLan ? t('mobile.a3.common.on') : t('mobile.a3.common.off')}</span>
      </button>
      <div className="flex gap-1.5">
        <button type="button" disabled={busy} onClick={() => void addAccount()} className="gn-mobile-capsule flex-1 justify-center">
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

      {renderFeedDiscovery({ t, discoverUrl, setDiscoverUrl, busy, runDiscovery, discovered, subscribeCandidate })}

      <MobileConfirmSheet
        open={pendingDelete !== null}
        title={t('mobile.a3.channels.deleteAccount')}
        message={t('mobile.a3.channels.deleteAccountConfirm')}
        danger
        t={t}
        onConfirm={() => void doDeleteAccount()}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  )
}

function renderFeedDiscovery({
  t,
  discoverUrl,
  setDiscoverUrl,
  busy,
  runDiscovery,
  discovered,
  subscribeCandidate,
}: {
  t: MobileTranslateFn
  discoverUrl: string
  setDiscoverUrl: React.Dispatch<React.SetStateAction<string>>
  busy: boolean
  runDiscovery: () => Promise<void>
  discovered: DiscoveredFeedCandidate[]
  subscribeCandidate: (candidate: Candidate) => Promise<void>
}) {
  return (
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
        <ul className="space-y-1.5 text-xs">
          {discovered.slice(0, 8).map((candidate) => (
            <li
              key={candidate.url}
              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--rule)] px-2.5 py-1.5"
            >
              <span className="min-w-0 flex-1 truncate">{candidate.title || candidate.url}</span>
              <button
                type="button"
                onClick={() => void subscribeCandidate(candidate)}
                className="gn-mobile-touch shrink-0 rounded-full border border-[var(--ink)] px-2.5 text-xs font-medium text-[var(--ink)]"
                data-testid="ecosystem-subscribe-candidate"
              >
                {t('mobile.a3.channels.subscribeFeed')}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function renderFeedAccounts({
  t,
  accounts,
  clearSecretOnly,
  setPendingDelete,
}: {
  t: MobileTranslateFn
  accounts: (FeedSyncAccount & { outboxCount: number; })[]
  clearSecretOnly: (account: FeedSyncAccount) => Promise<void>
  setPendingDelete: React.Dispatch<React.SetStateAction<FeedSyncAccount | null>>
}) {
  return (
    <div className="space-y-1.5" data-testid="ecosystem-accounts">
      <p className="text-xs font-medium text-[var(--muted)]">{t('mobile.a3.channels.savedAccounts')}</p>
      {accounts.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">{t('mobile.a3.channels.noAccounts')}</p>
      ) : (
        <ul className="space-y-1.5">
          {accounts.map((acc) => (
            <li key={acc.id} className="rounded-lg border border-[var(--rule)] bg-[var(--canvas)] p-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-[var(--ink)]">{acc.name}</p>
                  <p className="truncate text-[var(--muted)]">
                    {t(acc.provider === 'miniflux' ? 'mobile.a3.channels.miniflux' : 'mobile.a3.channels.freshrss')} · {acc.baseUrl}
                  </p>
                  <p className="text-[var(--muted)]">
                    {acc.hasSecretConfigured ? t('mobile.a3.settings.byokKeySaved') : t('mobile.a3.channels.clearSecret')} ·{' '}
                    {t('mobile.a3.channels.outboxPending', { count: acc.outboxCount })}
                  </p>
                  {acc.lastError ? (
                    <p className="text-[var(--muted)]">
                      {t('mobile.a3.channels.lastErrorLabel', { error: acc.lastError })}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => void clearSecretOnly(acc)}
                    className="gn-mobile-touch rounded-full border border-[var(--rule)] px-2.5 text-xs text-[var(--ink)]"
                  >
                    {t('mobile.a3.channels.clearSecret')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDelete(acc)}
                    aria-label={t('mobile.a3.channels.deleteAccount')}
                    className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--muted)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
