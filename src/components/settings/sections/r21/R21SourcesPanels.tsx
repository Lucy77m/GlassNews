import { StateLine } from '@/components/common/PaneState'
import { saveGeneratedFile } from '@/platform/save-generated-file'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, FolderTree, RefreshCw, Save, Trash2, Upload } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField, TextAreaField, TextField } from '@/components/common/Field'
import { ListState } from '@/components/common/PaneState'
import { requestConfirm } from '@/lib/confirm-store'
import { useUnsavedGuard } from '@/lib/unsaved-guard'
import type { FeedSyncAccount, FeedSyncProvider, FeedSyncSyncResult } from '@/contracts/r21'
import { getR21Bridge } from '@/platform/r21-bridge'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { CheckField } from '../../SettingsDialog'

const SKIPPED_TEXT: Record<NonNullable<FeedSyncSyncResult['skippedReason']>, I18nKey> = {
  disabled: 'r43.feedSync.skippedDisabled',
  cooldown: 'r43.feedSync.skippedCooldown',
  missing_secret: 'r43.feedSync.skippedMissingSecret',
  canceled: 'r43.feedSync.skippedCanceled',
}

/** R21：FreshRSS / Miniflux 自托管同步面板 + OPML 2.0 嵌套文件夹树导入导出。 */
export function FeedSyncOpmlPanel() {
  const { t, locale } = useI18n()
  const [accounts, setAccounts] = useState<FeedSyncAccount[]>([])
  const [provider, setProvider] = useState<FeedSyncProvider>('freshrss')
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [allowLan, setAllowLan] = useState(false)
  const [status, setStatus] = useState('')
  const [opmlStatus, setOpmlStatus] = useState('')
  const [syncingId, setSyncingId] = useState('')
  const [saving, setSaving] = useState(false)
  /** Id of the account being filled in. Kept until everything is saved, so a retry updates the same account. */
  const draftId = useRef('')
  const savingNow = useRef(false)
  const [opmlXml, setOpmlXml] = useState('')
  const [loadFailed, setLoadFailed] = useState(false)
  const [urlError, setUrlError] = useState<string>()
  useUnsavedGuard(t('r21.feedSync.title'), [name, baseUrl, username, password, opmlXml].some((value) => value.trim()))

  const loadAccounts = useCallback(async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    try {
      setAccounts(await bridge.feedSync.listAccounts())
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    }
  }, [])

  useEffect(() => {
    void loadAccounts()
  }, [loadAccounts])

  const saveAccount = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    if (!/^https?:\/\//i.test(baseUrl.trim())) {
      setUrlError(t('r21.feedSync.invalidUrl'))
      return
    }
    if (savingNow.current) return
    savingNow.current = true
    setSaving(true)
    draftId.current ||= crypto.randomUUID()
    let accountSaved = false
    try {
      const saved = await bridge.feedSync.saveAccount({
        id: draftId.current,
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
      accountSaved = true
      const secret = password.trim()
      if (secret) {
        const stored = await bridge.feedSync.saveSecret(saved.account.id, provider === 'miniflux' ? { apiToken: secret } : { password: secret })
        if (!stored.ok) {
          setStatus(t('r43.feedSync.secretFailed', { reason: stored.error ?? t('r21.feedSync.saveFailed') }))
          return
        }
      }
      draftId.current = ''
      setName('')
      setBaseUrl('')
      setUsername('')
      setPassword('')
      setAllowLan(false)
      setStatus(t('r21.feedSync.saved'))
    } catch {
      setStatus(accountSaved ? t('r43.feedSync.secretFailed', { reason: t('r21.feedSync.saveFailed') }) : t('r21.feedSync.saveFailed'))
    } finally {
      savingNow.current = false
      setSaving(false)
      await loadAccounts()
    }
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
          : (res.error ?? (res.skippedReason ? t(SKIPPED_TEXT[res.skippedReason]) : t('r21.feedSync.syncFailed'))),
      )
      await loadAccounts()
    } catch {
      setStatus(t('r21.feedSync.syncFailed'))
    } finally {
      setSyncingId('')
    }
  }

  const removeAccount = async ({ id, name, syncedGroupCount }: FeedSyncAccount) => {
    const bridge = getR21Bridge()
    if (!bridge || !await requestConfirm({
      title: t('r31.confirm.deleteAccountTitle', { name }),
      body: syncedGroupCount
        ? `${t('r31.confirm.deleteAccountBody')}\n${t('r43.feedSync.groupsKept', { count: syncedGroupCount })}`
        : t('r31.confirm.deleteAccountBody'),
      confirmLabel: t('r21.feedSync.remove'), danger: true,
    })) return
    if (draftId.current === id) draftId.current = ''
    try {
      await bridge.feedSync.deleteAccount(id)
    } catch {
      setStatus(t('r43.feedSync.deleteFailed'))
    }
    await loadAccounts()
  }

  const importOpml = async () => {
    const bridge = getR21Bridge()
    if (!bridge || !opmlXml.trim()) return
    const res = await bridge.opml.importTree(opmlXml)
    setOpmlStatus(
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
      setOpmlStatus('')
      const result = await saveGeneratedFile('glassnews-subscriptions.opml', res.xml)
      if (result === 'canceled') return
      if (result === 'failed') return setOpmlStatus(t('r21.opml.exportFailed'))
      setOpmlStatus(t('r21.opml.exported'))
    } else {
      setOpmlStatus(res.error ?? t('r21.opml.exportFailed'))
    }
  }

  return (
    <section aria-label={t('r21.feedSync.title')} data-r21-feed-sync="" className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r21.feedSync.title')}</h3>
          <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{t('r21.feedSync.desc')}</p>
        </div>
      </div>

      {loadFailed ? (
        <ListState kind="error" title={t('r31.sources.accountsFailed')} action={<EditorialButton onClick={() => void loadAccounts()}>{t('common.retry')}</EditorialButton>}>
          {t('r31.state.localReadHint')}
        </ListState>
      ) : accounts.length === 0 ? (
        <StateLine kind="empty" title={t('r21.feedSync.empty')} />
      ) : (
        <ul className="space-y-1.5">
          {accounts.map((account) => (
            <li key={account.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
              <div className="min-w-0">
                <div className="gn-caption truncate font-medium text-[var(--ink)]">
                  {account.name} · {account.provider === 'miniflux' ? t('r21.feedSync.miniflux') : t('r21.feedSync.freshrss')}
                </div>
                <div className="gn-meta truncate text-[var(--ink-muted)]">
                  {account.baseUrl} · {account.lastSuccessAt ? t('r21.feedSync.syncedAt', { time: new Date(account.lastSuccessAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }) }) : t('r21.feedSync.neverSynced')} · {account.hasSecretConfigured ? t('r21.feedSync.secretConfigured') : t('r21.feedSync.secretMissing')}
                </div>
                {account.lastError && <div className="gn-meta break-words text-[var(--vermilion)]">{t('r43.feedSync.lastError', { reason: account.lastError })}</div>}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <EditorialButton variant="secondary" size="sm" icon={<RefreshCw size={14} className={syncingId === account.id ? 'animate-spin' : undefined} />} disabled={syncingId === account.id} onClick={() => void syncNow(account.id)}>
                  {syncingId === account.id ? t('r21.feedSync.syncing') : t('r21.feedSync.syncNow')}
                </EditorialButton>
                <EditorialButton type="button" aria-label={t('r21.feedSync.remove')} title={t('r21.feedSync.remove')} variant="icon" className="size-7" onClick={() => void removeAccount(account)}>
                  <Trash2 size={14} aria-hidden />
                </EditorialButton>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="grid items-start gap-3 sm:grid-cols-2">
        <SelectField label={t('r21.feedSync.provider')} value={provider} onChange={setProvider}
          options={[{ value: 'freshrss', label: t('r21.feedSync.freshrss') }, { value: 'miniflux', label: t('r21.feedSync.miniflux') }]} />
        <TextField label={t('r21.feedSync.name')} value={name} onChange={setName} />
        <TextField label={t('r21.feedSync.baseUrl')} value={baseUrl} error={urlError} placeholder="https://rss.example.com"
          onChange={(value) => { setBaseUrl(value); setUrlError(undefined) }} />
        <TextField label={t('r21.feedSync.username')} value={username} autoComplete="off" onChange={setUsername} />
        <TextField type="password" autoComplete="off" label={t('r21.feedSync.apiToken')} value={password} onChange={setPassword} />
      </div>
      <CheckField checked={allowLan} onChange={setAllowLan}>{t('r21.feedSync.allowLan')}</CheckField>
      <div className="flex flex-wrap items-center gap-1.5">
        <EditorialButton variant="primary" size="sm" icon={<Save size={14} />} disabled={saving} onClick={() => void saveAccount()}>{saving ? t('settings.saving') : t('r21.feedSync.add')}</EditorialButton>
        {status && <p className="gn-meta min-w-0 flex-1 break-words text-[var(--ink-muted)]" role="status" data-feed-sync-status="">{status}</p>}
      </div>

      <div className="space-y-2 border-t border-[var(--rule)] pt-3">
        <div className="flex items-center gap-1.5">
          <FolderTree size={14} className="text-[var(--accent)]" aria-hidden />
          <div>
            <h4 className="gn-caption font-semibold text-[var(--ink)]">{t('r21.opml.title')}</h4>
            <p className="gn-meta text-[var(--ink-muted)]">{t('r21.opml.desc')}</p>
          </div>
        </div>
        <TextAreaField label={t('r21.opml.title')} labelHidden placeholder={t('r21.opml.placeholder')} value={opmlXml} onChange={setOpmlXml} />
        <div className="flex flex-wrap items-center gap-1.5">
          <EditorialButton variant="secondary" size="sm" icon={<Upload size={14} />} disabled={!opmlXml.trim()} onClick={() => void importOpml()}>{t('r21.opml.import')}</EditorialButton>
          <EditorialButton variant="secondary" size="sm" icon={<Download size={14} />} onClick={() => void exportOpml()}>{t('r21.opml.export')}</EditorialButton>
        </div>
      </div>
      {opmlStatus && <p className="gn-meta text-[var(--ink-muted)]" role="status">{opmlStatus}</p>}
    </section>
  )
}
