import { Capacitor } from '@capacitor/core'
import { CapacitorSqliteMobileRepository } from './capacitor-sqlite-driver'
import { IndexedDbMobileRepository } from './indexeddb-driver'
import { InMemoryMobileRepository, type MobileRepository } from './driver'

export * from './schema'
export * from './driver'
export * from './retention'
export { CapacitorSqliteMobileRepository } from './capacitor-sqlite-driver'
export { IndexedDbMobileRepository } from './indexeddb-driver'

let singletonRepo: MobileRepository | null = null
let openingRepo: Promise<MobileRepository> | null = null

export async function createMobileRepository(): Promise<MobileRepository> {
  if (singletonRepo) return singletonRepo
  openingRepo ??= openMobileRepository().finally(() => { openingRepo = null })
  return openingRepo
}

async function openMobileRepository(): Promise<MobileRepository> {
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('CapacitorSQLite')) {
    // An existing native library that fails to open must not look like an empty web library.
    const sqliteRepo = new CapacitorSqliteMobileRepository()
    await sqliteRepo.init()
    singletonRepo = sqliteRepo
    return sqliteRepo
  }

  if (typeof indexedDB !== 'undefined') {
    try {
      const idbRepo = new IndexedDbMobileRepository()
      await idbRepo.init()
      singletonRepo = idbRepo
      return idbRepo
    } catch {
      // Fallback to memory repository if IndexedDB is blocked
    }
  }

  const memRepo = new InMemoryMobileRepository()
  await memRepo.init()
  singletonRepo = memRepo
  return memRepo
}

export function resetMobileRepositoryForTests(): void {
  singletonRepo = null
  openingRepo = null
}
