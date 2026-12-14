import { GITHUB_FIELDS, GITHUB_LANGUAGES } from '@/contracts/github'

export function GitHubSidebarNav({ language, topic, onLanguage, onTopic }: {
  language: string
  topic: string
  onLanguage: (language: string) => void
  onTopic: (topic: string) => void
}) {
  return (
    <nav aria-label="GitHub 筛选" className="gn-caption space-y-4">
      <label className="block px-2 font-semibold">
        常用语言
        <select value={language} onChange={(event) => onLanguage(event.target.value)}
          className="gn-github-input mt-2 block w-full" aria-label="GitHub 语言">
          <option value="">全部语言</option>
          {GITHUB_LANGUAGES.map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
      <div role="group" aria-label="热门领域" className="space-y-1">
        <h2 className="px-2 pb-1 font-semibold">热门领域</h2>
        {[['', '全部领域'], ...GITHUB_FIELDS].map(([key, label]) => (
          <button type="button" key={key} aria-pressed={topic === key}
            onClick={() => onTopic(key)} className="gn-github-filter block w-full px-2 py-1.5 text-left">
            {label}
          </button>
        ))}
      </div>
    </nav>
  )
}
