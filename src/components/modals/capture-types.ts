import type { TopicCluster } from '@/contracts/glassnews'
import type { TranslationTargetLang } from '@/contracts/translation'
import type { CapturePayload } from '@/lib/workspace-actions'
import { type PaperThemeId } from '@/styles/palette'

export type CaptureSubmitPayload = CapturePayload

export type CaptureSubmitOutcome = {
  /** 素材已落盘（独立窗通知失败时仍为 true） */
  saved?: boolean
  /** 主窗口是否已收到刷新跳转通知；false 表示已保存但未通知 */
  notified?: boolean
}

export type CaptureSubmitHandler = (
  payload: CaptureSubmitPayload,
) => void | Promise<void | CaptureSubmitOutcome>

export type CapturePanelProps = {
  isStandalone?: boolean
  captureShortcutLabel?: string
  paperTheme?: PaperThemeId
  targetLang?: TranslationTargetLang
  translationEngineReady?: boolean
  clusters: TopicCluster[]
  defaultClusterId: string
  exiting?: boolean
  onClose: () => void
  onSubmit: CaptureSubmitHandler
}
