import type { DatabaseSync } from 'node:sqlite'
import { getCurationSourceKeys } from '../../src/core/personal-curation-pure'
import { isCurationSourceKey } from '../../src/core/personal-curation-key-pure'

/**
 * 把界面上显示的来源名对应到降权/静音使用的稳定键。
 * 只收能唯一确定的来源；同名多源不猜，也不返回。
 */
export function loadSourceLabelKeys(db: DatabaseSync): Record<string, string> {
  const keysByLabel = new Map<string, Set<string>>()
  const add = (label: unknown, key: string) => {
    const name = String(label ?? '').trim()
    if (!name || !isCurationSourceKey(key)) return
    const keys = keysByLabel.get(name) ?? new Set<string>()
    keysByLabel.set(name, keys.add(key))
  }
  const adapters = db.prepare("SELECT DISTINCT platform, source_label FROM sources WHERE platform <> 'rss'").all()
  for (const { platform, source_label } of adapters) {
    const [key] = getCurationSourceKeys({ platform: String(platform) })
    if (!key) continue
    add(platform, key)
    add(source_label, key)
  }
  const titled = new Map<string, Set<string>>()
  const feeds = db.prepare(`
    SELECT DISTINCT s.source_label, f.id, f.title FROM feed_sources fs
      JOIN feeds f ON f.id = fs.feed_id JOIN sources s ON s.id = fs.source_id
     WHERE s.platform = 'rss'
  `).all()
  for (const { source_label, id, title } of feeds) {
    const key = `feed:${String(id)}`
    add(source_label, key)
    // 一篇文章可能同时出现在多个订阅里；订阅标题与来源名一致时以该订阅为准。
    const label = String(source_label ?? '').trim()
    if (label && String(title ?? '').trim() === label) titled.set(label, (titled.get(label) ?? new Set<string>()).add(key))
  }
  const result: Record<string, string> = {}
  for (const [label, keys] of keysByLabel) {
    const exact = titled.get(label)
    const hasAdapter = [...keys].some((key) => key.startsWith('adapter:'))
    const chosen = keys.size > 1 && !hasAdapter && exact ? exact : keys
    if (chosen.size === 1) result[label] = [...chosen][0]!
  }
  return result
}
