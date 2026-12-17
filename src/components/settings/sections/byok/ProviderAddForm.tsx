import { EditorialButton } from '@/components/common/EditorialButton'
import type { ProviderListController } from './useProviderListController'

export function ProviderAddForm({ c }: { c: ProviderListController }) {
  const {
    t,
    newName,
    setNewName,
    newBaseUrl,
    setNewBaseUrl,
    newKind,
    setNewKind,
    newModels,
    setNewModels,
    handleAddProvider,
    setAddingProvider,
    addError,
  } = c
  return (
          <div className="mt-3 space-y-2.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-4">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                aria-label={t('settings.newModelServiceName')}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t('settings.nameEGSiliconFlow')}
                className="gn-input gn-caption h-8"
              />
              <input
                type="url"
                aria-label={t('settings.newModelServiceInterfaceAddress')}
                value={newBaseUrl}
                onChange={(e) => setNewBaseUrl(e.target.value)}
                placeholder="https://api.example.com/v1"
                className="gn-input gn-meta h-8 font-mono"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="gn-meta flex items-center gap-1.5 text-[var(--ink-subtle)]">{t('settings.protocol')}<select
                  aria-label={t('settings.newModelServiceAgreement')}
                  value={newKind}
                  onChange={(e) => setNewKind(e.target.value as 'openai-compatible' | 'anthropic')}
                  className="gn-input gn-meta h-8 cursor-pointer"
                >
                  <option value="openai-compatible">{t('settings.openaiCompatible')}</option>
                  <option value="anthropic">{t('settings.claudeNative')}</option>
                </select>
              </label>
              <input
                type="text"
                aria-label={t('settings.modelList')}
                value={newModels}
                onChange={(e) => setNewModels(e.target.value)}
                placeholder={t('settings.availableModelIdsSeparatedBy')}
                className="gn-input gn-meta h-8 min-w-[240px] flex-1 font-mono"
              />
              <EditorialButton variant="primary" size="sm" onClick={handleAddProvider}>{t('settings.confirmToAdd')}</EditorialButton>
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() => setAddingProvider(false)}
              >{t('common.cancel')}</EditorialButton>
            </div>
            {addError && (
              <div role="alert" className="gn-meta text-[var(--vermilion)]">
                {addError}
              </div>
            )}
          </div>
  )
}
