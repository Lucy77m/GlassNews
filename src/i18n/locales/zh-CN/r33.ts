declare const __GN_MOBILE_WEB_PACKAGE_VERSION__: string | undefined

const desktopMessages = {
  'r33.low': '轻负载模式',
  'r33.lowHelp': '同步并发从 6 降至 3，关闭网页后 15 秒释放资源，停用动效，暂停列表标题自动直译和晨报自动离线抓图。手动操作仍可用。',
  'r33.calm': '冷静阅读模式',
  'r33.calmHelp': '隐藏侧栏计数、专题总数、排名变化和热度分，保留未读筛选与续读。',
  'r33.calmOff': '关闭冷静阅读模式',
  'r33.calmOn': '开启冷静阅读模式',
  'r33.selector': '配置本站正文选择器',
  'r33.clear': '清除本站规则',
  'r33.invalid': '请输入简单 CSS 选择器，如 .article-body 或 #content p，最长 256 字符',
  'r33.limit': '最多配置 100 个域名',
  'r33.missed': '本站选择器未匹配到正文，已使用自动抽取结果。',
  'r33.web': '切换原貌网页',
  'r33.retry': '重试抽取',
}

// Desktop keys are never requested by the frozen mobile UI.
export const r33 = typeof __GN_MOBILE_WEB_PACKAGE_VERSION__ === 'undefined'
  ? desktopMessages : {} as typeof desktopMessages
