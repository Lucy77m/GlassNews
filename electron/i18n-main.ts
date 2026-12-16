import * as electron from 'electron'
import { isUiLocale, resolveUiLocale, type UiLocale } from '../src/i18n/types'

export type MainI18nKey =
  | 'tray.show'
  | 'tray.refresh'
  | 'tray.capture'
  | 'tray.checkUpdates'
  | 'tray.quit'
  | 'menu.about'
  | 'menu.settings'
  | 'menu.hide'
  | 'menu.hideOthers'
  | 'menu.showAll'
  | 'menu.quit'
  | 'menu.edit'
  | 'menu.undo'
  | 'menu.redo'
  | 'menu.cut'
  | 'menu.copy'
  | 'menu.paste'
  | 'menu.selectAll'
  | 'menu.view'
  | 'menu.reload'
  | 'menu.toggleSidebar'
  | 'menu.quickSearch'
  | 'menu.window'
  | 'menu.minimize'
  | 'menu.zoom'
  | 'menu.close'
  | 'menu.toggleFullScreen'

type MainMessages = Record<MainI18nKey, string>

const zh: MainMessages = {
  'tray.show': '显示 GlassNews',
  'tray.refresh': '立即刷新热点',
  'tray.capture': '全局快速导入',
  'tray.checkUpdates': '检查更新',
  'tray.quit': '退出 GlassNews',
  'menu.about': '关于 GlassNews',
  'menu.settings': '设置…',
  'menu.hide': '隐藏 GlassNews',
  'menu.hideOthers': '隐藏其他',
  'menu.showAll': '全部显示',
  'menu.quit': '退出 GlassNews',
  'menu.edit': '编辑',
  'menu.undo': '撤销',
  'menu.redo': '重做',
  'menu.cut': '剪切',
  'menu.copy': '复制',
  'menu.paste': '粘贴',
  'menu.selectAll': '全选',
  'menu.view': '显示',
  'menu.reload': '重新加载',
  'menu.toggleSidebar': '折叠 / 展开侧栏',
  'menu.quickSearch': '快速搜索',
  'menu.window': '窗口',
  'menu.minimize': '最小化',
  'menu.zoom': '缩放',
  'menu.close': '关闭窗口',
  'menu.toggleFullScreen': '切换全屏',
}

const en: MainMessages = {
  'tray.show': 'Show GlassNews',
  'tray.refresh': 'Refresh headlines now',
  'tray.capture': 'Quick capture',
  'tray.checkUpdates': 'Check for updates',
  'tray.quit': 'Quit GlassNews',
  'menu.about': 'About GlassNews',
  'menu.settings': 'Settings…',
  'menu.hide': 'Hide GlassNews',
  'menu.hideOthers': 'Hide Others',
  'menu.showAll': 'Show All',
  'menu.quit': 'Quit GlassNews',
  'menu.edit': 'Edit',
  'menu.undo': 'Undo',
  'menu.redo': 'Redo',
  'menu.cut': 'Cut',
  'menu.copy': 'Copy',
  'menu.paste': 'Paste',
  'menu.selectAll': 'Select All',
  'menu.view': 'View',
  'menu.reload': 'Reload',
  'menu.toggleSidebar': 'Toggle Sidebar',
  'menu.quickSearch': 'Quick Search',
  'menu.window': 'Window',
  'menu.minimize': 'Minimize',
  'menu.zoom': 'Zoom',
  'menu.close': 'Close Window',
  'menu.toggleFullScreen': 'Toggle Full Screen',
}

const ja: MainMessages = {
  'tray.show': 'GlassNews を表示',
  'tray.refresh': '今すぐ速報を更新',
  'tray.capture': 'クイック取り込み',
  'tray.checkUpdates': 'アップデートを確認',
  'tray.quit': 'GlassNews を終了',
  'menu.about': 'GlassNews について',
  'menu.settings': '設定…',
  'menu.hide': 'GlassNews を隠す',
  'menu.hideOthers': 'ほかを隠す',
  'menu.showAll': 'すべてを表示',
  'menu.quit': 'GlassNews を終了',
  'menu.edit': '編集',
  'menu.undo': '取り消す',
  'menu.redo': 'やり直す',
  'menu.cut': '切り取る',
  'menu.copy': 'コピー',
  'menu.paste': 'ペースト',
  'menu.selectAll': 'すべてを選択',
  'menu.view': '表示',
  'menu.reload': '再読み込み',
  'menu.toggleSidebar': 'サイドバーの表示切替',
  'menu.quickSearch': 'クイック検索',
  'menu.window': 'ウインドウ',
  'menu.minimize': 'しまう',
  'menu.zoom': '拡大 / 縮小',
  'menu.close': 'ウインドウを閉じる',
  'menu.toggleFullScreen': 'フルスクリーン切替',
}

const ko: MainMessages = {
  'tray.show': 'GlassNews 표시',
  'tray.refresh': '지금 핫토픽 새로고침',
  'tray.capture': '빠른 캡처',
  'tray.checkUpdates': '업데이트 확인',
  'tray.quit': 'GlassNews 종료',
  'menu.about': 'GlassNews 정보',
  'menu.settings': '설정…',
  'menu.hide': 'GlassNews 숨기기',
  'menu.hideOthers': '다른 항목 숨기기',
  'menu.showAll': '모두 보기',
  'menu.quit': 'GlassNews 종료',
  'menu.edit': '편집',
  'menu.undo': '실행 취소',
  'menu.redo': '실행 복귀',
  'menu.cut': '오려두기',
  'menu.copy': '복사하기',
  'menu.paste': '붙여넣기',
  'menu.selectAll': '전체 선택',
  'menu.view': '보기',
  'menu.reload': '새로고침',
  'menu.toggleSidebar': '사이드바 표시 전환',
  'menu.quickSearch': '빠른 검색',
  'menu.window': '윈도우',
  'menu.minimize': '최소화',
  'menu.zoom': '확대/축소',
  'menu.close': '윈도우 닫기',
  'menu.toggleFullScreen': '전체 화면 전환',
}

const MAIN_BUNDLES: Record<UiLocale, MainMessages> = {
  'zh-CN': zh,
  'en-US': en,
  'ja-JP': ja,
  'ko-KR': ko,
}

export function resolveMainLocale(preference: unknown, systemLocale?: string): UiLocale {
  const pref = isUiLocale(preference) ? preference : 'system'
  if (typeof systemLocale === 'string' && systemLocale.trim()) return resolveUiLocale(pref, systemLocale)
  let detected = ''
  try {
    const app = (electron as unknown as { app?: { getLocale?: () => string } }).app
    detected = app?.getLocale?.() ?? ''
  } catch {
    detected = ''
  }
  if (!detected && typeof Intl !== 'undefined') {
    try {
      detected = Intl.DateTimeFormat().resolvedOptions().locale || ''
    } catch {
      detected = ''
    }
  }
  return resolveUiLocale(pref, detected)
}

export function translateMain(locale: UiLocale, key: MainI18nKey): string {
  return MAIN_BUNDLES[locale]?.[key] ?? MAIN_BUNDLES['zh-CN'][key] ?? key
}

/** 主进程语言解析：从已保存 settings.appearance.language 读取偏好。 */
export function mainT(key: MainI18nKey, settings?: unknown, systemLocale?: string): string {
  const preference = (settings as { appearance?: { language?: unknown } } | null | undefined)?.appearance?.language
  return translateMain(resolveMainLocale(preference, systemLocale), key)
}

export function mainLocaleFromSettings(settings?: unknown, systemLocale?: string): UiLocale {
  const preference = (settings as { appearance?: { language?: unknown } } | null | undefined)?.appearance?.language
  return resolveMainLocale(preference, systemLocale)
}
