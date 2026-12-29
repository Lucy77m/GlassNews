import { GITHUB_FIELDS, GITHUB_LANGUAGES } from '@/contracts/github'
import { SelectField } from '@/components/common/Field'
import { useI18n } from '@/i18n/useI18n'

export function GitHubSidebarNav({ language, topic, onLanguage, onTopic }: {
  language: string
  topic: string
  onLanguage: (language: string) => void
  onTopic: (topic: string) => void
}) {
  const { t } = useI18n()
  const fields = [['', 'github.field.all'], ...GITHUB_FIELDS] as const
  return (
    <nav aria-label={t('github.githubFilter')} className="gn-caption space-y-4">
      <div className="px-2">
        <h2 className="pb-1 font-semibold">{t('github.commonlyUsedLanguages')}</h2>
        <SelectField size="sm" labelHidden label={t('github.githubLanguage')} value={language} onChange={onLanguage}
          options={[{ value: '', label: t('github.allLanguages') }, ...GITHUB_LANGUAGES.map((name) => ({ value: name as string, label: name }))]} />
      </div>
      <div role="group" aria-label={t('github.popularAreas')} className="space-y-1">
        <h2 className="px-2 pb-1 font-semibold">{t('github.popularAreas')}</h2>
        <div className="px-2 min-[1280px]:hidden">
          <SelectField size="sm" labelHidden label={t('github.popularAreas')} value={topic} onChange={onTopic}
            options={fields.map(([value, label]) => ({ value, label: t(label) }))} />
        </div>
        <div className="space-y-1 max-[1280px]:hidden">
          {fields.map(([key, label]) => (
            <button type="button" key={key} aria-pressed={topic === key}
              onClick={() => onTopic(key)} className="gn-view-tab block w-full text-left">
              {t(label)}
            </button>
          ))}
        </div>
      </div>
    </nav>
  )
}
