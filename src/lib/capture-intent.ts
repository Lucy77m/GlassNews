export interface CaptureIntent {
  input: string
  title?: string
}

let pendingIntent: CaptureIntent | null = null

/** 深度链接 `clip` 只登记预填意图，绝不写库或抓取页面；由导入面板挂载时消费一次。 */
export function setCaptureIntent(intent: CaptureIntent | null): void {
  pendingIntent = intent && intent.input.trim()
    ? { input: intent.input.trim(), ...(intent.title?.trim() ? { title: intent.title.trim() } : {}) }
    : null
}

export function consumeCaptureIntent(): CaptureIntent | null {
  const intent = pendingIntent
  pendingIntent = null
  return intent
}

export function peekCaptureIntent(): CaptureIntent | null {
  return pendingIntent
}
