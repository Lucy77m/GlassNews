/**
 * R23 W6 · 研判/推演 prompt 证据护栏（纯函数，便于 Mock 单测）。
 * 统一注入：R18 去重一手来源优先、待证/已辟谣传闻风险标注，以及默认关闭、
 * 需显式勾选且与模拟推演严格隔离的「已缓存真实公开评论摘要」。
 */

export interface CachedCommentDigestItem {
  author?: string
  body?: string
  likeCount?: number
}

export interface PromptGuardrailOptions {
  unverifiedCount?: number
  debunkedCount?: number
  cachedComments?: CachedCommentDigestItem[]
}

export const MAX_CACHED_COMMENT_DIGEST = 15
const MAX_COMMENT_BODY = 200

function sanitizeCommentBody(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_COMMENT_BODY)
}

export function buildCachedCommentsDigest(
  comments: CachedCommentDigestItem[] | undefined,
  max = MAX_CACHED_COMMENT_DIGEST,
): string {
  if (!Array.isArray(comments)) return ''
  const lines: string[] = []
  for (const comment of comments.slice(0, max)) {
    const body = sanitizeCommentBody(comment?.body)
    if (!body) continue
    const author = String(comment?.author ?? '').trim().slice(0, 40) || '匿名网友'
    const likes = Number(comment?.likeCount)
    lines.push(`- ${author}：${body}${Number.isFinite(likes) && likes > 0 ? `（${likes} 赞）` : ''}`)
  }
  return lines.join('\n')
}

export function buildEvidenceGuardrails(options: PromptGuardrailOptions = {}): string {
  const blocks: string[] = [
    '## 证据优先级与风险约束',
    '- 优先采用 R18 已去重的第一手来源；相似转载与二级转述不得重复计入事实依据，也不得当作独立佐证。',
  ]
  const unverified = Math.max(0, Math.floor(Number(options.unverifiedCount ?? 0) || 0))
  const debunked = Math.max(0, Math.floor(Number(options.debunkedCount ?? 0) || 0))
  if (unverified > 0) {
    blocks.push(`- 该议题存在 ${unverified} 条待证传闻：涉及传闻的论断必须显式标注「传闻待证 · 未经独立核实」，严禁当作既成事实引用。`)
  }
  if (debunked > 0) {
    blocks.push(`- 该议题存在 ${debunked} 条已辟谣传闻：严禁把已辟谣内容当作事实引用或论据。`)
  }
  const digest = buildCachedCommentsDigest(options.cachedComments)
  if (digest) {
    blocks.push(
      '',
      `## 已缓存真实公开评论摘要（${Math.min(options.cachedComments?.length ?? 0, MAX_CACHED_COMMENT_DIGEST)} 条 · 与模拟推演严格隔离）`,
      '以下为真实公开网友评论，仅作舆情参考，不代表事实结论；下方所有模拟发言均为合成内容，不是这些真实评论。',
      digest,
    )
  }
  return blocks.join('\n')
}
