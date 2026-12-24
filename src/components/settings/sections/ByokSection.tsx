import { ShieldCheck } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import type { PlatformStorageBackend } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import type { CredentialSummaryView } from '@/settings/store'
import { ModelBudgets } from './ModelBudgets'
import { ProviderListSection } from './byok/ProviderListSection'
import { SlotSettingsSection } from './byok/SlotSettingsSection'
import { TranslationEngineSection } from './byok/TranslationEngineSection'
import { useI18n } from '@/i18n/useI18n'

type ByokSectionProps = {
  settings: SettingsV1
  credentials: Record<string, CredentialSummaryView>
  storageBackend: PlatformStorageBackend
  onToast: ToastFn
}

export function ByokSection({ settings, credentials, storageBackend, onToast }: ByokSectionProps) {
  const { t } = useI18n()
  return (
    <div className="space-y-7">
      <div className="gn-caption flex items-start gap-2.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3 leading-[1.6] text-[var(--ink-muted)]">
        <ShieldCheck size={16} className="mt-0.5 shrink-0 text-[var(--pine)]" />
        <div>
          <strong className="font-semibold text-[var(--ink)]">{t('settings.theKeyIsOnlySaved')}</strong>
          {storageBackend === 'electron-ipc'
            ? t('settings.apiKeysAreStoredEncrypted')
            : t('settings.currentlyInBrowserPreviewMode')}
        </div>
      </div>
      <ProviderListSection settings={settings} credentials={credentials} storageBackend={storageBackend} onToast={onToast} />
      <SlotSettingsSection settings={settings} />
      <TranslationEngineSection settings={settings} credentials={credentials} storageBackend={storageBackend} onToast={onToast} />
      <ModelBudgets byok={settings.byok} />
    </div>
  )
}
