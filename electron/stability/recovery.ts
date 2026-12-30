import { app, dialog } from 'electron'
import { existsSync, copyFileSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { closeDatabase, getDatabase, getDatabasePath } from '../backend/database'
import { checkDatabase, listSnapshots, preserveCurrent, restoreSnapshot } from '../db-snapshot'
import { AUTO_BACKUP_DIR_NAME, listAutoBackupFiles } from '../auto-backup-service'
import { restoreFullWorkspaceBackupFromFile, validateBackupPayload } from '../backup-service'
import { readBackupFile } from '../backup-file'
import { mainLocaleFromSettings } from '../i18n-main'
import { readStoredSettings } from '../settings-service'
import { r24 as zh } from '../../src/i18n/locales/zh-CN/r24'
import { r24 as en } from '../../src/i18n/locales/en-US/r24'
import { r24 as ja } from '../../src/i18n/locales/ja-JP/r24'
import { r24 as ko } from '../../src/i18n/locales/ko-KR/r24'
import { recordEvent } from '../backend/health-snapshot'
import { IncompatibleSchemaError, readSupportedSchemaVersion } from '../backend/schema-version'

export function messages() {
  return {'zh-CN':zh,'en-US':en,'ja-JP':ja,'ko-KR':ko}[mainLocaleFromSettings(readStoredSettings())]
}

export function confirmRestore(name:string) {
  const t=messages()
  return dialog.showMessageBoxSync({type:'warning',message:t['r24.restore'],detail:name,
    buttons:[t['r24.cancel'],t['r24.restore']],defaultId:0,cancelId:0})===1
}

function exportClosed(file:string) {
  const selected=dialog.showOpenDialogSync({properties:['openDirectory']})?.[0]
  if (!selected) return
  const dir=join(selected,'GlassNews-'+randomUUID())
  mkdirSync(dir)
  for (const ext of ['','-wal','-shm','-journal']) {
    if (existsSync(file+ext)) copyFileSync(file+ext,join(dir,'glassnews.db'+ext))
  }
}

function recoverCorrupt(file:string,backup:string) {
  const dir=preserveCurrent(file)
  const moved:string[]=[]
  let originalMoved=false
  try {
    for (const ext of ['-wal','-shm','-journal','']) {
      if (!existsSync(file+ext)) continue
      renameSync(file+ext,join(dir,'original.db'+ext))
      moved.push(ext)
    }
    originalMoved=true
    getDatabase()
    if (!restoreFullWorkspaceBackupFromFile(backup).ok) throw Error('Restore failed')
  } catch (error) {
    closeDatabase()
    for (const ext of ['','-wal','-shm','-journal']) {
      if (originalMoved) {
        if (existsSync(file+ext)) renameSync(file+ext,join(dir,'failed.db'+ext))
      }
    }
    for (const ext of moved) renameSync(join(dir,'original.db'+ext),file+ext)
    throw error
  }
  recordEvent(getDatabase(),'integrity-failed','error')
}

/** Goes through the copies newest first. One that cannot be used says why, and the next one stays within reach. */
function chooseAutoBackup(file:string,dir:string,names:string[]) {
  const t=messages()
  for (const [index,name] of names.entries()) {
    const path=join(dir,name)
    const problem=autoBackupProblem(path)
    const actions=[...(problem?[]:['restore'] as const),...(index<names.length-1?['next'] as const:[])]
    const choice=dialog.showMessageBoxSync({type:'warning',message:problem?t[problem]:t['r24.restore'],detail:name,
      buttons:[t['r24.cancel'],...actions.map(action=>action==='next'?t['r24.nextBackup']:t['r24.restore'])],defaultId:0,cancelId:0})
    const action=actions[choice-1]
    if (!action) return false
    if (action==='next') continue
    try {
      recoverCorrupt(file,path)
      return true
    } catch { dialog.showErrorBox('GlassNews',t['r24.failed']) }
  }
  return false
}

function autoBackupProblem(path:string) {
  const read=readBackupFile(path)
  if (!read.ok) return read.problem==='too_large'?'r24.backupTooLarge':'r24.backupUnreadable'
  return validateBackupPayload(read.payload).ok?null:'r24.backupInvalid'
}

function marker(file:string,kind:string) { return file+'.'+kind }

export function markRecovery(file:string,kind:'migration-failed'|'snapshot-restored') {
  try { writeFileSync(marker(file,kind),'1') } catch { /* Disk may be full. */ }
}

/** The library is intact, so no restore is offered. The user can only close, or take a copy first. */
function explainIncompatible(file:string,error:IncompatibleSchemaError) {
  const t=messages()
  const newer=error.problem==='SCHEMA_NEWER_THAN_SUPPORTED'
  const choice=dialog.showMessageBoxSync({type:'warning',message:newer?t['r24.schemaNewer']:t['r24.schemaInvalid'],
    detail:error.found,buttons:[t['r24.close'],t['r24.save']],defaultId:0,cancelId:0})
  if (choice!==1) return
  try { exportClosed(file) } catch { dialog.showErrorBox('GlassNews',t['r24.failed']) }
}

export function prepareDatabase() {
  const file=getDatabasePath()
  let valid=!existsSync(file)
  try {
    if (!valid) {
      const db=new DatabaseSync(file,{readOnly:true})
      try {
        valid=checkDatabase(db)
        if (valid) readSupportedSchemaVersion(db)
      } finally { db.close() }
    }
    if (valid) {
      const db=getDatabase()
      for (const kind of ['migration-failed','snapshot-restored']) {
        const path=marker(file,kind)
        if (existsSync(path)) {
          try {
            recordEvent(db,kind,kind==='migration-failed'?'error':'info')
            unlinkSync(path)
          } catch { /* retry on next launch */ }
        }
      }
      return true
    }
  } catch (error) {
    closeDatabase()
    if (error instanceof IncompatibleSchemaError) {
      explainIncompatible(file,error)
      return false
    }
    if (valid) markRecovery(file,'migration-failed')
  }
  const t=messages()
  let recovered=false
  try {
    const dir=join(app.getPath('userData'),AUTO_BACKUP_DIR_NAME)
    const options=valid ? listSnapshots(file) : listAutoBackupFiles(dir)
    const name=options[0]
    const choice=dialog.showMessageBoxSync({type:'error',message:valid?t['r24.migration']:t['r24.integrity'],
      detail:options.slice(0,5).join('\n'),defaultId:0,cancelId:0,
      buttons:[t['r24.cancel'],t['r24.save'],...(name?[t['r24.restore']]:[])]})
    if (choice===1) exportClosed(file)
    if (choice===2 && name) {
      if (!valid) recovered=chooseAutoBackup(file,dir,options)
      else if (confirmRestore(name)) {
        restoreSnapshot(file,name)
        markRecovery(file,'snapshot-restored')
      }
    }
  } catch { dialog.showErrorBox('GlassNews',t['r24.failed']) }
  return recovered
}
