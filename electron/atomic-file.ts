import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

const pendingWrites = new Map<string, Promise<void>>()

export function serializeFileOperation(path: string, operation: () => Promise<void>): Promise<void> {
  const current = (pendingWrites.get(path) ?? Promise.resolve()).catch(() => {}).then(operation)
  pendingWrites.set(path, current)
  const clear = () => {
    if (pendingWrites.get(path) === current) pendingWrites.delete(path)
  }
  void current.then(clear, clear)
  return current
}

export function writeAtomicFile(path: string, serialize: () => string): Promise<void> {
  return serializeFileOperation(path, async () => {
    await mkdir(dirname(path), { recursive: true })
    const temp = path + '.tmp.' + process.pid
    try {
      await writeFile(temp, serialize(), 'utf8')
      await rename(temp, path)
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {})
      throw error
    }
  })
}
