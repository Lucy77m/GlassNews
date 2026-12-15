import type { BackendCaptureInput, BackendCaptureResult } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import type { CapturePayload } from '@/lib/workspace-actions'

export interface SavedCaptureMeta {
  clusterId: string
  source?: SourceItem
  createdNew: boolean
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
 * 独立快捕窗提交：先等待真实落盘结果，失败直接抛出（调用方保留输入并展示内联错误），
 * 仅成功后再把已保存结果透传主窗刷新跳转。
 */
export async function submitStandaloneCapture(
  payload: CapturePayload,
  deps: StandaloneCaptureDeps,
): Promise<SavedCaptureMeta> {
  const createdNew = payload.targetMode === 'new'
  const result = await deps.backend.capture({
    rawInput: payload.rawInput,
    targetMode: payload.targetMode,
    title: payload.newTopicHeadline,
    domainTheme: payload.domainTheme,
    clusterId: createdNew ? undefined : payload.clusterId,
  })
  if (!result.ok || !result.cluster) {
    throw new Error(result.error || '素材保存失败，请重试')
  }
  const saved: SavedCaptureMeta = {
    clusterId: result.cluster.id,
    source: result.source,
    createdNew,
  }
  const submitted = await deps.desktop.submitCapture({ ...payload, saved })
  if (!submitted) {
    throw new Error('素材已保存，但未能通知主窗口，请重试')
  }
  return saved
}
