import { app } from 'electron'
import { runShutdownTasks } from './shutdown'

/**
 * R27 C-08：退出前先执行异步清理任务（如等待 MCP 回环服务关闭），完成后再继续 will-quit 清理。
 * 仅拦截首次 before-quit；清理完成后再次 app.quit() 放行，避免与既有 will-quit 清理重复交错。
 */
export function installGracefulQuit(onBeforeQuit: () => void): void {
  let started = false
  let completed = false
  app.on('before-quit', (event) => {
    try {
      onBeforeQuit()
    } catch {
      // 退出前标志刷新失败不应阻止退出流程。
    }
    if (completed) return
    event.preventDefault()
    if (started) return
    started = true
    void runShutdownTasks().finally(() => {
      completed = true
      app.quit()
    })
  })
}
