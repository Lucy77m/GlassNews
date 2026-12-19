/**
 * Stage A3 D6 — Local storage occupancy visualization + per-category safe cleanup + SQLite
 * `integrity_check` / `VACUUM` for GlassNews Mobile. Pinned offline articles and dossier assets are
 * never removed; IndexedDB / Memory drivers return an honest `unsupported` integrity status.
 */
import type {
  MobileIntegrityReport,
  MobileRepository,
  MobileStorageCleanupCategory,
  MobileStorageCleanupReport,
  MobileStorageStats,
} from '@/mobile/storage'

export async function getMobileStorageReport(repo: MobileRepository): Promise<MobileStorageStats> {
  return repo.getStorageStats()
}

export async function cleanupMobileStorage(
  repo: MobileRepository,
  category: MobileStorageCleanupCategory,
): Promise<MobileStorageCleanupReport> {
  return repo.cleanupStorageByCategory(category)
}

export async function runMobileStorageIntegrityCheck(repo: MobileRepository): Promise<MobileIntegrityReport> {
  return repo.runIntegrityCheck()
}

export async function vacuumMobileStorage(repo: MobileRepository): Promise<MobileIntegrityReport> {
  return repo.vacuum()
}

const DEAD_SOURCE_FAILURE_THRESHOLD = 3

/**
 * Diagnose & one-click disable dead adapters (≥3 consecutive failures). Returns disabled adapter IDs;
 * does not touch already-disabled adapters and never mutates the network mode.
 */
export async function disableMobileDeadSources(
  repo: MobileRepository,
): Promise<{ ok: boolean; disabled: string[] }> {
  const [states, settings] = await Promise.all([repo.listAdapterStates(), repo.getSettings()])
  const already = new Set(settings.disabledAdapters)
  const dead = states
    .filter((s) => s.consecutive_failures >= DEAD_SOURCE_FAILURE_THRESHOLD && !already.has(s.adapter_id))
    .map((s) => s.adapter_id)
  if (dead.length === 0) return { ok: true, disabled: [] }
  await repo.saveSettings({ disabledAdapters: [...settings.disabledAdapters, ...dead] })
  return { ok: true, disabled: dead }
}

/** Human-facing per-category cleanup descriptors (used by the storage health card). */
export function describeMobileStorageCategories(): Array<{ category: MobileStorageCleanupCategory; protectedNote: string }> {
  return [
    { category: 'offline-articles', protectedNote: '已固定离线与选题单引用的正文不会被清理' },
    { category: 'comment-cache', protectedNote: '外部评论缓存为可再生公网缓存，可在下次按需重新拉取' },
    { category: 'translation-cache', protectedNote: '翻译缓存可再生，清理不影响阅读' },
    { category: 'sync-runs', protectedNote: '仅清理同步运行审计记录，不影响同步数据' },
    { category: 'copilot-messages', protectedNote: '清理副驾驶会话历史，不影响本地证据库' },
  ]
}
