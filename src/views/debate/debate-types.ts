import type { DebateSession, PredictionCapsule, TopicCluster } from '@/contracts/glassnews'
import type { BackendDebateRun } from '@/contracts/backend'

export type DebateViewProps = {
  clusters: TopicCluster[]
  cluster: TopicCluster
  debate: DebateSession
  rightRailCollapsed?: boolean
  onExpandRightRail?: () => void
  onSelectCluster: (id: string) => void
  onResetDomain: () => void
  onSaveCapsule: (capsule: Omit<PredictionCapsule, 'id' | 'status' | 'createdAt'>) => void
  onRunDebate?: () => void
  debateRunning?: boolean
  debateError?: string
  debateRuns?: BackendDebateRun[]
  onRestoreDebateRun?: (run: BackendDebateRun) => void
  onReloadDebateRuns?: () => void
  /** 未配置模型 / 凭据缺失时直达模型设置。 */
  onOpenModelSettings?: () => void
  /** 用户在设置里选择的研判轮数（2 或 3）。 */
  maxRounds?: 2 | 3
  needsModelSetup?: boolean
  /** R29：当前研判槽位非 Ollama 且未配置密钥时预检禁用。 */
  modelPrecheckBlocked?: boolean
  modelPrecheckReason?: string
  /** R10 研判 → 推演接力：把本议题的研判结论带进趋势推演的群体建模。 */
  onOpenSwarm?: () => void
}

export type RightPanelTab = 'verdict' | 'anchors'
