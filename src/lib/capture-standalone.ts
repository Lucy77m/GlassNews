import type { BackendCaptureInput, BackendCaptureResult } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import type { CapturePayload } from '@/lib/workspace-actions'
import { tr } from '@/i18n/runtime'

export interface SavedCaptureMeta {
  clusterId: string
  source?: SourceItem
  createdNew: boolean
}

export interface StandaloneCaptureOutcome {
  saved: SavedCaptureMeta
  /** 主窗是否成功接管刷新与跳转；为 false 时素材已落盘，调用方不得清空后重复提交。 */
  notified: boolean
}

export interface StandaloneCaptureDeps {
  backend: {
    capture(input: BackendCaptureInput): Promise<BackendCaptureResult>
  }
  desktop: {
    submitCapture(payload: unknown): Promise<boolean>
  }
}

/**
 * 独立快捕窗提交：先等待真实落盘结果，失败直接抛出（调用方保留输入并展示内联错误）；
 * 落盘成功后通知主窗，若主窗不存在则返回 `notified: false`（素材已保存，不再抛出以免用户重试造成重复写入）。
 */
export async function submitStandaloneCapture(
  payload: CapturePayload,
  deps: StandaloneCaptureDeps,
): Promise<StandaloneCaptureOutcome> {
  const createdNew = payload.targetMode === 'new'
  const clipTitle = payload.clip?.title?.trim()
  const clipQuote = payload.clip?.quote?.trim()
  const captureTitle = payload.targetMode === 'new'
    ? payload.newTopicHeadline?.trim() || clipTitle
    : clipTitle || payload.newTopicHeadline
  const result = await deps.backend.capture({
    rawInput: payload.rawInput,
    targetMode: payload.targetMode,
    title: captureTitle,
    ...(clipQuote ? { excerpt: clipQuote.slice(0, 1200) } : {}),
    domainTheme: payload.domainTheme,
    clusterId: createdNew ? undefined : payload.clusterId,
  })
  if (!result.ok || !result.cluster) {
    throw new Error(result.error || tr('common.failedToSaveMaterialPlease'))
  }
  const saved: SavedCaptureMeta = {
    clusterId: result.cluster.id,
    source: result.source,
    createdNew,
  }
  let notified = false
  try {
    notified = await deps.desktop.submitCapture({ ...payload, saved })
  } catch {
    notified = false
  }
  return { saved, notified }
}
