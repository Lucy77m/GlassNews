export const WINDOWS_JUMP_TASKS = ['refresh', 'briefing', 'capture'] as const
export type WindowsJumpTask = typeof WINDOWS_JUMP_TASKS[number]
const JUMP_TASK_FLAG = '--glassnews-jump-task'

export function windowsJumpTaskArgument(task: WindowsJumpTask): string {
  return `${JUMP_TASK_FLAG}=${task}`
}

/** A task carries exactly one fixed verb, never a URL, path, or argument payload. */
export function readWindowsJumpTask(argv: readonly string[]): WindowsJumpTask | undefined {
  const selectors = argv.filter(arg => arg === JUMP_TASK_FLAG || arg.startsWith(JUMP_TASK_FLAG + '='))
  // Preserve the existing document deep-link path when both forms appear.
  if (selectors.length !== 1 || argv.some(arg => /^glassnews:\/\//i.test(arg))) return
  return WINDOWS_JUMP_TASKS.find(task => selectors[0] === windowsJumpTaskArgument(task))
}

const nativeMenuCommands = ['windows-shell:briefing', 'windows-shell:pause-sync', 'windows-shell:resume-sync', 'windows-shell:paper'] as const
export type WindowsShellCommand = typeof nativeMenuCommands[number]

export function isWindowsShellCommand(command: unknown): command is WindowsShellCommand {
  return nativeMenuCommands.some(value => value === command)
}

// Also bound pre-renderer bursts. Only these fixed notifications are replayable.
export const MAX_PENDING_WINDOWS_SHELL_COMMANDS = 8

export function createAppMenuCommandRouter() {
  const listeners = new Set<(command: string) => unknown>()
  const pending: WindowsShellCommand[] = []
  return {
    receive(command: unknown) {
      if (typeof command !== 'string') return
      if (!isWindowsShellCommand(command)) {
        if (command.startsWith('windows-shell:')) return
        for (const listener of listeners) listener(command)
        return
      }
      for (const listener of listeners) if (listener(command) === true) return
      if (pending.length < MAX_PENDING_WINDOWS_SHELL_COMMANDS) pending.push(command)
    },
    subscribe(listener: (command: string) => unknown) {
      listeners.add(listener)
      for (let i = 0; i < pending.length;) {
        if (listener(pending[i]) === true) pending.splice(i, 1)
        else i += 1
      }
      return () => { listeners.delete(listener) }
    },
  }
}
