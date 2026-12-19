import type { RawExternalCommentInput } from './sanitize'
import {
  CommentNoticeError,
  finalizeCommentSource,
  type CommentArticleTarget,
  type CommentProvider,
  type CommentProviderMatch,
  type CommentProviderRuntime,
} from './types'

type Row = Record<string, unknown>

function record(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {}
}

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function count(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function parseUrl(raw: string | undefined): URL | null {
  if (!raw) return null
  try {
    return new URL(raw)
  } catch {
    return null
  }
}

function hostMatches(url: URL | null, host: string): boolean {
  if (!url) return false
  const name = url.hostname.toLowerCase()
  return name === host || name.endsWith(`.${host}`)
}

function platformIs(target: CommentArticleTarget, ...names: string[]): boolean {
  const platform = String(target.platform ?? '').trim().toLowerCase()
  return Boolean(platform) && names.includes(platform)
}

function digits(value: unknown): string {
  const raw = text(value)
  return /^\d{1,15}$/.test(raw) ? raw : ''
}

/** 从多条常见字段中取第一个非空字符串（兼容各平台 API 字段漂移）。 */
function pickText(row: Row, keys: string[]): string {
  for (const key of keys) {
    const value = text(row[key])
    if (value) return value
  }
  return ''
}

function pickNumber(row: Row, keys: string[]): number {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null) return count(row[key])
  }
  return 0
}

interface ThreadResultInput {
  id: CommentProvider['id']
  label: string
  raw: RawExternalCommentInput[]
  runtime: CommentProviderRuntime
  target: CommentArticleTarget
}

function finishThread(input: ThreadResultInput) {
  return finalizeCommentSource({
    provider: { id: input.id, label: input.label },
    raw: input.raw,
    runtime: input.runtime,
    target: input.target,
  })
}

function flattenJuejinChildren(
  rows: unknown[],
  depth: number,
  parentId: string | undefined,
  out: RawExternalCommentInput[],
): void {
  for (const item of rows) {
    const row = record(item)
    const info = record(row.reply_info ?? row.comment_info)
    const user = record(row.user_info ?? info.user_info)
    const id =
      pickText(info, ['comment_id', 'reply_id']) ||
      pickText(row, ['comment_id', 'reply_id']) ||
      text(row.id)
    const body =
      pickText(info, ['comment_content', 'reply_content', 'content']) ||
      pickText(row, ['comment_content', 'reply_content'])
    if (body) {
      out.push({
        externalId: id || undefined,
        parentId,
        author: pickText(user, ['user_name', 'name']) || pickText(row, ['user_name', 'author']),
        body,
        publishedAt: (info.ctime ?? row.ctime ?? row.create_time ?? null) as RawExternalCommentInput['publishedAt'],
        likeCount: pickNumber(info, ['digg_count', 'like_count']) || pickNumber(row, ['digg_count', 'like_count']),
        replyCount: pickNumber(info, ['reply_count']) || pickNumber(row, ['reply_count']),
        depth,
      })
    }
    const children = list(row.children ?? info.children ?? row.reply_infos ?? info.comment_replys)
    if (children.length > 0) {
      flattenJuejinChildren(children, Math.min(depth + 1, 2), id || undefined, out)
    }
  }
}

function flattenBilibiliReplies(
  rows: unknown[],
  depth: number,
  parentId: string | undefined,
  videoRef: string,
  out: RawExternalCommentInput[],
): void {
  for (const item of rows) {
    const row = record(item)
    const content = record(row.content)
    const member = record(row.member)
    const rpid = text(row.rpid) || text(row.rp_id)
    const body = text(content.message)
    if (body) {
      out.push({
        externalId: rpid || undefined,
        parentId,
        author: text(member.uname) || text(row.author),
        body,
        publishedAt: (row.ctime ?? null) as RawExternalCommentInput['publishedAt'],
        likeCount: count(row.like),
        replyCount: count(row.rcount),
        depth,
        url: `https://www.bilibili.com/video/${videoRef}#reply${rpid}`,
      })
    }
    const children = list(row.replies)
    if (children.length > 0) {
      flattenBilibiliReplies(children, Math.min(depth + 1, 2), rpid || undefined, videoRef, out)
    }
  }
}

export const V2EX_COMMENT_PROVIDER: CommentProvider = {
  id: 'v2ex',
  label: 'V2EX',
  networkTier: 'cn-direct',
  match(target) {
    const url = parseUrl(target.url)
    if (!platformIs(target, 'v2ex') && !hostMatches(url, 'v2ex.com')) return null
    const fromPath = url ? url.pathname.match(/^\/t\/(\d+)/)?.[1] ?? '' : ''
    const id = digits(target.externalItemId) || fromPath
    return id ? { externalId: id } : null
  },
  async fetchComments(match, runtime, target) {
    const payload = await runtime.http.requestJson(
      `https://www.v2ex.com/api/replies/show.json?topic_id=${encodeURIComponent(match.externalId)}`,
      { headers: { referer: 'https://www.v2ex.com/' } },
    )
    const rows = Array.isArray(payload) ? payload : list(record(payload).replies)
    const raw: RawExternalCommentInput[] = rows.map((item, index) => {
      const row = record(item)
      const member = record(row.member)
      const id = text(row.id) || `idx-${index}`
      return {
        externalId: id,
        author: text(member.username) || text(row.author),
        body: text(row.content_rendered) || text(row.content),
        publishedAt: (row.created ?? null) as RawExternalCommentInput['publishedAt'],
        likeCount: pickNumber(row, ['thanks', 'like_count']),
        depth: 0,
        url: `https://www.v2ex.com/t/${match.externalId}#reply${id}`,
      }
    })
    return finishThread({ id: 'v2ex', label: 'V2EX', raw, runtime, target })
  },
}

export const SSPAI_COMMENT_PROVIDER: CommentProvider = {
  id: 'sspai',
  label: '少数派 SSPai',
  networkTier: 'cn-direct',
  match(target) {
    const url = parseUrl(target.url)
    if (!platformIs(target, 'sspai') && !hostMatches(url, 'sspai.com')) return null
    const fromPath = url ? url.pathname.match(/\/post\/(\d+)/)?.[1] ?? '' : ''
    const id = digits(target.externalItemId) || fromPath
    return id ? { externalId: id } : null
  },
  async fetchComments(match, runtime, target) {
    const payload = await runtime.http.requestJson(
      `https://sspai.com/api/v1/comment/user/article/hot/page/get?article_id=${encodeURIComponent(match.externalId)}&limit=20&offset=0`,
      { headers: { referer: `https://sspai.com/post/${match.externalId}` } },
    )
    const root = record(payload)
    const data = record(root.data)
    const rows = Array.isArray(root.data)
      ? root.data
      : list(data.list ?? data.comments ?? root.list ?? payload)
    const raw: RawExternalCommentInput[] = rows.map((item, index) => {
      const row = record(item)
      const user = record(row.user ?? row.author)
      const id = pickText(row, ['id', 'comment_id']) || `idx-${index}`
      return {
        externalId: id,
        parentId: text(row.parent_id) || text(row.reply_id) || undefined,
        author: pickText(user, ['nickname', 'name']) || pickText(row, ['nickname', 'author']),
        body: pickText(row, ['content', 'comment', 'content_plain']),
        publishedAt: (row.created_time ?? row.timestamp ?? row.created_at ?? null) as RawExternalCommentInput['publishedAt'],
        likeCount: pickNumber(row, ['praise_count', 'like_count', 'likes_count']),
        replyCount: pickNumber(row, ['comment_count', 'reply_count']),
        url: `https://sspai.com/post/${match.externalId}#comment-${id}`,
      }
    })
    return finishThread({ id: 'sspai', label: '少数派 SSPai', raw, runtime, target })
  },
}

export const JUEJIN_COMMENT_PROVIDER: CommentProvider = {
  id: 'juejin',
  label: '掘金 Juejin',
  networkTier: 'cn-direct',
  match(target) {
    const url = parseUrl(target.url)
    if (!platformIs(target, 'juejin') && !hostMatches(url, 'juejin.cn')) return null
    const fromPath = url ? url.pathname.match(/\/post\/(\d+)/)?.[1] ?? '' : ''
    const id = digits(target.externalItemId) || fromPath
    return id ? { externalId: id } : null
  },
  async fetchComments(match, runtime, target) {
    const payload = await runtime.http.requestJson<Row>(
      'https://api.juejin.cn/interact_api/v1/comment/list',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://juejin.cn',
          referer: `https://juejin.cn/post/${match.externalId}`,
        },
        body: JSON.stringify({
          item_id: match.externalId,
          item_type: 2,
          cursor: '0',
          limit: 20,
          sort: 0,
          client_type: 2608,
        }),
      },
    )
    const errNo = Number(payload.err_no ?? 0)
    if (Number.isFinite(errNo) && errNo !== 0) {
      throw new Error(`掘金评论接口返回错误码 ${errNo}`)
    }
    const data = record(payload.data)
    const rows = Array.isArray(payload.data) ? payload.data : list(data.comments)
    const raw: RawExternalCommentInput[] = []
    flattenJuejinChildren(rows, 0, undefined, raw)
    return finishThread({ id: 'juejin', label: '掘金 Juejin', raw, runtime, target })
  },
}

function flattenThepaperReplies(
  rows: unknown[],
  depth: number,
  parentId: string | undefined,
  pageUrl: string,
  out: RawExternalCommentInput[],
): void {
  for (const item of rows) {
    const row = record(item)
    const user = record(row.userInfo ?? row.user ?? row.author)
    const id =
      pickText(row, ['commentId', 'id', 'comment_id', 'talkId']) || `idx-${out.length}`
    const body = pickText(row, ['content', 'comment', 'talk'])
    if (body) {
      out.push({
        externalId: id,
        parentId,
        author:
          pickText(user, ['sname', 'nickname', 'name']) ||
          pickText(row, ['userName', 'nickname', 'username', 'author']),
        body,
        publishedAt: (row.originCreateTime ??
          row.createTime ??
          row.pubTime ??
          row.createdAt ??
          null) as RawExternalCommentInput['publishedAt'],
        likeCount: pickNumber(row, ['praiseTimes', 'likeCount', 'like_count']),
        replyCount: pickNumber(row, ['replyCount', 'commentCount']) || list(row.commentReply).length,
        depth,
        url: pageUrl,
      })
    }
    const children = list(row.commentReply)
    if (children.length > 0) {
      flattenThepaperReplies(children, Math.min(depth + 1, 2), id, pageUrl, out)
    }
  }
}

export const THEPAPER_COMMENT_PROVIDER: CommentProvider = {
  id: 'thepaper',
  label: '澎湃新闻 ThePaper',
  networkTier: 'cn-direct',
  match(target) {
    const url = parseUrl(target.url)
    if (!platformIs(target, 'thepaper') && !hostMatches(url, 'thepaper.cn')) return null
    const fromPath = url ? url.pathname.match(/newsDetail(?:_forward)?_(\d+)/)?.[1] ?? '' : ''
    const id = digits(target.externalItemId) || fromPath
    return id ? { externalId: id } : null
  },
  async fetchComments(match, runtime, target) {
    const payload = await runtime.http.requestJson(
      'https://api.thepaper.cn/comment/news/comment/talkList',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://www.thepaper.cn',
          referer: `https://www.thepaper.cn/newsDetail_forward_${match.externalId}`,
        },
        body: JSON.stringify({
          contId: match.externalId,
          pageSize: 20,
          pageNum: 1,
        }),
      },
    )
    const root = record(payload)
    const data = record(root.data)
    const rows = list(data.list ?? data.comments ?? data.talkList ?? root.list ?? root.comments ?? payload)
    const raw: RawExternalCommentInput[] = []
    flattenThepaperReplies(
      rows,
      0,
      undefined,
      `https://www.thepaper.cn/newsDetail_forward_${match.externalId}`,
      raw,
    )
    return finishThread({ id: 'thepaper', label: '澎湃新闻 ThePaper', raw, runtime, target })
  },
}

export const DONGQIUDI_COMMENT_PROVIDER: CommentProvider = {
  id: 'dongqiudi',
  label: '懂球帝 Dongqiudi',
  networkTier: 'cn-direct',
  match(target) {
    const url = parseUrl(target.url)
    if (!platformIs(target, 'dongqiudi') && !hostMatches(url, 'dongqiudi.com')) return null
    const fromPath = url ? url.pathname.match(/\/articles?\/(\d+)/)?.[1] ?? '' : ''
    const id = digits(target.externalItemId) || fromPath
    return id ? { externalId: id } : null
  },
  async fetchComments(match, runtime, target) {
    const payload = await runtime.http.requestJson(
      `https://api.dongqiudi.com/v2/article/${encodeURIComponent(match.externalId)}/comment?size=20&page=1`,
      { headers: { referer: 'https://www.dongqiudi.com/' } },
    )
    const root = record(payload)
    const data = record(root.data)
    const users = new Map<string, string>()
    for (const item of list(data.user_list)) {
      const user = record(item)
      const uid = pickText(user, ['id', 'user_id'])
      const name = pickText(user, ['username', 'nickname', 'name'])
      if (uid && name) users.set(uid, name)
    }
    const rows = list(data.comment_list ?? data.comments ?? data.list ?? root.comments ?? root.list ?? payload)
    const raw: RawExternalCommentInput[] = rows.map((item, index) => {
      const row = record(item)
      const user = record(row.user ?? row.author)
      const id = pickText(row, ['id', 'comment_id']) || `idx-${index}`
      return {
        externalId: id,
        parentId: text(row.parent_id) || text(row.reply_id) || undefined,
        author:
          users.get(text(row.user_id)) ||
          pickText(user, ['nickname', 'name', 'username']) ||
          pickText(row, ['nickname', 'author']),
        body: pickText(row, ['content', 'comment']),
        publishedAt: (row.created_at ?? row.create_time ?? row.ctime ?? null) as RawExternalCommentInput['publishedAt'],
        likeCount: pickNumber(row, ['like_count', 'likes', 'up_count']),
        replyCount: pickNumber(row, ['reply_count', 'comment_count', 'reply_total']),
        url: `https://www.dongqiudi.com/articles/${match.externalId}`,
      }
    })
    return finishThread({ id: 'dongqiudi', label: '懂球帝 Dongqiudi', raw, runtime, target })
  },
}

/**
 * B站热门评论：只读公开 `/x/v2/reply` 接口。
 * 硬红线：绝不携带 Cookie、绝不破解 WBI 签名（w_rid/wts）、绝不调用登录接口；
 * 非 0 返回码（风控/登录/权限）立即诚实降级为 risk_control。
 */
export const BILIBILI_COMMENT_PROVIDER: CommentProvider = {
  id: 'bilibili',
  label: 'B站热门',
  networkTier: 'cn-direct',
  match(target) {
    const url = parseUrl(target.url)
    if (!platformIs(target, 'bilibili') && !hostMatches(url, 'bilibili.com') && !hostMatches(url, 'b23.tv')) {
      return null
    }
    const ext = text(target.externalItemId)
    if (/^BV[0-9A-Za-z]{6,14}$/i.test(ext) || /^av\d+$/i.test(ext) || digits(ext)) {
      return { externalId: ext }
    }
    const fromPath = url?.pathname.match(/\/video\/(BV[0-9A-Za-z]+|av\d+)/i)?.[1] ?? ''
    return fromPath ? { externalId: fromPath } : null
  },
  async fetchComments(match, runtime, target) {
    let videoRef = match.externalId
    let aid = ''
    const avMatch = /^av(\d+)$/i.exec(videoRef)
    if (avMatch) {
      aid = avMatch[1]
    } else if (/^BV/i.test(videoRef)) {
      const viewInfo = await runtime.http.requestJson<Row>(
        `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(videoRef)}`,
        { headers: { referer: `https://www.bilibili.com/video/${videoRef}` } },
      )
      const code = Number(viewInfo.code ?? 0)
      if (code !== 0) {
        throw new CommentNoticeError(
          'risk_control',
          `B站视频信息接口返回非公开状态（code=${Number.isFinite(code) ? code : 'unknown'}），已诚实降级 · GlassNews 不绕过登录墙或风控`,
          'risk_control',
        )
      }
      aid = digits(record(viewInfo.data).aid)
      if (!aid) {
        throw new CommentNoticeError('risk_control', 'B站视频信息未返回公开 aid，已诚实降级', 'risk_control')
      }
    } else {
      aid = digits(videoRef)
      videoRef = `av${aid}`
    }
    const payload = await runtime.http.requestJson<Row>(
      `https://api.bilibili.com/x/v2/reply?type=1&oid=${encodeURIComponent(aid)}&sort=2&pn=1&ps=20`,
      { headers: { referer: `https://www.bilibili.com/video/${videoRef}` } },
    )
    const code = Number(payload.code ?? 0)
    if (code !== 0) {
      throw new CommentNoticeError(
        'risk_control',
        `B站评论接口触发风控或需要登录（code=${Number.isFinite(code) ? code : 'unknown'}），已诚实降级 · GlassNews 不绕过登录墙或风控`,
        'risk_control',
      )
    }
    const data = record(payload.data)
    const raw: RawExternalCommentInput[] = []
    flattenBilibiliReplies(list(data.replies), 0, undefined, videoRef, raw)
    return finishThread({ id: 'bilibili', label: 'B站热门', raw, runtime, target })
  },
}

export const CN_COMMENT_PROVIDERS: readonly CommentProvider[] = [
  V2EX_COMMENT_PROVIDER,
  SSPAI_COMMENT_PROVIDER,
  JUEJIN_COMMENT_PROVIDER,
  THEPAPER_COMMENT_PROVIDER,
  DONGQIUDI_COMMENT_PROVIDER,
  BILIBILI_COMMENT_PROVIDER,
]

export type { CommentProviderMatch }
