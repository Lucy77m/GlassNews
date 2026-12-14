import { EditorialButton } from '@/components/common/EditorialButton'
import { ContentState } from '@/components/common/ContentState'
import { retryWorkspaceSave } from '@/lib/workspace-store'
import { retrySettingsSave, useSettingsSaveStatus } from '@/settings/store'

export function PersistenceAlert({ workspaceError }: { workspaceError?: string }) {
  const { saveStatus, saveError } = useSettingsSaveStatus()
  if (!workspaceError && saveStatus !== 'error') return null
  return (
    <div role="alert" className="gn-persistence-alert">
      <span>{workspaceError || saveError || '本地保存失败，当前修改仍保留在会话中。'}</span>
      <button type="button" onClick={() => {
        retryWorkspaceSave()
        retrySettingsSave()
      }}>重试保存</button>
    </div>
  )
}

export function WorkspaceRecoveryView({ reason, onExport, onReset }: {
  reason: string
  onExport: () => void
  onReset: () => void
}) {
  return (
    <ContentState
      title="工作台需要恢复"
      error
      action={
        <>
          <EditorialButton variant="primary" onClick={onExport}>
            导出诊断报告
          </EditorialButton>
          <EditorialButton variant="secondary" onClick={onReset}>
            备份并重置
          </EditorialButton>
          <EditorialButton variant="ghost" onClick={() => window.location.reload()}>
            重新载入
          </EditorialButton>
        </>
      }
    >
      <p>{reason}</p>
      <p className="mt-2">
        原始存档保持保留，当前处于只读状态。可先导出诊断报告留底，再备份并重置；桌面端会将损坏文件另存为备份后重建工作台。
      </p>
    </ContentState>
  )
}
