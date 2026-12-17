import { useCallback, useEffect, useState } from 'react'
import { Download, FolderTree, RefreshCw, Save, Trash2, Upload } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { FeedSyncAccount, FeedSyncProvider } from '@/contracts/r21'
import { getR21Bridge } from '@/platform/r21-bridge'
import { useI18n } from '@/i18n/useI18n'

function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** R21：FreshRSS / Miniflux 自托管同步面板 + OPML 2.0 嵌套文件夹树导入导出。 */
export function FeedSyncOpmlPanel() {
  const { t } = useI18n()
  const [accounts, setAccounts] = useState<FeedSyncAccount[]>([])
  const [provider, setProvider] = useState<FeedSyncProvider>('freshrss')
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [allowLan, setAllowLan] = useState(false)
  const [status, setStatus] = useState('')
  const [syncingId, setSyncingId] = useState('')
  const [opmlXml, setOpmlXml] = useState('')

  const loadAccounts = useCallback(async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    try {
      setAccounts(await bridge.feedSync.listAccounts())
    } catch {
      setAccounts([])
    }
  }, [])

  useEffect(() => {
    void loadAccounts()
  }, [loadAccounts])

  const saveAccount = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    if (!/^https?:\/\//i.test(baseUrl.trim())) {
      setStatus(t('r21.feedSync.invalidUrl'))
      return
    }
    const saved = await bridge.feedSync.saveAccount({
      provider,
      name: name.trim() || baseUrl.trim(),
      baseUrl: baseUrl.trim(),
      username: username.trim(),
      enabled: true,
      allowLanSelfHosted: allowLan,
    })
    if (!saved.ok || !saved.account) {
      setStatus(saved.error ?? t('r21.feedSync.saveFailed'))
      return
    }
    if (password.trim()) {
      const secret =
        provider === 'miniflux'
          ? { apiToken: password.trim() }
          : { password: password.trim() }
      await bridge.feedSync.saveSecret(saved.account.id, secret)
    }
    setName('')
    setBaseUrl('')
    setUsername('')
    setPassword('')
    setAllowLan(false)
    setStatus(t('r21.feedSync.saved'))
    await loadAccounts()
  }

  const syncNow = async (id: string) => {
    const bridge = getR21Bridge()
    if (!bridge) return
    setSyncingId(id)
    try {
      const res = await bridge.feedSync.syncNow(id)
      setStatus(
        res.ok
          ? t('r21.feedSync.syncDone', { imported: res.imported, updated: res.updated })
          : (res.error ?? res.skippedReason ?? t('r21.feedSync.syncFailed')),
      )
      await loadAccounts()
    } finally {
      setSyncingId('')
    }
  }

  const removeAccount = async (id: string) => {
    const bridge = getR21Bridge()
    if (!bridge) return
    await bridge.feedSync.deleteAccount(id)
    await loadAccounts()
  }

  const importOpml = async () => {
    const bridge = getR21Bridge()
    if (!bridge || !opmlXml.trim()) return
    const res = await bridge.opml.importTree(opmlXml)
    setStatus(
      res.ok
        ? t('r21.opml.imported', { feeds: res.totalFeeds, folders: res.folders })
        : (res.error ?? t('r21.opml.importFailed')),
    )
    if (res.ok) setOpmlXml('')
  }

  const exportOpml = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    const res = await bridge.opml.exportTree()
    if (res.ok && res.xml) {
      downloadText('glassnews-subscriptions.opml', res.xml, 'text/x-opml;charset=utf-8')
      setStatus(t('r21.opml.exported'))
    } else {
      setStatus(res.error ?? t('r21.opml.exportFailed'))
    }
  }

  const inputClass = 'gn-caption w-full rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-1 text-[var(--ink)]'

  return (
    <section aria-label={t('r21.feedSync.title')} data-r21-feed-sync="" className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r21.feedSync.title')}</h3>
          <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{t('r21.feedSync.desc')}</p>
        </div>
      </div>

      {accounts.length === 0 ? (
        <p className="gn-caption text-[var(--ink-subtle)]">{t('r21.feedSync.empty')}</p>
      ) : (
        <ul className="space-y-1.5">
          {accounts.map((account) => (
            <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
              <div className="min-w-0">
                <div className="gn-caption truncate font-medium text-[var(--ink)]">
                  {account.name} · {account.provider === 'miniflux' ? t('r21.feedSync.miniflux') : t('r21.feedSync.freshrss')}
                </div>
                <div className="gn-meta truncate text-[var(--ink-muted)]">
                  {account.baseUrl} · {account.lastSuccessAt ? t('r21.feedSync.syncedAt', { time: account.lastSuccessAt.slice(0, 16).replace('T', ' ') }) : t('r21.feedSync.neverSynced')} · {account.hasSecretConfigured ? t('r21.feedSync.secretConfigured') : t('r21.feedSync.secretMissing')}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <EditorialButton variant="secondary" size="sm" icon={<RefreshCw size={12} className={syncingId === account.id ? 'animate-spin' : undefined} />} disabled={syncingId === account.id} onClick={() => void syncNow(account.id)}>
                  {syncingId === account.id ? t('r21.feedSync.syncing') : t('r21.feedSync.syncNow')}
                </EditorialButton>
                <button type="button" aria-label={t('r21.feedSync.remove')} title={t('r21.feedSync.remove')} className="gn-icon-btn size-6" onClick={() => void removeAccount(account.id)}>
                  <Trash2 size={12} aria-hidden />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.feedSync.provider')}</span>
          <select className={inputClass} value={provider} onChange={(event) => setProvider(event.target.value === 'miniflux' ? 'miniflux' : 'freshrss')}>
            <option value="freshrss">{t('r21.feedSync.freshrss')}</option>
            <option value="miniflux">{t('r21.feedSync.miniflux')}</option>
          </select>
        </label>
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.feedSync.name')}</span>
          <input className={inputClass} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.feedSync.baseUrl')}</span>
          <input className={inputClass} value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://rss.example.com" />
        </label>
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.feedSync.username')}</span>
          <input className={inputClass} value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="off" />
        </label>
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.feedSync.apiToken')}</span>
          <input className={inputClass} type="password" autoComplete="off" value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <label className="gn-meta flex items-end gap-1.5 pb-1 text-[var(--ink-muted)]">
          <input type="checkbox" checked={allowLan} onChange={(event) => setAllowLan(event.target.checked)} />
          {t('r21.feedSync.allowLan')}
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <EditorialButton variant="primary" size="sm" icon={<Save size={12} />} onClick={() => void saveAccount()}>{t('r21.feedSync.add')}</EditorialButton>
      </div>

      <div className="space-y-2 border-t border-[var(--rule)] pt-3">
        <div className="flex items-center gap-1.5">
          <FolderTree size={13} className="text-[var(--accent)]" aria-hidden />
          <div>
            <h4 className="gn-caption font-semibold text-[var(--ink)]">{t('r21.opml.title')}</h4>
            <p className="gn-meta text-[var(--ink-muted)]">{t('r21.opml.desc')}</p>
          </div>
        </div>
        <textarea
          aria-label={t('r21.opml.title')}
          className={`${inputClass} h-20 resize-y font-mono`}
          placeholder={t('r21.opml.placeholder')}
          value={opmlXml}
          onChange={(event) => setOpmlXml(event.target.value)}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <EditorialButton variant="secondary" size="sm" icon={<Upload size={12} />} disabled={!opmlXml.trim()} onClick={() => void importOpml()}>{t('r21.opml.import')}</EditorialButton>
          <EditorialButton variant="secondary" size="sm" icon={<Download size={12} />} onClick={() => void exportOpml()}>{t('r21.opml.export')}</EditorialButton>
        </div>
      </div>
      {status && <p className="gn-meta text-[var(--ink-muted)]" role="status">{status}</p>}
    </section>
  )
}
