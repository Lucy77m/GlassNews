import type { I18nKey } from '@/i18n'
import { SETTINGS_SECTIONS, type SettingsSectionId } from '@/settings/schema'

export interface SettingsSearchEntry {
  id: string
  section: SettingsSectionId
  /** 真实设置控件或分组内的 `[data-settings-anchor]`，不是后台能力清单。 */
  anchor: string
  requires?: 'desktop' | 'github' | 'search-watch'
  titleKey: I18nKey
  /** 中 / 英 / 日 / 韩 与常见缩写同义词。 */
  aliases: string
}

/* i18n-exempt-start: settings search synonyms across zh-CN, en-US, ja-JP and ko-KR */
const ENTRIES: SettingsSearchEntry[] = [
  {
    id: 'desktop-low-load', section: 'diagnostics', anchor: 'diagnostics-desktop-low-load', titleKey: 'r33.low',
    aliases: '轻负载模式 性能 low load mode performance 低負荷モード 저부하 모드',
  },
  {
    id: 'reading-calm-mode', section: 'appearance', anchor: 'reading-calm-mode', titleKey: 'r33.calm',
    aliases: '冷静阅读模式 计数 calm reading mode 静かな読書モード 차분한 읽기 모드',
  },
  {
    id: 'appearance-language',
    section: 'appearance',
    anchor: 'appearance-language',
    titleKey: 'appearance.language',
    aliases: '界面语言 显示语言 语言设置 系统语言 软件语言 中文 简体中文 英文 日语 日文 韩语 韩文 language locale language settings display language app language UI language interface language system language English Japanese Korean 表示言語 画面言語 言語設定 システム言語 日本語 中国語 英語 韓国語 인터페이스 언어 표시 언어 화면 언어 언어 설정 시스템 언어 한국어 영어 일본어 중국어',
  },
  {
    id: 'appearance-paper',
    section: 'appearance',
    anchor: 'appearance-paper',
    titleKey: 'settings.paperInk',
    aliases: '纸面 墨色 主题 暖炭黑墨 charcoal ink paper theme テーマ 紙面 테마 지면',
  },
  {
    id: 'appearance-typography',
    section: 'appearance',
    anchor: 'appearance-typography',
    titleKey: 'settings.fontsAndTypographyScales',
    aliases: '字体 排版 字号 行距 缩放 阅读字体 栏宽 衬线 无衬线 等宽 font reader typography scale serif mono measure フォント 段組み 글꼴 폭',
  },
  {
    id: 'appearance-sidebar',
    section: 'appearance',
    anchor: 'appearance-sidebar',
    titleKey: 'r23.settingSearch.sidebarFocus',
    aliases: '侧栏 侧边栏 折叠 右栏 专注模式 focus sidebar サイドバー 집중',
  },
  {
    id: 'reading-defaults',
    section: 'appearance',
    anchor: 'reading-defaults',
    titleKey: 'r23.settingSearch.readingDefaults',
    aliases: '默认视图 头版 速览 首页 front page default view 既定 ホーム 첫 면',
  },
  {
    id: 'reading-translation',
    section: 'appearance',
    anchor: 'reading-translation',
    titleKey: 'r23.settingSearch.translation',
    aliases: '翻译 免费直译 双语 目标语言 translate bilingual 翻訳 번역',
  },
  {
    id: 'reading-export',
    section: 'automation',
    anchor: 'reading-export',
    titleKey: 'settings.defaultExportFormat',
    aliases: '导出 markdown html pdf 格式 export 書き出し 내보내기',
  },
  {
    id: 'reading-tts',
    section: 'appearance',
    anchor: 'reading-tts',
    titleKey: 'r20.tts.title',
    aliases: 'TTS 听读 语音 朗读 系统语音 edge 在线语音 audio speech 読み上げ 음성',
  },
  {
    id: 'reading-vault-export',
    section: 'automation',
    anchor: 'reading-vault-export',
    titleKey: 'dossier.siyuanTitle',
    aliases: '思源 笔记 siyuan 导出 obsidian vault 本机 回环 markdown 知识库',
  },
  {
    id: 'byok-providers',
    section: 'byok',
    anchor: 'byok-providers',
    titleKey: 'r23.settingSearch.byokProviders',
    aliases: 'API Key 密钥 模型 自备 评论观点提炼模型 评论提炼 provider comment synthesis キー コメント要約 모델 댓글 요약',
  },
  {
    id: 'byok-budgets',
    section: 'byok',
    anchor: 'byok-budgets',
    titleKey: 'r23.settingSearch.byokBudgets',
    aliases: 'token 预算 轮次 推演 研判 budget 予算 예산',
  },
  {
    id: 'automation-rules',
    section: 'automation',
    anchor: 'automation-rules',
    titleKey: 'settings.automationRules',
    aliases: '规则 自动化 if-then 触发 rules ルール 자동화',
  },
  {
    id: 'automation-webhooks',
    section: 'automation',
    anchor: 'automation-webhooks',
    titleKey: 'settings.addPushChannel',
    aliases: 'webhook 推送 渠道 飞书 钉钉 telegram bark ntfy discord slack チャンネル 채널',
  },
  {
    id: 'automation-smtp',
    section: 'automation',
    anchor: 'automation-smtp',
    titleKey: 'r21.smtp.title',
    aliases: 'SMTP 邮件 投递 邮箱 email 465 587 密钥 限流 晨报 周报 メール 메일',
  },
  {
    id: 'agent-mcp',
    section: 'automation',
    anchor: 'agent-mcp',
    titleKey: 'settings.agentAndMcpControl',
    aliases: 'MCP 回环 Agent 令牌 token 服务 智能体 エージェント 에이전트',
  },
  {
    id: 'agent-gates',
    section: 'automation',
    anchor: 'agent-gates',
    titleKey: 'r23.settingSearch.agentGates',
    aliases: '写操作 门控 权限 allowWrites allowAiExecution 書き込み 권한',
  },
  {
    id: 'agent-clients',
    section: 'automation',
    anchor: 'agent-clients',
    titleKey: 'r23.settingSearch.agentClients',
    aliases: 'codex cursor openclaw 客户端 配置 client クライアント 클라이언트',
  },
  {
    id: 'sources-network',
    section: 'sources',
    anchor: 'sources-network',
    titleKey: 'settings.currentNetworkMode',
    aliases: '网络模式 纯国内直连 全球全源 network global cn-direct ネットワーク 네트워크',
  },
  {
    id: 'sources-packs',
    section: 'sources',
    anchor: 'sources-packs',
    titleKey: 'settings.professionalInformationSourcePackage',
    aliases: '源包 专业源包 科技 AI 安全 文化 pack パック 팩',
  },
  {
    id: 'sources-directory',
    section: 'sources',
    anchor: 'sources-directory',
    titleKey: 'r23.settingSearch.sourceDirectory',
    aliases: '报刊 目录 精选 订阅 99 directory outlet ディレクトリ 디렉터리',
  },
  {
    id: 'sources-discovery',
    section: 'sources',
    anchor: 'sources-discovery',
    titleKey: 'r23.settingSearch.feedDiscovery',
    aliases: '嗅探 发现 feed discovery rss atom 発見 발견',
  },
  {
    id: 'sources-catalog',
    section: 'sources',
    anchor: 'sources-platforms',
    titleKey: 'settings.realTimeSourceCoverageStatistics',
    aliases: '平台 热榜 适配器 官方 RSS 预设 覆盖 statistics プラットフォーム 플랫폼',
  },
  {
    id: 'sources-custom',
    section: 'sources',
    anchor: 'sources-custom',
    titleKey: 'settings.customRssSubscriptionList',
    aliases: '自定义 RSS RSSHub atom 订阅 custom カスタム 사용자 정의',
  },
  {
    id: 'sources-webwatch',
    section: 'sources',
    anchor: 'sources-web-watch',
    titleKey: 'r23.settingSearch.webWatch',
    aliases: '网页监测 选择器 selector 监测 web watch 監視 웹 감시',
  },
  {
    id: 'sources-searchwatch',
    section: 'sources',
    anchor: 'sources-search-watch',
    requires: 'search-watch',
    titleKey: 'r23.settingSearch.searchWatch',
    aliases: '主题搜索源 搜索 Tavily Brave Bing Google search 検索 소스 검색',
  },
  {
    id: 'sources-sync',
    section: 'sources',
    anchor: 'sources-sync',
    titleKey: 'settings.importOpml',
    aliases: 'FreshRSS Miniflux OPML 同步 自托管 RSS sync 同期 동기화',
  },
  {
    id: 'sources-github',
    section: 'sources',
    anchor: 'sources-github-pat',
    requires: 'github',
    titleKey: 'r23.settingSearch.githubPat',
    aliases: 'GitHub PAT token 令牌 仓库 速率 トークン 깃허브',
  },
  {
    id: 'sources-health',
    section: 'sources',
    anchor: 'sources-health',
    titleKey: 'r23.settingSearch.sourceHealth',
    aliases: '体检 连通性 死链 重算 信源质量 health probe recluster 検査 검사',
  },
  {
    id: 'sources-keywords',
    section: 'sources',
    anchor: 'sources-keywords',
    titleKey: 'r23.settingSearch.keywords',
    aliases: '屏蔽词 关心词 置顶 关键词 过滤 降权 muted boost フィルター 차단어',
  },
  {
    id: 'sources-interests',
    section: 'sources',
    anchor: 'sources-interests',
    requires: 'desktop',
    titleKey: 'r35.interest.title',
    aliases: '偏好管理 想多看 想少看 暂停偏好 interests preferences more less 好み 관심 선호',
  },
  {
    id: 'sources-personal-curation',
    section: 'sources',
    anchor: 'sources-personal-curation',
    requires: 'desktop',
    titleKey: 'r30.curationRules.title',
    aliases: '个人去噪 静音来源 降权来源 移出分类 恢复隐藏 mute demote restore curation ミュート 非表示 優先度 음소거 숨김 복원',
  },
  {
    id: 'shortcuts-capture',
    section: 'automation',
    anchor: 'shortcuts-capture',
    titleKey: 'r23.settingSearch.globalCapture',
    aliases: '全局剪藏 快捷键 capture shortcut ショートカット 단축키',
  },
  {
    id: 'shortcuts-keymap',
    section: 'automation',
    anchor: 'shortcuts-keymap',
    titleKey: 'r23.settingSearch.editorialKeymap',
    aliases: '键盘 速览流 home gg 阅读快捷键 keymap キーボード 키보드',
  },
  {
    id: 'diagnostics-motion',
    section: 'appearance',
    anchor: 'diagnostics-motion',
    titleKey: 'settings.animationStrategy',
    aliases: '动画 动效 减弱 motion reduced アニメーション 애니메이션',
  },
  {
    id: 'diagnostics-bundle',
    section: 'diagnostics',
    anchor: 'diagnostics-bundle',
    titleKey: 'r23.settingSearch.diagnosticBundle',
    aliases: '诊断包 日志 脱敏 排障 diagnostics bundle 診断ログ 진단',
  },
  {
    id: 'diagnostics-clipper-companion',
    section: 'automation',
    anchor: 'diagnostics-clipper-companion',
    requires: 'desktop',
    titleKey: 'r37.companion.title',
    aliases: '浏览器扩展 剪藏伴侣 回环接收端 口令 书签 划词扩展 extension clipper loopback bridge token bookmarklet RSS 拡張機能 ブリッジ トークン 확장 기능 브리지 토큰',
  },
  {
    id: 'diagnostics-protocol',
    section: 'diagnostics',
    anchor: 'diagnostics-protocol',
    requires: 'desktop',
    titleKey: 'r23.settingSearch.protocolHandler',
    aliases: '深度链接 协议 protocol deeplink deep link glassnews 剪藏 bookmarklet ディープリンク 딥 링크',
  },
  {
    id: 'diagnostics-db',
    section: 'diagnostics',
    anchor: 'diagnostics-db',
    titleKey: 'settings.localDataOccupationAndMaintenance',
    aliases: '数据库 缓存 清理 空间 sqlite storage データ베이스 정리',
  },
  {
    id: 'diagnostics-fullbackup',
    section: 'diagnostics',
    anchor: 'diagnostics-fullbackup',
    titleKey: 'settings.fullWorkbenchBackupAndRecovery',
    aliases: '备份 恢复 backup restore バックアップ 復元 백업 복원',
  },
]
/* i18n-exempt-end */

export const SETTINGS_SEARCH_ENTRIES: readonly SettingsSearchEntry[] = ENTRIES

const SECTION_ORDER: Record<SettingsSectionId, number> = Object.fromEntries(
  SETTINGS_SECTIONS.map((item, index) => [item.id, index]),
) as Record<SettingsSectionId, number>

export function searchSettings(
  query: string,
  resolveTitle?: (key: I18nKey) => string,
  entries: readonly SettingsSearchEntry[] = SETTINGS_SEARCH_ENTRIES,
): SettingsSearchEntry[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return []
  const scored: Array<{ entry: SettingsSearchEntry; score: number }> = []
  for (const entry of entries) {
    const title = (resolveTitle?.(entry.titleKey) ?? '').toLowerCase()
    const meta = `${entry.id} ${entry.section} ${entry.anchor ?? ''}`.toLowerCase()
    const aliases = entry.aliases.toLowerCase()
    let score = 0
    let matchesAll = true
    for (const token of tokens) {
      let tokenScore = 0
      if (title.includes(token)) tokenScore += 4
      if (meta.includes(token)) tokenScore += 2
      if (aliases.includes(token)) tokenScore += 1
      if (tokenScore === 0) {
        matchesAll = false
        break
      }
      score += tokenScore
    }
    if (matchesAll) scored.push({ entry, score })
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    const sectionDelta = SECTION_ORDER[a.entry.section] - SECTION_ORDER[b.entry.section]
    return sectionDelta !== 0 ? sectionDelta : a.entry.id.localeCompare(b.entry.id)
  })
  return scored.map((item) => item.entry)
}
