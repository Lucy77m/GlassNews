
import { tr } from '@/i18n/runtime'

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
    get label() { return tr('common.xTwitterAccount') },
    routeTemplate: '/twitter/user/{param}',
    get placeholder() { return tr('common.openaiOrAnthropicai') },
    get hint() { return tr('common.enterTheXUsernameExcluding') },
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
    get label() { return tr('common.stationBUpMainVideo') },
    routeTemplate: '/bilibili/user/video/{param}',
    get placeholder() { return tr('common.upPrimaryUidPureNumeric') },
    get hint() { return tr('common.fillInTheNumericUid') },
  },
  {
    id: 'github-release',
    label: 'GitHub Release',
    routeTemplate: '/github/release/{param}',
    get placeholder() { return tr('common.ownerRepoSuchAsOpenai') },
    get hint() { return tr('common.fillInTheWarehousePath') },
    quickSamples: [
      { label: 'ollama/ollama', param: 'ollama/ollama' },
      { label: 'vllm-project/vllm', param: 'vllm-project/vllm' },
    ],
  },
  {
    id: 'reddit',
    get label() { return tr('common.redditEntertainmentMusicSports') },
    routeTemplate: '/reddit/subreddit/{param}',
    placeholder: 'hiphopheads',
    get hint() { return tr('common.whenUsingYourOwnRsshub') },
    quickSamples: ['popculturechat', 'hiphopheads', 'Music', 'movies', 'entertainment', 'nba', 'soccer', 'technology', 'worldnews'].map(param => ({ label: 'r/' + param, param })),
  },
  {
    id: 'youtube',
    get label() { return tr('common.youtubeChannel') },
    routeTemplate: '/youtube/channel/{param}',
    get placeholder() { return tr('common.channelIdStartingWithUc') },
    get hint() { return tr('common.forExampleUcbr860B28hp2bmdpdntcq') },
  },
  {
    id: 'douban',
    get label() { return tr('common.doubanGroup') },
    routeTemplate: '/douban/group/{param}',
    get placeholder() { return tr('common.teamId') },
    get hint() { return tr('common.example25030PublicContentOnly') },
  },
  {
    id: 'custom-path',
    get label() { return tr('common.customRsshubPath') },
    routeTemplate: '/{param}',
    get placeholder() { return tr('common.suchAsZhihuHotOr') },
    get hint() { return tr('common.directlyFillInTheExternal') },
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
