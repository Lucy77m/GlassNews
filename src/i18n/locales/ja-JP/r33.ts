declare const __GN_MOBILE_WEB_PACKAGE_VERSION__: string | undefined

const desktopMessages = {
  'r33.low': '低負荷モード',
  'r33.lowHelp': '同期を6件から3件に制限し、閉じたページを15秒後に解放します。動き、見出しの自動翻訳、朝刊画像の自動保存を停止します。手動操作は可能です。',
  'r33.calm': '静かな読書モード',
  'r33.calmHelp': 'サイドバーの件数、トピック総数、順位と注目度を隠します。未読フィルターと読書位置は維持されます。',
  'r33.calmOff': '静かな読書モードをオフにする',
  'r33.calmOn': '静かな読書モードをオンにする',
  'r33.selector': 'このサイトの本文セレクターを設定',
  'r33.clear': 'サイトの設定を解除',
  'r33.invalid': '簡単な CSS セレクターを入力してください（例 .article-body、#content p、最大256文字）',
  'r33.limit': '100 ドメインまで設定できます',
  'r33.missed': '設定に一致せず、自動抽出した本文を表示しています。',
  'r33.web': '元のページを表示',
  'r33.retry': '本文抽出を再試行',
}

// Desktop keys are never requested by the frozen mobile UI.
export const r33 = typeof __GN_MOBILE_WEB_PACKAGE_VERSION__ === 'undefined'
  ? desktopMessages : {} as typeof desktopMessages
