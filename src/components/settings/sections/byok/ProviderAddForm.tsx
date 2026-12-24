import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField, TextField } from '@/components/common/Field'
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
    addErrors,
    setAddErrors,
  } = c
  return (
    <div className="mt-3 space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-4">
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <TextField label={t('settings.newModelServiceName')} value={newName} error={addErrors.name} placeholder={t('settings.nameEGSiliconFlow')}
          onChange={(value) => { setNewName(value); setAddErrors((prev) => ({ ...prev, name: undefined })) }} />
        <TextField type="url" label={t('settings.newModelServiceInterfaceAddress')} value={newBaseUrl} error={addErrors.baseUrl} placeholder="https://api.example.com/v1"
          onChange={(value) => { setNewBaseUrl(value); setAddErrors((prev) => ({ ...prev, baseUrl: undefined })) }} />
        <SelectField label={t('settings.newModelServiceAgreement')} value={newKind} onChange={setNewKind}
          options={[{ value: 'openai-compatible', label: t('settings.openaiCompatible') }, { value: 'anthropic', label: t('settings.claudeNative') }]} />
        <TextField label={t('settings.modelList')} value={newModels} onChange={setNewModels} placeholder={t('settings.availableModelIdsSeparatedBy')} />
      </div>
      <div className="flex justify-end gap-2">
        <EditorialButton size="md" onClick={() => setAddingProvider(false)}>{t('common.cancel')}</EditorialButton>
        <EditorialButton size="md" variant="primary" onClick={handleAddProvider}>{t('settings.confirmToAdd')}</EditorialButton>
      </div>
    </div>
  )
}
