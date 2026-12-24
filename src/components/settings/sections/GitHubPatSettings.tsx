import { useState, type FormEvent } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { TextField } from '@/components/common/Field'
import { useUnsavedGuard } from '@/lib/unsaved-guard'
import { getPlatformAdapter } from '@/platform'
import { removeProviderCredential, setProviderCredential, useDesktopSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'

const PAT_KEY = 'github-pat'

export function GitHubPatSettings() {
  const { t } = useI18n()
  
  const masked = useDesktopSettings().credentials[PAT_KEY]?.masked
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState(false)
  const adapter = getPlatformAdapter()
  useUnsavedGuard('GitHub PAT', draft !== '')

  if (!adapter.desktop?.github) return null

  async function save(event: FormEvent) {
    event.preventDefault()
    setPending(true)
    try {
      const result = await setProviderCredential(PAT_KEY, draft)
      if (!result.ok) {
        setStatus(result.error ?? t('settings.savingFailedPleaseTryAgain'))
        return
      }
      setDraft('')
      setStatus(t('settings.savedEncrypted'))
    } catch {
      setStatus(t('settings.savingFailedPleaseTryAgain'))
    } finally {
      setPending(false)
    }
  }

  async function clear() {
    setPending(true)
    try {
      await removeProviderCredential(PAT_KEY)
      setDraft('')
      setStatus(t('settings.cleared'))
    } catch {
      setStatus(t('settings.clearingFailedPleaseCheckThe'))
    } finally {
      setPending(false)
    }
  }

  return (
    <details className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3">
      <summary className="gn-ui cursor-pointer font-semibold">{t('settings.githubSearchQuotaOptional')}</summary>
      <p className="gn-caption mt-2 text-[var(--ink-muted)]">{t('settings.publicWarehousesCanBeSearched')}</p>
      <form onSubmit={(event) => void save(event)} className="mt-3 flex flex-wrap items-center gap-2">
        <TextField type="password" label="GitHub PAT" labelHidden autoComplete="new-password" spellCheck={false} maxLength={512}
          value={draft} placeholder={masked || t('settings.enterPat')} onChange={setDraft} className="min-w-0 flex-1" />
        <EditorialButton type="submit" size="md" disabled={!draft.trim() || pending}>{t('settings.savePat')}</EditorialButton>
        {masked && <EditorialButton size="md" disabled={pending} onClick={() => void clear()}>{t('settings.clearPat')}</EditorialButton>}
      </form>
      {status && <p role="status" className="gn-caption mt-2">{status}</p>}
    </details>
  )
}
