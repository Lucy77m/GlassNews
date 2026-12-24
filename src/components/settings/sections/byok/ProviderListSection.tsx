import { Plus } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { PlatformStorageBackend } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import type { CredentialSummaryView } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import { ProviderAddForm } from './ProviderAddForm'
import { ProviderRowCard } from './ProviderRowCard'
import { useProviderListController } from './useProviderListController'

export function ProviderListSection({
  settings,
  credentials,
  storageBackend,
  onToast,
}: {
  settings: SettingsV1
  credentials: Record<string, CredentialSummaryView>
  storageBackend: PlatformStorageBackend
  onToast: ToastFn
}) {
  const c = useProviderListController({ settings, storageBackend, onToast })
  const { t, byok, addingProvider, setAddingProvider, setAddError } = c

  return (
      <section data-settings-anchor="byok-providers" aria-label={t('settings.modelServiceList')}>
        <div className="flex items-center justify-between border-b border-[var(--rule-strong)] pb-2">
          <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('settings.modelServiceList2')}{byok.providers.length})
          </h2>
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Plus size={13} />}
            onClick={() => {
              setAddError(null)
              setAddingProvider((v) => !v)
            }}
            className="text-[var(--accent)]"
          >{t('settings.addModelService')}</EditorialButton>
        </div>

        {addingProvider && <ProviderAddForm c={c} />}

        <div className="divide-y divide-[var(--rule)]">
          {byok.providers.map((provider) => (
            <ProviderRowCard
              key={provider.id}
              provider={provider}
              cred={credentials[provider.id]}
              c={c}
            />
          ))}
        </div>
      </section>
  )
}
