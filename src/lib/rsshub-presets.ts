export interface RsshubRouteTemplate {
  id: string
  label: string
  routeTemplate: string
  placeholder: string
  hint: string
  quickSamples?: Array<{ label: string; param: string }>
}

export const RSSHUB_ROUTE_TEMPLATES: RsshubRouteTemplate[] = [
  {
    id: 'twitter-user',
    label: 'X (Twitter) 账号',
    routeTemplate: '/twitter/user/{param}',
    placeholder: 'OpenAI 或 AnthropicAI',
    hint: '填入 X 用户名（不含 @），适合追踪海外 AI 实验室与研究者动态',
    quickSamples: [
      { label: 'OpenAI', param: 'OpenAI' },
      { label: 'AnthropicAI', param: 'AnthropicAI' },
      { label: 'GoogleDeepMind', param: 'GoogleDeepMind' },
      { label: 'deepseek_ai', param: 'deepseek_ai' },
      { label: 'elonmusk', param: 'elonmusk' },
    ],
  },
  {
    id: 'bilibili-user',
    label: 'B站 UP 主视频',
    routeTemplate: '/bilibili/user/video/{param}',
    placeholder: 'UP 主 UID（纯数字）',
    hint: '填入 B 站空间 URL 中的数字 UID',
  },
  {
    id: 'github-release',
    label: 'GitHub Release',
    routeTemplate: '/github/release/{param}',
    placeholder: 'owner/repo，如 openai/codex',
    hint: '填入仓库路径 owner/repo，订阅版本发布',
    quickSamples: [
      { label: 'ollama/ollama', param: 'ollama/ollama' },
      { label: 'vllm-project/vllm', param: 'vllm-project/vllm' },
    ],
  },
  {
    id: 'reddit',
    label: 'Reddit · 文娱、音乐与体育',
    routeTemplate: '/reddit/subreddit/{param}',
    placeholder: 'hiphopheads',
    hint: '使用自备 RSSHub 实例，部分网络会限流或拒绝访问',
    quickSamples: ['popculturechat', 'hiphopheads', 'Music', 'movies', 'entertainment', 'nba', 'soccer', 'technology', 'worldnews'].map(param => ({ label: 'r/' + param, param })),
  },
  {
    id: 'youtube',
    label: 'YouTube · 频道',
    routeTemplate: '/youtube/channel/{param}',
    placeholder: 'UC 开头的频道 ID',
    hint: '例如 UCBR8-60-B28hp2BmDPdntcQ',
  },
  {
    id: 'douban',
    label: '豆瓣 · 小组',
    routeTemplate: '/douban/group/{param}',
    placeholder: '小组 ID',
    hint: '例如 25030，仅限公开内容',
  },
  {
    id: 'custom-path',
    label: '自定义 RSSHub 路径',
    routeTemplate: '/{param}',
    placeholder: '如 zhihu/hot 或 cls/telegraph',
    hint: '直接填入外部 RSSHub 路由路径',
  },
]

export function buildRsshubRouteUrl(
  baseUrl: string,
  routeTemplate: string,
  rawParam: string,
): string | null {
  const trimmedBase = baseUrl.trim()
  const trimmedParam = rawParam.trim().replace(/^@+/, '').replace(/^\/+|\/+$/g, '')
  if (!trimmedBase || !trimmedParam) return null
  if (trimmedParam.includes('..') || /[\s?#\\]/.test(trimmedParam)) return null

  let parsedBase: URL
  try {
    parsedBase = new URL(trimmedBase)
  } catch {
    return null
  }
  if (parsedBase.protocol !== 'http:' && parsedBase.protocol !== 'https:') return null

  const encodedParam = trimmedParam
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  const relativeRoute = routeTemplate.replace('{param}', encodedParam).replace(/^\/+/, '')
  const normalizedBase = `${parsedBase.origin}${parsedBase.pathname.replace(/\/+$/, '')}/`

  try {
    return new URL(relativeRoute, normalizedBase).toString()
  } catch {
    return null
  }
}
