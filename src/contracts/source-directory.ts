import type { NetworkMode, TopicCategory } from './glassnews'
import type { GlobalRssPreset } from './rss-catalog'
import type { SourcePackId } from './source-packs'

/* i18n-exempt-start: Chinese outlet names and directory descriptions are static catalog data */
export type SourceCapability = 'comments' | 'podcast' | 'fulltext' | 'official'
export type SourceDirectoryLanguage = 'zh' | 'en' | 'ja' | 'ko'

export interface SourceDirectoryEntry {
  id: string
  label: string
  url: string
  description: string
  networkTier: NetworkMode
  category: Exclude<TopicCategory, 'all'>
  language: SourceDirectoryLanguage
  packId?: SourcePackId
  capabilities: SourceCapability[]
}

/**
 * 本地静态只读精选报刊目录。
 * 全部为经实网只读探针（pnpm probe:sources --json）校验通过的 HTTPS 公开源；
 * 订阅写入既有 cnRssPresets / globalRssPresets / customRssUrls，不做运行时抓取。
 */
export const SOURCE_DIRECTORY: SourceDirectoryEntry[] = [
  // ── cn-tech-indie ────────────────────────────────────────────────
  {
    id: 'dir-cn-solidot',
    label: 'Solidot 奇客',
    url: 'https://www.solidot.org/index.rss',
    description: '科技奇客与极客新闻，偏工程、开源与数码。',
    networkTier: 'cn-direct',
    category: 'tech',
    language: 'zh',
    packId: 'cn-tech-indie',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-leiphone',
    label: '雷锋网',
    url: 'https://www.leiphone.com/feed',
    description: '人工智能、硬件与科技产业报道。',
    networkTier: 'cn-direct',
    category: 'tech',
    language: 'zh',
    packId: 'cn-tech-indie',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-dgtle',
    label: '数字尾巴',
    url: 'https://www.dgtle.com/rss/dgtle.xml',
    description: '数码产品体验与数字生活方式社区。',
    networkTier: 'cn-direct',
    category: 'tech',
    language: 'zh',
    packId: 'cn-tech-indie',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-appinn',
    label: '小众软件',
    url: 'https://www.appinn.com/feed/',
    description: '小众软件与效率工具推荐。',
    networkTier: 'cn-direct',
    category: 'tech',
    language: 'zh',
    packId: 'cn-tech-indie',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-cnblogs',
    label: '博客园',
    url: 'https://feed.cnblogs.com/blog/sitehome/rss',
    description: '博客园首页技术博客精选。',
    networkTier: 'cn-direct',
    category: 'tech',
    language: 'zh',
    packId: 'cn-tech-indie',
    capabilities: ['fulltext'],
  },
  // ── cn-business-macro ────────────────────────────────────────────
  {
    id: 'dir-cn-jiemian',
    label: '界面新闻',
    url: 'https://a.jiemian.com/index.php?m=article&a=rss',
    description: '商业、公司与财经深度报道。',
    networkTier: 'cn-direct',
    category: 'finance',
    language: 'zh',
    packId: 'cn-business-macro',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-tmtpost',
    label: '钛媒体',
    url: 'https://www.tmtpost.com/feed',
    description: '科技商业与产业观察。',
    networkTier: 'cn-direct',
    category: 'finance',
    language: 'zh',
    packId: 'cn-business-macro',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-cyzone',
    label: '创业邦',
    url: 'https://www.cyzone.cn/rss/',
    description: '创业投资、创投融资与新商业报道。',
    networkTier: 'cn-direct',
    category: 'finance',
    language: 'zh',
    packId: 'cn-business-macro',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-chinanews-finance',
    label: '中新网财经',
    url: 'https://www.chinanews.com.cn/rss/finance.xml',
    description: '中国新闻网财经频道。',
    networkTier: 'cn-direct',
    category: 'finance',
    language: 'zh',
    packId: 'cn-business-macro',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-chinanews-world',
    label: '中新网国际',
    url: 'https://www.chinanews.com.cn/rss/world.xml',
    description: '中国新闻网国际新闻频道。',
    networkTier: 'cn-direct',
    category: 'society',
    language: 'zh',
    packId: 'cn-business-macro',
    capabilities: ['fulltext'],
  },
  // ── cn-culture-community ─────────────────────────────────────────
  {
    id: 'dir-cn-douban-movie',
    label: '豆瓣影评',
    url: 'https://www.douban.com/feed/review/movie',
    description: '豆瓣用户电影长评（公开 RSS）。',
    networkTier: 'cn-direct',
    category: 'culture',
    language: 'zh',
    packId: 'cn-culture-community',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-douban-book',
    label: '豆瓣书评',
    url: 'https://www.douban.com/feed/review/book',
    description: '豆瓣用户读书长评（公开 RSS）。',
    networkTier: 'cn-direct',
    category: 'culture',
    language: 'zh',
    packId: 'cn-culture-community',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-chinanews-culture',
    label: '中新网文化',
    url: 'https://www.chinanews.com.cn/rss/culture.xml',
    description: '中国新闻网文化频道。',
    networkTier: 'cn-direct',
    category: 'culture',
    language: 'zh',
    packId: 'cn-culture-community',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-chinanews-life',
    label: '中新网生活',
    url: 'https://www.chinanews.com.cn/rss/life.xml',
    description: '中国新闻网生活频道。',
    networkTier: 'cn-direct',
    category: 'culture',
    language: 'zh',
    packId: 'cn-culture-community',
    capabilities: ['fulltext'],
  },
  // ── 国内其他实测可用源 ────────────────────────────────────────────
  {
    id: 'dir-cn-ithome',
    label: 'IT之家',
    url: 'https://www.ithome.com/rss/',
    description: '科技数码与互联网新闻。',
    networkTier: 'cn-direct',
    category: 'tech',
    language: 'zh',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-cnbeta',
    label: 'cnBeta',
    url: 'https://www.cnbeta.com.tw/backend.php',
    description: '中文科技与互联网产业资讯。',
    networkTier: 'cn-direct',
    category: 'tech',
    language: 'zh',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-qbitai',
    label: '量子位',
    url: 'https://www.qbitai.com/feed',
    description: '人工智能与前沿科技媒体。',
    networkTier: 'cn-direct',
    category: 'ai',
    language: 'zh',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-woshipm',
    label: '人人都是产品经理',
    url: 'https://www.woshipm.com/feed',
    description: '产品经理与互联网产品方法论。',
    networkTier: 'cn-direct',
    category: 'tech',
    language: 'zh',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-chinanews-scroll',
    label: '中新网滚动',
    url: 'https://www.chinanews.com.cn/rss/scroll-news.xml',
    description: '中国新闻网滚动快讯。',
    networkTier: 'cn-direct',
    category: 'society',
    language: 'zh',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-ftchinese',
    label: 'FT中文网',
    url: 'https://www.ftchinese.com/rss/feed',
    description: '英国《金融时报》中文网精选。',
    networkTier: 'cn-direct',
    category: 'finance',
    language: 'zh',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-ftchinese-news',
    label: 'FT中文网新闻',
    url: 'https://www.ftchinese.com/rss/news',
    description: 'FT中文网即时新闻。',
    networkTier: 'cn-direct',
    category: 'finance',
    language: 'zh',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-cn-eeo',
    label: '经济观察网',
    url: 'https://www.eeo.com.cn/rss.xml',
    description: '宏观经济与产业观察。',
    networkTier: 'cn-direct',
    category: 'finance',
    language: 'zh',
    capabilities: ['fulltext'],
  },
  // ── global-tech-engineering ──────────────────────────────────────
  {
    id: 'dir-gl-techcrunch',
    label: 'TechCrunch',
    url: 'https://techcrunch.com/feed/',
    description: '全球科技创业与投融资报道。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-tech-engineering',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-wired',
    label: 'Wired',
    url: 'https://www.wired.com/feed/rss',
    description: '科技、文化与未来趋势深度报道。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-tech-engineering',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-404media',
    label: '404 Media',
    url: 'https://www.404media.co/rss/',
    description: '独立科技调查与数字权利报道。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-tech-engineering',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-nvidia',
    label: 'NVIDIA Blog',
    url: 'https://blogs.nvidia.com/feed/',
    description: 'NVIDIA 官方博客：AI 计算与 GPU 生态。',
    networkTier: 'global',
    category: 'ai',
    language: 'en',
    packId: 'global-tech-engineering',
    capabilities: ['fulltext', 'official'],
  },
  {
    id: 'dir-gl-lwn',
    label: 'LWN.net',
    url: 'https://lwn.net/headlines/rss',
    description: 'Linux 内核与自由软件工程深度报道。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-tech-engineering',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-phoronix',
    label: 'Phoronix',
    url: 'https://www.phoronix.com/rss.php',
    description: 'Linux 硬件、驱动与性能测试。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-tech-engineering',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-devto',
    label: 'DEV Community',
    url: 'https://dev.to/feed',
    description: '开发者社区文章，支持公开评论抓取。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-tech-engineering',
    capabilities: ['comments', 'fulltext'],
  },
  // ── global-security-infra ────────────────────────────────────────
  {
    id: 'dir-gl-krebs',
    label: 'Krebs on Security',
    url: 'https://krebsonsecurity.com/feed/',
    description: '资深安全记者 Brian Krebs 的深度调查。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-security-infra',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-thn',
    label: 'The Hacker News',
    url: 'https://feeds.feedburner.com/TheHackersNews',
    description: '网络安全漏洞、攻击与防御资讯。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-security-infra',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-schneier',
    label: 'Schneier on Security',
    url: 'https://www.schneier.com/feed/atom/',
    description: '密码学家 Bruce Schneier 的安全评论。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-security-infra',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-trailofbits',
    label: 'Trail of Bits Blog',
    url: 'https://blog.trailofbits.com/feed/',
    description: '安全研究与工程团队的技术博客。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-security-infra',
    capabilities: ['fulltext', 'official'],
  },
  {
    id: 'dir-gl-googlesec',
    label: 'Google Security Blog',
    url: 'https://blog.google/security/rss/',
    description: 'Google 安全团队官方博客。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-security-infra',
    capabilities: ['fulltext', 'official'],
  },
  {
    id: 'dir-gl-githubblog',
    label: 'GitHub Blog',
    url: 'https://github.blog/feed/',
    description: 'GitHub 官方产品、工程与安全公告。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-security-infra',
    capabilities: ['fulltext', 'official'],
  },
  {
    id: 'dir-gl-rustblog',
    label: 'Rust Blog',
    url: 'https://blog.rust-lang.org/feed.xml',
    description: 'Rust 语言官方发布与路线公告。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-security-infra',
    capabilities: ['fulltext', 'official'],
  },
  {
    id: 'dir-gl-k8sblog',
    label: 'Kubernetes Blog',
    url: 'https://kubernetes.io/feed.xml',
    description: 'Kubernetes 官方工程与发布动态。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-security-infra',
    capabilities: ['fulltext', 'official'],
  },
  // ── global-world-design-gaming ───────────────────────────────────
  {
    id: 'dir-gl-scmp',
    label: 'South China Morning Post',
    url: 'https://www.scmp.com/rss/91/feed',
    description: '南华早报中国与亚洲要闻。',
    networkTier: 'global',
    category: 'society',
    language: 'en',
    packId: 'global-world-design-gaming',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-cna',
    label: 'Channel NewsAsia',
    url: 'https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml',
    description: '新加坡亚洲新闻台区域与国际新闻。',
    networkTier: 'global',
    category: 'society',
    language: 'en',
    packId: 'global-world-design-gaming',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-france24',
    label: 'France 24',
    url: 'https://www.france24.com/en/rss',
    description: '法国国际新闻台英文频道。',
    networkTier: 'global',
    category: 'society',
    language: 'en',
    packId: 'global-world-design-gaming',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-economist-finance',
    label: 'The Economist Finance & Economics',
    url: 'https://www.economist.com/finance-and-economics/rss.xml',
    description: '《经济学人》金融与经济栏目。',
    networkTier: 'global',
    category: 'finance',
    language: 'en',
    packId: 'global-world-design-gaming',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-smashing',
    label: 'Smashing Magazine',
    url: 'https://www.smashingmagazine.com/feed/',
    description: '前端设计、可访问性与 Web 工程。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    packId: 'global-world-design-gaming',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-dezeen',
    label: 'Dezeen',
    url: 'https://www.dezeen.com/feed/',
    description: '建筑与设计杂志。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    packId: 'global-world-design-gaming',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-pcgamer',
    label: 'PC Gamer',
    url: 'https://www.pcgamer.com/rss/',
    description: 'PC 游戏新闻与评测。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    packId: 'global-world-design-gaming',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-gematsu',
    label: 'Gematsu',
    url: 'https://www.gematsu.com/feed',
    description: '日系与全球游戏新闻。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    packId: 'global-world-design-gaming',
    capabilities: ['fulltext'],
  },
  // ── 全球科技与工程（目录补充） ─────────────────────────────────────
  {
    id: 'dir-gl-hnrss',
    label: 'Hacker News Frontpage',
    url: 'https://hnrss.org/frontpage',
    description: 'Hacker News 首页条目 RSS，支持公开评论抓取。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['comments'],
  },
  {
    id: 'dir-gl-osnews',
    label: 'OSNews',
    url: 'https://www.osnews.com/feed/',
    description: '操作系统与计算平台小众新闻。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-theregister',
    label: 'The Register',
    url: 'https://www.theregister.com/headlines.atom',
    description: '企业 IT、云计算与系统新闻。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-hackaday',
    label: 'Hackaday',
    url: 'https://hackaday.com/feed/',
    description: '硬件黑客、DIY 电子与工程文化。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-daringfireball',
    label: 'Daring Fireball',
    url: 'https://daringfireball.net/feeds/main',
    description: 'John Gruber 的苹果与科技评论。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-csstricks',
    label: 'CSS-Tricks',
    url: 'https://css-tricks.com/feed/',
    description: '前端 CSS 与 Web 开发技巧。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-webdev',
    label: 'web.dev',
    url: 'https://web.dev/feed.xml',
    description: 'Chrome 团队官方 Web 平台指南。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext', 'official'],
  },
  {
    id: 'dir-gl-infoq',
    label: 'InfoQ',
    url: 'https://feed.infoq.com/',
    description: '软件架构、DevOps 与工程实践。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-thenewstack',
    label: 'The New Stack',
    url: 'https://thenewstack.io/feed/',
    description: '云原生、平台工程与基础设施。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-thenextweb',
    label: 'The Next Web',
    url: 'https://thenextweb.com/feed/',
    description: '科技创业与数字文化。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-engadget',
    label: 'Engadget',
    url: 'https://www.engadget.com/rss.xml',
    description: '消费电子与数码评测。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-gizmodo',
    label: 'Gizmodo',
    url: 'https://gizmodo.com/feed',
    description: '科技、科学及消费文化。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-mashable',
    label: 'Mashable',
    url: 'https://mashable.com/feeds/rss/all',
    description: '数字文化与科技生活方式。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-hackernoon',
    label: 'HackerNoon',
    url: 'https://hackernoon.com/feed',
    description: '独立技术写作者社区。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-producthunt',
    label: 'Product Hunt',
    url: 'https://www.producthunt.com/feed',
    description: '新产品发布榜，支持公开评论抓取。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['comments'],
  },
  {
    id: 'dir-gl-androidpolice',
    label: 'Android Police',
    url: 'https://www.androidpolice.com/feed/',
    description: 'Android 生态与移动数码资讯。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-bleepingcomputer',
    label: 'BleepingComputer',
    url: 'https://www.bleepingcomputer.com/feed/',
    description: '恶意软件、漏洞与安全事件。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-darkreading',
    label: 'Dark Reading',
    url: 'https://www.darkreading.com/rss.xml',
    description: '企业网络安全资讯与分析。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['fulltext'],
  },
  // ── 全球 AI 与科研 ───────────────────────────────────────────────
  {
    id: 'dir-gl-marktechpost',
    label: 'MarkTechPost',
    url: 'https://www.marktechpost.com/feed/',
    description: '机器学习与 AI 工程资讯。',
    networkTier: 'global',
    category: 'ai',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-bair',
    label: 'Berkeley AI Research (BAIR)',
    url: 'https://bair.berkeley.edu/blog/feed.xml',
    description: '加州大学伯克利分校 AI 研究博客。',
    networkTier: 'global',
    category: 'ai',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-ahead-of-ai',
    label: 'Ahead of AI',
    url: 'https://magazine.sebastianraschka.com/feed',
    description: '机器学习与 AI 研究通讯（Sebastian Raschka）。',
    networkTier: 'global',
    category: 'ai',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-interconnects',
    label: 'Interconnects',
    url: 'https://www.interconnects.ai/feed',
    description: 'AI 研究与产业深度分析通讯（Nathan Lambert）。',
    networkTier: 'global',
    category: 'ai',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-mit-news-ai',
    label: 'MIT News · Artificial Intelligence',
    url: 'https://news.mit.edu/rss/topic/artificial-intelligence2',
    description: 'MIT 新闻办公室人工智能主题官方 RSS。',
    networkTier: 'global',
    category: 'ai',
    language: 'en',
    capabilities: ['fulltext', 'official'],
  },
  // ── 全球财经与世界 ───────────────────────────────────────────────
  {
    id: 'dir-gl-bloomberg-markets',
    label: 'Bloomberg Markets',
    url: 'https://feeds.bloomberg.com/markets/news.rss',
    description: '彭博市场新闻。',
    networkTier: 'global',
    category: 'finance',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-bloomberg-tech',
    label: 'Bloomberg Technology',
    url: 'https://feeds.bloomberg.com/technology/news.rss',
    description: '彭博科技产业新闻。',
    networkTier: 'global',
    category: 'finance',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-cnbc-top',
    label: 'CNBC Top News',
    url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html',
    description: 'CNBC 头条财经与市场新闻。',
    networkTier: 'global',
    category: 'finance',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-un-news',
    label: 'UN News',
    url: 'https://news.un.org/feed/subscribe/en/news/all/rss.xml',
    description: '联合国官方新闻。',
    networkTier: 'global',
    category: 'society',
    language: 'en',
    capabilities: ['fulltext', 'official'],
  },
  {
    id: 'dir-gl-guardian-sport',
    label: 'The Guardian Sport',
    url: 'https://www.theguardian.com/uk/sport/rss',
    description: '《卫报》体育频道。',
    networkTier: 'global',
    category: 'sports',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-cbc-sports',
    label: 'CBC Sports',
    url: 'https://www.cbc.ca/webfeed/rss/rss-sports',
    description: '加拿大广播公司体育新闻。',
    networkTier: 'global',
    category: 'sports',
    language: 'en',
    capabilities: ['fulltext'],
  },
  // ── 全球设计、文化与游戏 ─────────────────────────────────────────
  {
    id: 'dir-gl-designboom',
    label: 'Designboom',
    url: 'https://www.designboom.com/feed/',
    description: '工业设计、建筑与创意设计。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-colossal',
    label: 'Colossal',
    url: 'https://www.thisiscolossal.com/feed/',
    description: '当代艺术与视觉创意。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-archdaily',
    label: 'ArchDaily',
    url: 'https://www.archdaily.com/rss',
    description: '全球建筑项目与设计资讯。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-smithsonian',
    label: 'Smithsonian Magazine',
    url: 'https://www.smithsonianmag.com/rss/latest_articles/',
    description: '历史、科学、艺术与文化。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-atlasobscura',
    label: 'Atlas Obscura',
    url: 'https://www.atlasobscura.com/feeds/latest',
    description: '世界奇闻、地理与人文探索。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-gamedeveloper',
    label: 'Game Developer',
    url: 'https://www.gamedeveloper.com/rss.xml',
    description: '游戏开发技术与行业分析。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-rockpapershotgun',
    label: 'Rock Paper Shotgun',
    url: 'https://www.rockpapershotgun.com/feed',
    description: 'PC 游戏新闻与评论。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-ann',
    label: 'Anime News Network',
    url: 'https://www.animenewsnetwork.com/all/rss.xml',
    description: '动漫产业与作品新闻。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-gl-bandcamp',
    label: 'Bandcamp Daily',
    url: 'https://daily.bandcamp.com/feed',
    description: '独立音乐推荐与专题。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    capabilities: ['fulltext'],
  },
  // ── 播客音频 ─────────────────────────────────────────────────────
  {
    id: 'dir-pod-npr-upfirst',
    label: 'NPR Up First',
    url: 'https://feeds.npr.org/510318/podcast.xml',
    description: 'NPR 每日晨间新闻播客。',
    networkTier: 'global',
    category: 'society',
    language: 'en',
    capabilities: ['podcast'],
  },
  {
    id: 'dir-pod-talkpython',
    label: 'Talk Python To Me',
    url: 'https://talkpython.fm/episodes/rss',
    description: 'Python 开发者访谈播客。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['podcast'],
  },
  {
    id: 'dir-pod-dead-to-me',
    label: "You're Dead to Me",
    url: 'https://podcasts.files.bbci.co.uk/p07mdbhg.rss',
    description: 'BBC 历史喜剧播客，以幽默方式讲述历史人物与事件。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    capabilities: ['podcast'],
  },
  {
    id: 'dir-pod-99pi',
    label: '99% Invisible',
    url: 'https://feeds.99percentinvisible.org/99percentinvisible',
    description: '设计、建筑与日常事物的隐藏故事。',
    networkTier: 'global',
    category: 'culture',
    language: 'en',
    capabilities: ['podcast'],
  },
  {
    id: 'dir-pod-cortex',
    label: 'Cortex',
    url: 'https://www.relay.fm/cortex/feed',
    description: '效率工作与独立创作者播客。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['podcast'],
  },
  {
    id: 'dir-pod-twit',
    label: 'This Week in Tech',
    url: 'https://feeds.twit.tv/twit.xml',
    description: '每周科技产业圆桌播客。',
    networkTier: 'global',
    category: 'tech',
    language: 'en',
    capabilities: ['podcast'],
  },
  {
    id: 'dir-pod-uxcoffee',
    label: 'UX Coffee 设计咖',
    url: 'https://uxcoffee.typlog.io/feed/audio.xml',
    description: '中文设计、产品与科技访谈播客。',
    networkTier: 'global',
    category: 'tech',
    language: 'zh',
    capabilities: ['podcast'],
  },
  {
    id: 'dir-pod-typechat',
    label: '字谈字畅',
    url: 'https://www.thetype.com/typechat/feed/',
    description: 'The Type 出品的中文排版与字体设计播客。',
    networkTier: 'global',
    category: 'culture',
    language: 'zh',
    capabilities: ['podcast'],
  },
  {
    id: 'dir-pod-sv101',
    label: '硅谷101',
    url: 'https://feeds.fireside.fm/sv101/rss',
    description: '中文科技与硅谷产业访谈播客。',
    networkTier: 'global',
    category: 'tech',
    language: 'zh',
    capabilities: ['podcast'],
  },
  // ── 日韩实测可用源 ───────────────────────────────────────────────
  {
    id: 'dir-jp-itmedia',
    label: 'ITmedia News',
    url: 'https://rss.itmedia.co.jp/rss/2.0/news_bursts.xml',
    description: '日本 IT 与科技新闻。',
    networkTier: 'global',
    category: 'tech',
    language: 'ja',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-jp-asahi',
    label: '朝日新聞',
    url: 'https://www.asahi.com/rss/asahi/newsheadlines.rdf',
    description: '日本朝日新闻头条。',
    networkTier: 'global',
    category: 'hot',
    language: 'ja',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-jp-yahoo',
    label: 'Yahoo!ニュース',
    url: 'https://news.yahoo.co.jp/rss/topics/top-picks.xml',
    description: '日本雅虎新闻精选。',
    networkTier: 'global',
    category: 'hot',
    language: 'ja',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-jp-mainichi',
    label: '毎日新聞',
    url: 'https://mainichi.jp/rss/etc/mainichi-flash.rss',
    description: '日本每日新闻快讯。',
    networkTier: 'global',
    category: 'hot',
    language: 'ja',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-kr-yonhap',
    label: '연합뉴스',
    url: 'https://www.yna.co.kr/rss/news.xml',
    description: '韩国联合通讯社新闻。',
    networkTier: 'global',
    category: 'hot',
    language: 'ko',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-kr-zdnet',
    label: 'ZDNet Korea',
    url: 'https://feeds.feedburner.com/zdkorea',
    description: '韩国 IT 与科技产业新闻。',
    networkTier: 'global',
    category: 'tech',
    language: 'ko',
    capabilities: ['fulltext'],
  },
  {
    id: 'dir-kr-donga',
    label: '동아일보',
    url: 'https://rss.donga.com/total.xml',
    description: '韩国东亚日报新闻。',
    networkTier: 'global',
    category: 'hot',
    language: 'ko',
    capabilities: ['fulltext'],
  },
]
/* i18n-exempt-end */

const CAPABILITY_BY_URL = new Map<string, SourceCapability[]>(
  SOURCE_DIRECTORY.map((entry) => [entry.url, entry.capabilities]),
)
const ENTRY_BY_ID = new Map<string, SourceDirectoryEntry>(
  SOURCE_DIRECTORY.map((entry) => [entry.id, entry]),
)
const ENTRY_BY_URL = new Map<string, SourceDirectoryEntry>(
  SOURCE_DIRECTORY.map((entry) => [entry.url, entry]),
)

export function getSourceCapabilitiesByUrl(url: string | undefined | null): SourceCapability[] {
  const normalized = typeof url === 'string' ? url.trim() : ''
  if (!normalized) return []
  return CAPABILITY_BY_URL.get(normalized) ?? []
}

export function getDirectoryEntryById(id: string): SourceDirectoryEntry | undefined {
  return ENTRY_BY_ID.get(id)
}

export function getDirectoryEntryByUrl(url: string | undefined | null): SourceDirectoryEntry | undefined {
  const normalized = typeof url === 'string' ? url.trim() : ''
  if (!normalized) return undefined
  return ENTRY_BY_URL.get(normalized)
}

export interface DirectorySettingsShape {
  sources: {
    cnRssPresets: GlobalRssPreset[]
    globalRssPresets: GlobalRssPreset[]
    customRssUrls: string[]
    disabledCustomRssUrls: string[]
  }
}

function presetListFor(settings: DirectorySettingsShape, entry: SourceDirectoryEntry): GlobalRssPreset[] {
  return entry.networkTier === 'cn-direct' ? settings.sources.cnRssPresets : settings.sources.globalRssPresets
}

function presetListKey(entry: SourceDirectoryEntry): 'cnRssPresets' | 'globalRssPresets' {
  return entry.networkTier === 'cn-direct' ? 'cnRssPresets' : 'globalRssPresets'
}

export function isDirectorySourceSubscribed(settings: DirectorySettingsShape, entry: SourceDirectoryEntry): boolean {
  const url = entry.url
  const preset = presetListFor(settings, entry).find((item) => item.url === url)
  if (preset) return preset.enabled === true
  const otherPresets = [...settings.sources.cnRssPresets, ...settings.sources.globalRssPresets]
  const other = otherPresets.find((item) => item.url === url && item.enabled === true)
  if (other) return true
  const custom = settings.sources.customRssUrls.some((item) => item.trim() === url)
  if (!custom) return false
  return !settings.sources.disabledCustomRssUrls.includes(url)
}

/** 订阅目录源：按 URL 去重写入对应预设列表；若 URL 已在自定义订阅中则仅解除禁用。 */
export function subscribeDirectorySource<T extends DirectorySettingsShape>(settings: T, entry: SourceDirectoryEntry): T {
  const url = entry.url
  const sources = settings.sources
  const customUrls = sources.customRssUrls.map((item) => item.trim())
  if (customUrls.includes(url)) {
    if (!sources.disabledCustomRssUrls.includes(url)) return settings
    return {
      ...settings,
      sources: {
        ...sources,
        disabledCustomRssUrls: sources.disabledCustomRssUrls.filter((item) => item !== url),
      },
    }
  }
  const key = presetListKey(entry)
  const list = sources[key]
  const existing = list.find((item) => item.url === url)
  if (existing) {
    if (existing.enabled) return settings
    return {
      ...settings,
      sources: {
        ...sources,
        [key]: list.map((item) => (item.url === url ? { ...item, enabled: true } : item)),
      },
    }
  }
  const nextPreset: GlobalRssPreset = {
    id: entry.id.startsWith('dir-') ? entry.id : `dir-${entry.id}`,
    label: entry.label,
    url,
    category: entry.category,
    enabled: true,
  }
  return {
    ...settings,
    sources: {
      ...sources,
      [key]: [...list, nextPreset],
    },
  }
}

/** 取消订阅目录源：预设置 enabled=false（不删除，避免反复订阅重复追加）；自定义订阅加入禁用列表。 */
export function unsubscribeDirectorySource<T extends DirectorySettingsShape>(settings: T, entry: SourceDirectoryEntry): T {
  const url = entry.url
  const sources = settings.sources
  const customUrls = sources.customRssUrls.map((item) => item.trim())
  if (customUrls.includes(url)) {
    if (sources.disabledCustomRssUrls.includes(url)) return settings
    return {
      ...settings,
      sources: {
        ...sources,
        disabledCustomRssUrls: [...sources.disabledCustomRssUrls, url],
      },
    }
  }
  const key = presetListKey(entry)
  const list = sources[key]
  const existing = list.find((item) => item.url === url)
  if (!existing || existing.enabled === false) return settings
  return {
    ...settings,
    sources: {
      ...sources,
      [key]: list.map((item) => (item.url === url ? { ...item, enabled: false } : item)),
    },
  }
}

export interface SourceDirectoryFilters {
  query?: string
  tier?: 'all' | NetworkMode
  category?: 'all' | Exclude<TopicCategory, 'all'>
  capability?: 'all' | SourceCapability
  language?: 'all' | SourceDirectoryLanguage
}

export function filterSourceDirectory(
  entries: SourceDirectoryEntry[],
  filters: SourceDirectoryFilters,
): SourceDirectoryEntry[] {
  const query = (filters.query ?? '').trim().toLowerCase()
  const tier = filters.tier ?? 'all'
  const category = filters.category ?? 'all'
  const capability = filters.capability ?? 'all'
  const language = filters.language ?? 'all'
  return entries.filter((entry) => {
    if (tier !== 'all' && entry.networkTier !== tier) return false
    if (category !== 'all' && entry.category !== category) return false
    if (capability !== 'all' && !entry.capabilities.includes(capability)) return false
    if (language !== 'all' && entry.language !== language) return false
    if (!query) return true
    const haystack = `${entry.label} ${entry.description} ${entry.url} ${entry.category} ${entry.language} ${entry.packId ?? ''} ${entry.id}`.toLowerCase()
    return haystack.includes(query)
  })
}
