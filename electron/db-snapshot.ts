import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync, constants } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { CURRENT_SCHEMA_VERSION, readSupportedSchemaVersion } from './backend/schema-version'

const folder = (file: string) => join(dirname(file),'db-snapshots')
export function listSnapshots(file: string) {
  const dir = folder(file)
  return existsSync(dir) ? readdirSync(dir,{withFileTypes:true})
    .filter(item=>item.isFile() && /^pre-v2[345]-\d+-[\da-f-]+\.db$/.test(item.name))
    .map(item=>item.name).sort().reverse() : []
}

export function checkDatabase(db: DatabaseSync) {
  return db.prepare('PRAGMA quick_check').get()?.quick_check === 'ok'
}

export function snapshotBeforeUpgrade(db: DatabaseSync,file: string) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='schema_meta'").get()) return false
  if (readSupportedSchemaVersion(db) >= CURRENT_SCHEMA_VERSION) return false
  const dir = folder(file)
  mkdirSync(dir,{recursive:true})
  const target = join(dir,`pre-v25-${Date.now()}-${randomUUID()}.db`)
  const partial = target+'.partial'
  if (db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()?.busy) throw new Error('SQLITE_BUSY')
  // Startup migration runs before any concurrent writers; after a TRUNCATE
  // checkpoint the main file is consistent, so a locked copy is faster and
  // avoids VACUUM INTO rewriting a large database page by page.
  try {
    copyFileSync(file, partial)
  } catch {
    try { db.prepare('VACUUM INTO ?').run(partial) } catch (error) { try { unlinkSync(partial) } catch { /* ignore */ } throw error }
  }
  renameSync(partial,target)
  for (const old of listSnapshots(file).slice(2)) unlinkSync(join(dir,old))
  return true
}

// Only called after native confirmation, with all live connections closed.
export function preserveCurrent(file: string) {
  const dir = join(folder(file),'before-restore-'+randomUUID())
  mkdirSync(dir,{recursive:true})
  for (const suffix of ['', '-wal','-shm','-journal']) {
    if (!suffix || existsSync(file+suffix)) copyFileSync(file+suffix,join(dir,'glassnews.db'+suffix),constants.COPYFILE_EXCL)
  }
  return dir
}

export function restoreSnapshot(file: string,name: string) {
  if (!listSnapshots(file).includes(name)) throw new Error('Invalid snapshot')
  const source = join(folder(file),name)
  if (!statSync(source).size) throw new Error('Empty snapshot')
  const db = new DatabaseSync(source,{readOnly:true})
  try {
    if (!checkDatabase(db) || !db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()) throw new Error('Invalid database')
    readSupportedSchemaVersion(db)
  } finally { db.close() }
  const dir = preserveCurrent(file)
  const staged = join(dir,'selected.db')
  copyFileSync(source,staged)
  replaceClosedDatabase(file,staged)
}

export function replaceClosedDatabase(file: string,staged: string) {
  const moved: string[] = []
  try {
    for (const suffix of ['-wal','-shm','-journal']) {
      if (!existsSync(file+suffix)) continue
      renameSync(file+suffix,staged+suffix+'.old')
      moved.push(suffix)
    }
    renameSync(staged,file)
  } catch (error) {
    for (const suffix of moved) renameSync(staged+suffix+'.old',file+suffix)
    throw error
  }
}
