import type { SourceItem } from '@/contracts/glassnews'
import { resolveDistinctSummary } from '@/lib/editorial-display'

// Every clause must match. Keep mixed news and calls to action intact.
const PROMOTION = /^(?:(?:点击上方蓝字|扫码)?关注(?:我们|公众号)(?:并扫码进群)?|扫码(?:进群|关注)|回复[“「"]资料[”」"]即可免费领取完整版|数量有限先到先得|设为星标(?:不错过每一次更新)?|转发本文可参与抽奖)$/u

export function topicSummary(headline: string, summary?: string | null) {
  const text = resolveDistinctSummary(headline, summary)
  const clauses = text?.split(/[，,。！!；;\n]+/u).map(part => part.trim()).filter(Boolean)
  return clauses?.length && clauses.every(part => PROMOTION.test(part)) ? null : text
}

/** Return the source itself so the link and the verbatim text cannot diverge. */
export function quotedLead(headline: string, sources: readonly SourceItem[]) {
  return sources.find(source => {
    const excerpt = source.excerpt?.trim()
    if (!excerpt || Array.from(excerpt).length < 60) return false
    if (!topicSummary(headline, excerpt) || !topicSummary(source.title, excerpt)) return false
    if (/扫码|关注(?:我们|公众号)|点击上方|转发本文|长按识别|subscribe now/iu.test(excerpt)) return false
    return ![headline, source.title].some(title => title.trim() && excerpt.startsWith(title.trim()))
  })
}
