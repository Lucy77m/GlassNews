/** R27 C-08：退出前异步清理任务登记表（MCP 回环服务、捕获窗口、离屏导出窗口等）。 */
type ShutdownTask = () => void | Promise<void>

const tasks = new Set<ShutdownTask>()

export function registerShutdownTask(task: ShutdownTask): () => void {
  tasks.add(task)
  return () => { tasks.delete(task) }
}

export async function runShutdownTasks(): Promise<void> {
  const pending = [...tasks]
  tasks.clear()
  await Promise.allSettled(pending.map(async (task) => {
    try {
      await task()
    } catch {
      // 退出清理单项失败不得阻止其余清理或让退出卡死。
    }
  }))
}

export function resetShutdownTasksForTests(): void {
  tasks.clear()
}
