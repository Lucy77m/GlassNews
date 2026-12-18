// Test-only Electron entry for R24 recovery E2E. Patches native dialog responses
// then imports the built main process, so tests can exercise startup recovery
// without blocking on OS modal dialogs. Never loaded by production builds.
import { appendFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { dialog } from 'electron'

const logPath = process.env.GLASSNEWS_E2E_DIALOG_LOG
const responses = (process.env.GLASSNEWS_E2E_DIALOG_RESPONSES ?? '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)
  .map(Number)
let cursor = 0

function record(kind, args) {
  if (!logPath) return
  const options = args.find(
    (value) => value && typeof value === 'object' && !Array.isArray(value) && 'buttons' in value,
  )
  appendFileSync(
    logPath,
    JSON.stringify({
      kind,
      message: options?.message ?? '',
      detail: options?.detail ?? '',
      buttons: options?.buttons ?? [],
    }) + '\n',
  )
}

function nextResponse(args, fallback) {
  record('message', args)
  if (cursor < responses.length) {
    const response = responses[cursor]
    cursor += 1
    return response
  }
  return fallback
}

dialog.showMessageBoxSync = (...args) => nextResponse(args, 0)
dialog.showMessageBox = async (...args) => ({
  response: nextResponse(args, 0),
  checkboxChecked: false,
})
dialog.showErrorBox = (...args) => record('error', args)
const savePath = process.env.GLASSNEWS_E2E_SAVE_PATH
if (savePath) {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: savePath })
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [savePath] })
}

const mainEntry = pathToFileURL(resolve(import.meta.dirname, '../../out/main/index.js')).href
await import(mainEntry)
