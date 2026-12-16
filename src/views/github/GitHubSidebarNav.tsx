import { GITHUB_FIELDS, GITHUB_LANGUAGES } from '@/contracts/github'
import { useI18n } from '@/i18n/useI18n'

export function GitHubSidebarNav({ language, topic, onLanguage, onTopic }: {
  language: string
  topic: string
  onLanguage: (language: string) => void
  onTopic: (topic: string) => void
}) {
  const { t } = useI18n()
  return (
    <nav aria-label={t('github.githubFilter')} className="gn-caption space-y-4">
      <label className="block px-2 font-semibold">{t('github.commonlyUsedLanguages')}<select value={language} onChange={(event) => onLanguage(event.target.value)}
          className="gn-github-input mt-2 block w-full" aria-label={t('github.githubLanguage')}>
          <option value="">{t('github.allLanguages')}</option>
          {GITHUB_LANGUAGES.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
      <div role="group" aria-label={t('github.popularAreas')} className="space-y-1">
        <h2 className="px-2 pb-1 font-semibold">{t('github.popularAreas')}</h2>
        {([['', 'github.field.all'], ...GITHUB_FIELDS] as const).map(([key, label]) => (
          <button type="button" key={key} aria-pressed={topic === key}
            onClick={() => onTopic(key)} className="gn-github-filter block w-full px-2 py-1.5 text-left">
            {t(label)}
          </button>
        ))}
      </div>
    </nav>
  )
}
