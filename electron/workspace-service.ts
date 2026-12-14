import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

function atomicWriteFile(filePath: string, data: string): void {
  const dir = dirname(filePath)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const tempPath = `${filePath}.tmp.${process.pid}`
  writeFileSync(tempPath, data, 'utf8')
  renameSync(tempPath, filePath)
}

export function getWorkspacePath(): string {
  return join(app.getPath('userData'), 'workspace.json')
}

export function readStoredWorkspace(): unknown {
  const filePath = getWorkspacePath()
  if (!existsSync(filePath)) return null
  return JSON.parse(readFileSync(filePath, 'utf8')) as unknown
}

export function writeStoredWorkspace(data: unknown): void {
  atomicWriteFile(getWorkspacePath(), JSON.stringify(data, null, 2))
}

export function resetStoredWorkspace(): void {
  const filePath = getWorkspacePath()
  if (existsSync(filePath)) renameSync(filePath, `${filePath}.bak.${Date.now()}`)
}
