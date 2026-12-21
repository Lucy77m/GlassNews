import * as electron from 'electron'
import { r25 as zhR25 } from '../src/i18n/locales/zh-CN/r25'
import { r25 as enR25 } from '../src/i18n/locales/en-US/r25'
import { r25 as jaR25 } from '../src/i18n/locales/ja-JP/r25'
import { r25 as koR25 } from '../src/i18n/locales/ko-KR/r25'
import { isUiLocale, resolveUiLocale, type UiLocale } from '../src/i18n/types'

export type MainI18nKey =
  | 'tray.show'
  | 'tray.refresh'
  | 'tray.capture'
  | 'tray.openBriefing'
  | 'tray.pauseAutoSync'
  | 'tray.resumeAutoSync'
  | 'tray.togglePaper'
  | 'jump.refresh'
  | 'jump.briefing'
  | 'jump.capture'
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
  | 'notify.trayHintTitle'
  | 'notify.trayHintBody'
  | 'notify.dueReviewBody'
  | 'notify.briefingTitle'
  | 'notify.downloadBlockedTitle'
  | 'notify.downloadBlockedBody'
  | 'notify.settingsRecoveryFailed'
  | 'notify.settingsCorruptTitle'
  | 'notify.settingsCorruptBody'
  | 'r25.noticeOverflowTitle'
  | 'r25.noticeOverflowBody'
  | 'capture.shortcutEmpty'
  | 'capture.shortcutOccupied'
  | 'capture.shortcutFailed'
  | 'flush.saveFailed'
  | 'flush.dialogTitle'
  | 'flush.dialogBody'

type MainMessages = Record<MainI18nKey, string>

const zh: MainMessages = {
  'r25.noticeOverflowTitle': zhR25['r25.noticeOverflowTitle'],
  'r25.noticeOverflowBody': zhR25['r25.noticeOverflowBody'],
  'tray.show': '显示 GlassNews',
  'tray.refresh': '立即刷新热点',
  'tray.capture': '全局快速导入',
  'tray.openBriefing': '打开今日速览',
  'tray.pauseAutoSync': '暂停自动同步',
  'tray.resumeAutoSync': '恢复自动同步',
  'tray.togglePaper': '切换深浅纸面',
  'jump.refresh': '刷新热点',
  'jump.briefing': '今日速览',
  'jump.capture': '快速捕获',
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
  'notify.trayHintTitle': 'GlassNews 已最小化到托盘',
  'notify.trayHintBody': '后台定时同步仍会继续运行，点击托盘图标可随时恢复窗口。',
  'notify.dueReviewBody': '有到期预测需要复盘',
  'notify.briefingTitle': '今日速览',
  'notify.downloadBlockedTitle': '已拦截网页下载',
  'notify.downloadBlockedBody': '为保护本机安全，原貌网页与内置窗口中的下载已默认取消。',
  'notify.settingsRecoveryFailed': '设置读取或备份失败，已暂停保存。请检查文件权限和磁盘空间后重试。',
  'notify.settingsCorruptTitle': '已重置损坏的本地设置',
  'notify.settingsCorruptBody': '设置文件无法解析，已自动备份为 .bak 并恢复默认设置。',
  'capture.shortcutEmpty': '快捷键不能为空',
  'capture.shortcutOccupied': '该快捷键已被系统或其他应用占用，已恢复原快捷键',
  'capture.shortcutFailed': '系统未能注册全局快捷键，仍可在应用内使用快速导入。',
  'flush.saveFailed': '保存失败，请重试后再退出或恢复',
  'flush.dialogTitle': '无法保存工作台',
  'flush.dialogBody': '请检查存储空间，重试保存后再退出。',
}

const en: MainMessages = {
  'r25.noticeOverflowTitle': enR25['r25.noticeOverflowTitle'],
  'r25.noticeOverflowBody': enR25['r25.noticeOverflowBody'],
  'tray.show': 'Show GlassNews',
  'tray.refresh': 'Refresh headlines now',
  'tray.capture': 'Quick capture',
  'tray.openBriefing': "Open today's briefing",
  'tray.pauseAutoSync': 'Pause automatic sync',
  'tray.resumeAutoSync': 'Resume automatic sync',
  'tray.togglePaper': 'Switch light / dark paper',
  'jump.refresh': 'Refresh headlines',
  'jump.briefing': "Today's briefing",
  'jump.capture': 'Quick capture',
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
  'notify.trayHintTitle': 'GlassNews is minimized to the tray',
  'notify.trayHintBody': 'Background sync keeps running. Click the tray icon to restore the window anytime.',
  'notify.dueReviewBody': 'A prediction is due for review',
  'notify.briefingTitle': "Today's Briefing",
  'notify.downloadBlockedTitle': 'Download blocked',
  'notify.downloadBlockedBody': 'For local security, downloads from web pages and embedded windows are cancelled by default.',
  'notify.settingsRecoveryFailed': 'Could not read or back up settings. Saving is paused. Check file permissions and disk space, then retry.',
  'notify.settingsCorruptTitle': 'Damaged local settings were reset',
  'notify.settingsCorruptBody': 'The settings file could not be parsed. It was backed up as .bak and defaults were restored.',
  'capture.shortcutEmpty': 'Shortcut cannot be empty',
  'capture.shortcutOccupied': 'This shortcut is already used by the system or another app. The previous shortcut was restored.',
  'capture.shortcutFailed': 'The system could not register the global shortcut. Quick capture is still available inside the app.',
  'flush.saveFailed': 'Save failed. Please retry before exiting or recovering.',
  'flush.dialogTitle': 'Unable to save workspace',
  'flush.dialogBody': 'Please check available storage and retry saving before exiting.',
}

const ja: MainMessages = {
  'r25.noticeOverflowTitle': jaR25['r25.noticeOverflowTitle'],
  'r25.noticeOverflowBody': jaR25['r25.noticeOverflowBody'],
  'tray.show': 'GlassNews を表示',
  'tray.refresh': '今すぐ速報を更新',
  'tray.capture': 'クイック取り込み',
  'tray.openBriefing': '今日のダイジェストを開く',
  'tray.pauseAutoSync': '自動同期を一時停止',
  'tray.resumeAutoSync': '自動同期を再開',
  'tray.togglePaper': '紙面のライト・ダークを切替',
  'jump.refresh': '速報を更新',
  'jump.briefing': '今日のダイジェスト',
  'jump.capture': 'クイック取り込み',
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
  'notify.trayHintTitle': 'GlassNews をトレイに最小化しました',
  'notify.trayHintBody': 'バックグラウンド同期は引き続き実行されます。トレイアイコンをクリックすると、いつでもウィンドウを復元できます。',
  'notify.dueReviewBody': '復盤が必要な予測があります',
  'notify.briefingTitle': '今日のダイジェスト',
  'notify.downloadBlockedTitle': 'ダウンロードをブロックしました',
  'notify.downloadBlockedBody': 'ローカルの安全を守るため、埋め込みページからのダウンロードは既定でキャンセルされます。',
  'notify.settingsRecoveryFailed': '設定の読み込みまたはバックアップに失敗したため、保存を停止しました。アクセス権と空き容量を確認してください。',
  'notify.settingsCorruptTitle': '破損したローカル設定をリセットしました',
  'notify.settingsCorruptBody': '設定ファイルを解析できなかったため、.bak としてバックアップし、既定値に戻しました。',
  'capture.shortcutEmpty': 'ショートカットは空にできません',
  'capture.shortcutOccupied': 'このショートカットはシステムまたは他のアプリで使用されています。元のショートカットに戻しました。',
  'capture.shortcutFailed': 'グローバルショートカットを登録できませんでした。クイック取り込みはアプリ内で引き続き利用できます。',
  'flush.saveFailed': '保存に失敗しました。終了または復元する前にもう一度お試しください。',
  'flush.dialogTitle': 'ワークスペースを保存できません',
  'flush.dialogBody': 'ストレージの空き容量を確認し、保存を再試行してから終了してください。',
}

const ko: MainMessages = {
  'r25.noticeOverflowTitle': koR25['r25.noticeOverflowTitle'],
  'r25.noticeOverflowBody': koR25['r25.noticeOverflowBody'],
  'tray.show': 'GlassNews 표시',
  'tray.refresh': '지금 핫토픽 새로고침',
  'tray.capture': '빠른 캡처',
  'tray.openBriefing': '오늘의 브리핑 열기',
  'tray.pauseAutoSync': '자동 동기화 일시 중지',
  'tray.resumeAutoSync': '자동 동기화 다시 시작',
  'tray.togglePaper': '밝은·어두운 지면 전환',
  'jump.refresh': '핫토픽 새로고침',
  'jump.briefing': '오늘의 브리핑',
  'jump.capture': '빠른 캡처',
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
  'notify.trayHintTitle': 'GlassNews가 트레이로 최소화되었습니다',
  'notify.trayHintBody': '백그라운드 동기화는 계속 실행됩니다. 트레이 아이콘을 클릭하면 언제든지 창을 복원할 수 있습니다.',
  'notify.dueReviewBody': '복기를 기다리는 예측이 있습니다',
  'notify.briefingTitle': '오늘의 브리핑',
  'notify.downloadBlockedTitle': '다운로드를 차단했습니다',
  'notify.downloadBlockedBody': '로컬 보안을 위해 내장 웹 페이지의 다운로드는 기본적으로 취소됩니다.',
  'notify.settingsRecoveryFailed': '설정 읽기 또는 백업에 실패하여 저장을 중지했습니다. 파일 권한과 디스크 공간을 확인하세요.',
  'notify.settingsCorruptTitle': '손상된 로컬 설정을 초기화했습니다',
  'notify.settingsCorruptBody': '설정 파일을 해석할 수 없어 .bak으로 백업하고 기본 설정으로 복구했습니다.',
  'capture.shortcutEmpty': '단축키는 비워 둘 수 없습니다',
  'capture.shortcutOccupied': '이 단축키는 시스템 또는 다른 앱에서 사용 중입니다. 이전 단축키로 복원했습니다.',
  'capture.shortcutFailed': '시스템 전역 단축키를 등록하지 못했습니다. 빠른 캡처는 앱 내에서 계속 사용할 수 있습니다.',
  'flush.saveFailed': '저장하지 못했습니다. 종료하거나 복원하기 전에 다시 시도하세요.',
  'flush.dialogTitle': '워크스페이스를 저장할 수 없습니다',
  'flush.dialogBody': '저장 공간을 확인한 뒤 다시 저장하고 종료하세요.',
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
