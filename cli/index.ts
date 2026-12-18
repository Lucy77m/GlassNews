import { pathToFileURL } from 'node:url'
import { AGENT_MCP_SERVER_VERSION } from '../src/contracts/agent'
import { GlassNewsCoreService, type ToolEnvelope } from '../electron/mcp/core-service'
import { serveMcpStdio } from '../electron/mcp/protocol'

export interface CliIo {
  stdout: Pick<NodeJS.WriteStream, 'write'>
  stderr: Pick<NodeJS.WriteStream, 'write'>
  stdin?: NodeJS.ReadableStream
}

type OutputFormat = 'json' | 'table' | 'plain'

interface ParsedArgs {
  command: string
  positionals: string[]
  flags: Record<string, string | boolean>
}

const VALUE_FLAGS = new Set([
  'format', 'data-dir', 'port', 'token', 'limit', 'category', 'hours', 'max-chars', 'to', 'language',
  'date', 'url', 'period', 'days', 'start', 'end', 'network-mode', 'keys', 'title', 'note', 'action',
  'provider', 'depth', 'window-hours', 'channel', 'summary', 'items', 'domain', 'status', 'search',
  'dossier', 'platform', 'tags', 'angle', 'draft', 'topics', 'topic', 'brief-format',
  'name', 'query', 'exclude', 'scope', 'selection', 'freshness-days', 'quota', 'region', 'feed', 'template',
  'week', 'kind', 'theme', 'filename', 'language',
  'tier', 'capability', 'pack', 'pack-id',
  'offset', 'source', 'source-topic', 'target-topic', 'reason', 'headline', 'override',
])

const CLI_HELP = `GlassNews CLI ${AGENT_MCP_SERVER_VERSION}
用法：
  glassnews mcp                       启动 Stdio MCP 服务（供 Claude Desktop / Cursor / Codex / OpenClaw）
  glassnews status                    查看本机数据与权限状态
  glassnews topics [--limit 10] [--category ai] [--hours 24]
  glassnews topic <topicId>
  glassnews search <query> [--limit 10]
  glassnews read <url> [--max-chars 6000]
  glassnews comments-article <url> [--live] [--search-hn] [--platform v2ex] [--limit 50] （默认只读本地缓存；--live 才实时拉取公开评论）
  glassnews comments-topic <topicId> [--live] [--search-hn] [--platform v2ex] [--limit 50] （默认只读本地缓存；--live 才实时拉取公开评论）
  glassnews source-directory [query] [--tier all|cn-direct|global] [--category ai] [--capability comments] [--language zh] [--pack <packId>] [--limit 100]
  glassnews translate <text> --to ko
  glassnews github [--language TypeScript] [--limit 10]
  glassnews briefing [--date YYYY-MM-DD]
  glassnews highlights [--url <url>]
  glassnews watchlist
  glassnews health
  glassnews feeds
  glassnews timeline <topicId> [--limit 12]
  glassnews burst [--window-hours 24] [--category ai] [--limit 10]
  glassnews rules
  glassnews packs
  glassnews webhooks
  glassnews rumors [--domain all|tech-ai|finance-biz|society|ent-gossip|sports|general] [--status all|unverified|confirmed|debunked|disputed|market_signal] [--hours 168] [--limit 30]
  glassnews provenance <topicId>
  glassnews source-quality [--days 30]
  glassnews dossiers [--status all|inbox|researching|drafting|published] [--platform all|wechat|bilibili|xiaohongshu|research] [--limit 30]
  glassnews dossier <dossierId> [--topic <topicId>]
  glassnews brief <dossierId> [--topic <topicId>] [--platform wechat|bilibili|xiaohongshu|research] [--brief-format markdown|wechat-html|csl-json|bibtex|ris|gbt7714|apa7]
  glassnews dossier-save [--dossier <id>] --title <text> [--platform wechat] [--topics id1,id2] （需桌面端 + allowWrites）
  glassnews dossier-export <dossierId> [--platform research]                                    （需桌面端 + allowWrites）
  glassnews ask <query> [--scope query|selection|topic|article] [--topic <topicId>] [--url <url>] [--selection <text>]
  glassnews coverage <topicId>
  glassnews web-watches [--limit 50]
  glassnews search-watches [--provider bing-news-rss] [--limit 50]
  glassnews save-search-watch --name <text> --query <text> [--provider bing-news-rss] [--exclude a,b] [--category ai] [--region cn|global] [--freshness-days 7] [--quota 20] [--disabled] （需桌面端 + allowWrites）
  glassnews feed-sync-accounts [--enabled-only] [--limit 50]
  glassnews reading-stats [--days 7|30]
  glassnews entity-profile <entity> [--days 7|30]
  glassnews reading-history [--query <kw>] [--limit 30] [--offset 0]
  glassnews saved-searches
  glassnews diagnostics
  glassnews curate --action merge|split|revert [--source-topic <id>] [--target-topic <id>] [--topic <id>] [--source <id>] [--headline <text>] [--reason <text>] [--override <id>] （需桌面端 + allowWrites）
  glassnews weekly-review [--week 2026-W51] [--limit 10]
  glassnews export-briefing-html --kind daily|weekly|article [--date YYYY-MM-DD] [--week 2026-W51] [--topic <topicId>] [--url <articleUrl>] [--theme studio-white] [--language zh-CN] [--filename <name>] （需桌面端 + allowWrites + 已绑定 Vault）
  glassnews local-sync                                （需桌面端 + allowWrites + 已预配置同步）
  glassnews push --channel <id> --title <text> [--summary <text>] [--items '<json>'] （需 allowWebhookPush + 用户确认）
  glassnews resolve-range --period last_7_days
  glassnews sync [--network-mode cn-direct|global]        （需桌面端 + allowWrites）
  glassnews read-state --keys a,b [--unread]              （需桌面端 + allowWrites）
  glassnews bookmark <url> [--title ...] [--note ...]     （需桌面端 + allowWrites）
  glassnews feeds-manage --action add|remove|enable|disable --url <url>
  glassnews filters --muted a,b --boost x,y               （需桌面端 + allowWrites）
  glassnews debate <topicId> [--provider id]              （需桌面端 + allowAiExecution）
  glassnews swarm <topicId> [--provider id] [--depth quick|standard|deep]
全局参数：--format json|table|plain  --data-dir <dir>  --port <port>  --token <bearer>
`

export function parseCliArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = []
  const flags: Record<string, string | boolean> = {}
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token.startsWith('--')) {
      const raw = token.slice(2)
      if (raw.includes('=')) {
        const eq = raw.indexOf('=')
        flags[raw.slice(0, eq)] = raw.slice(eq + 1)
        continue
      }
      if (VALUE_FLAGS.has(raw)) {
        const next = argv[index + 1]
        if (next !== undefined && !next.startsWith('--')) {
          flags[raw] = next
          index += 1
        } else {
          flags[raw] = true
        }
      } else {
        flags[raw] = true
      }
    } else {
      positionals.push(token)
    }
  }
  const command = positionals.shift() ?? ''
  return { command, positionals, flags }
}

function flagString(flags: Record<string, string | boolean>, name: string): string | undefined {
  const value = flags[name]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function flagNumber(flags: Record<string, string | boolean>, name: string): number | undefined {
  const raw = flagString(flags, name)
  if (!raw) return undefined
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : undefined
}

function flagList(flags: Record<string, string | boolean>, name: string): string[] | undefined {
  const raw = flagString(flags, name)
  if (!raw) return undefined
  return raw.split(',').map((entry) => entry.trim()).filter(Boolean)
}

interface CommandSpec {
  tool: string
  args: Record<string, unknown>
}

export function mapCliCommand(parsed: ParsedArgs): CommandSpec | null {
  const { command, positionals, flags } = parsed
  const first = positionals[0]
  switch (command) {
    case 'resolve-range':
      return {
        tool: 'resolve_date_range',
        args: {
          ...(flagString(flags, 'period') ? { period: flagString(flags, 'period') } : {}),
          ...(flagNumber(flags, 'days') !== undefined ? { days: flagNumber(flags, 'days') } : {}),
          ...(flagString(flags, 'start') ? { startDate: flagString(flags, 'start') } : {}),
          ...(flagString(flags, 'end') ? { endDate: flagString(flags, 'end') } : {}),
        },
      }
    case 'topics':
      return {
        tool: 'get_trending_topics',
        args: {
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
          ...(flagString(flags, 'category') ? { category: flagString(flags, 'category') } : {}),
          ...(flagNumber(flags, 'hours') !== undefined ? { hours: flagNumber(flags, 'hours') } : {}),
        },
      }
    case 'topic':
      return { tool: 'get_topic_detail', args: { topicId: first ?? '' } }
    case 'search':
      return {
        tool: 'search_news',
        args: {
          query: positionals.join(' '),
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
        },
      }
    case 'read':
      return {
        tool: 'read_article',
        args: {
          url: first ?? '',
          ...(flagNumber(flags, 'max-chars') !== undefined ? { maxChars: flagNumber(flags, 'max-chars') } : {}),
        },
      }
    case 'comments-article':
      return {
        tool: 'get_article_comments',
        args: {
          url: first ?? '',
          ...(flags.live === true || flags['allow-live-fetch'] === true ? { allowLiveFetch: true } : {}),
          ...(flags['search-hn'] === true ? { searchHackerNews: true } : {}),
          ...(flagString(flags, 'platform') ? { platform: flagString(flags, 'platform') } : {}),
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
        },
      }
    case 'comments-topic':
      return {
        tool: 'get_topic_discussions',
        args: {
          topicId: first ?? '',
          ...(flags.live === true || flags['allow-live-fetch'] === true ? { allowLiveFetch: true } : {}),
          ...(flags['search-hn'] === true ? { searchHackerNews: true } : {}),
          ...(flagString(flags, 'platform') ? { platform: flagString(flags, 'platform') } : {}),
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
        },
      }
    case 'source-directory': {
      const query = flagString(flags, 'query') ?? positionals.join(' ').trim()
      const packId = flagString(flags, 'pack') ?? flagString(flags, 'pack-id')
      return {
        tool: 'browse_source_directory',
        args: {
          ...(query ? { query } : {}),
          ...(flagString(flags, 'tier') ? { tier: flagString(flags, 'tier') } : {}),
          ...(flagString(flags, 'category') ? { category: flagString(flags, 'category') } : {}),
          ...(flagString(flags, 'capability') ? { capability: flagString(flags, 'capability') } : {}),
          ...(flagString(flags, 'language') ? { language: flagString(flags, 'language') } : {}),
          ...(packId ? { packId } : {}),
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
        },
      }
    }
    case 'entity-profile':
      return {
        tool: 'get_entity_profile',
        args: {
          entity: first ?? positionals.join(' ').trim(),
          ...(flagNumber(flags, 'days') !== undefined ? { days: flagNumber(flags, 'days') } : {}),
        },
      }
    case 'reading-history':
      return {
        tool: 'list_reading_history',
        args: {
          ...(flagString(flags, 'query') ? { query: flagString(flags, 'query') } : {}),
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
          ...(flagNumber(flags, 'offset') !== undefined ? { offset: flagNumber(flags, 'offset') } : {}),
        },
      }
    case 'saved-searches':
      return { tool: 'list_saved_searches', args: {} }
    case 'diagnostics':
      return { tool: 'get_diagnostic_summary', args: {} }
    case 'curate': {
      const action = flagString(flags, 'action') ?? first ?? ''
      return {
        tool: 'curate_topic_cluster',
        args: {
          action,
          ...(flagString(flags, 'source-topic') ? { sourceTopicId: flagString(flags, 'source-topic') } : {}),
          ...(flagString(flags, 'target-topic') ? { targetTopicId: flagString(flags, 'target-topic') } : {}),
          ...(flagString(flags, 'reason') ? { reason: flagString(flags, 'reason') } : {}),
          ...(flagString(flags, 'topic') ? { topicId: flagString(flags, 'topic') } : {}),
          ...(flagString(flags, 'source') ? { sourceId: flagString(flags, 'source') } : {}),
          ...(flagString(flags, 'headline') ? { newHeadline: flagString(flags, 'headline') } : {}),
          ...(flagString(flags, 'override') ? { overrideId: flagString(flags, 'override') } : {}),
        },
      }
    }
    case 'translate':
      return {
        tool: 'translate_text',
        args: {
          text: positionals.join(' '),
          ...(flagString(flags, 'to') ? { targetLang: flagString(flags, 'to') } : {}),
        },
      }
    case 'github':
      return {
        tool: 'get_github_trending',
        args: {
          ...(flagString(flags, 'language') ? { language: flagString(flags, 'language') } : {}),
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
        },
      }
    case 'briefing':
      return {
        tool: 'get_daily_briefing',
        args: { ...(flagString(flags, 'date') ? { date: flagString(flags, 'date') } : {}) },
      }
    case 'highlights':
      return {
        tool: 'list_highlights',
        args: {
          ...(flagString(flags, 'url') ? { url: flagString(flags, 'url') } : {}),
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
        },
      }
    case 'watchlist':
      return { tool: 'list_watchlist', args: {} }
    case 'health':
      return { tool: 'get_source_health', args: {} }
    case 'feeds':
      return { tool: 'list_feeds', args: {} }
    case 'timeline':
      return {
        tool: 'get_topic_timeline',
        args: {
          topicId: first ?? '',
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
        },
      }
    case 'burst':
      return {
        tool: 'get_burst_radar',
        args: {
          ...(flagNumber(flags, 'window-hours') !== undefined ? { windowHours: flagNumber(flags, 'window-hours') } : {}),
          ...(flagString(flags, 'category') ? { category: flagString(flags, 'category') } : {}),
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
        },
      }
    case 'rules':
      return { tool: 'list_rules', args: {} }
    case 'packs':
      return { tool: 'list_source_packs', args: {} }
    case 'webhooks':
      return { tool: 'list_webhook_channels', args: {} }
    case 'rumors':
      return {
        tool: 'list_rumors',
        args: {
          ...(flagString(flags, 'domain') ? { domain: flagString(flags, 'domain') } : {}),
          ...(flagString(flags, 'status') ? { status: flagString(flags, 'status') } : {}),
          ...(flagNumber(flags, 'hours') !== undefined ? { hours: flagNumber(flags, 'hours') } : {}),
          ...(flagString(flags, 'search') ? { search: flagString(flags, 'search') } : {}),
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
        },
      }
    case 'provenance':
      return {
        tool: 'get_topic_provenance',
        args: { topicId: first ?? '' },
      }
    case 'source-quality':
      return {
        tool: 'get_source_quality',
        args: {
          ...(flagNumber(flags, 'days') !== undefined ? { days: flagNumber(flags, 'days') } : {}),
        },
      }
    case 'dossiers':
      return {
        tool: 'list_dossiers',
        args: {
          ...(flagString(flags, 'status') ? { status: flagString(flags, 'status') } : {}),
          ...(flagString(flags, 'platform') ? { targetPlatform: flagString(flags, 'platform') } : {}),
          ...(flagString(flags, 'search') ? { query: flagString(flags, 'search') } : {}),
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
        },
      }
    case 'dossier':
      return {
        tool: 'get_dossier_packet',
        args: {
          ...(first || flagString(flags, 'dossier') ? { dossierId: first ?? flagString(flags, 'dossier') } : {}),
          ...(flagString(flags, 'topic') ? { topicId: flagString(flags, 'topic') } : {}),
        },
      }
    case 'brief':
      return {
        tool: 'build_creator_brief',
        args: {
          ...(first || flagString(flags, 'dossier') ? { dossierId: first ?? flagString(flags, 'dossier') } : {}),
          ...(flagString(flags, 'topic') ? { topicId: flagString(flags, 'topic') } : {}),
          ...(flagString(flags, 'platform') ? { platform: flagString(flags, 'platform') } : {}),
          ...(flagString(flags, 'brief-format') ? { format: flagString(flags, 'brief-format') } : {}),
        },
      }
    case 'dossier-save':
      return {
        tool: 'save_dossier',
        args: {
          ...(flagString(flags, 'dossier') ? { dossierId: flagString(flags, 'dossier') } : {}),
          ...(flagString(flags, 'title') ?? first ? { title: flagString(flags, 'title') ?? first } : {}),
          ...(flagString(flags, 'angle') ? { angleNote: flagString(flags, 'angle') } : {}),
          ...(flagString(flags, 'platform') ? { targetPlatform: flagString(flags, 'platform') } : {}),
          ...(flagString(flags, 'status') ? { status: flagString(flags, 'status') } : {}),
          ...(flagList(flags, 'tags') ? { tags: flagList(flags, 'tags') } : {}),
          ...(flagString(flags, 'draft') ? { draftMarkdown: flagString(flags, 'draft') } : {}),
          ...(flagList(flags, 'topics') ? { addTopicIds: flagList(flags, 'topics') } : {}),
        },
      }
    case 'dossier-export':
      return {
        tool: 'export_dossier_to_vault',
        args: {
          dossierId: first ?? flagString(flags, 'dossier') ?? '',
          ...(flagString(flags, 'platform') ? { platform: flagString(flags, 'platform') } : {}),
        },
      }
    case 'ask':
      return {
        tool: 'ask_local_library',
        args: {
          query: positionals.join(' ').trim(),
          ...(flagString(flags, 'scope') ? { scopeKind: flagString(flags, 'scope') } : {}),
          ...(flagString(flags, 'topic') ? { scopeEntityId: flagString(flags, 'topic') } : {}),
          ...(flagString(flags, 'url') ? { scopeUrl: flagString(flags, 'url') } : {}),
          ...(flagString(flags, 'selection') ? { selectionText: flagString(flags, 'selection') } : {}),
        },
      }
    case 'coverage':
      return {
        tool: 'get_topic_coverage',
        args: { topicId: first ?? '' },
      }
    case 'web-watches':
      return {
        tool: 'list_web_watches',
        args: {
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
        },
      }
    case 'search-watches':
      return {
        tool: 'list_search_watches',
        args: {
          ...(flagString(flags, 'provider') ? { provider: flagString(flags, 'provider') } : {}),
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
        },
      }
    case 'save-search-watch':
      return {
        tool: 'save_search_watch',
        args: {
          ...(flagString(flags, 'feed') ? { feedId: flagString(flags, 'feed') } : {}),
          ...(flagString(flags, 'name') ?? first ? { name: flagString(flags, 'name') ?? first } : {}),
          ...(flagString(flags, 'query') ? { query: flagString(flags, 'query') } : {}),
          ...(flagString(flags, 'provider') ? { provider: flagString(flags, 'provider') } : {}),
          ...(flagString(flags, 'template') ? { customTemplateUrl: flagString(flags, 'template') } : {}),
          ...(flagList(flags, 'exclude') ? { excludeTerms: flagList(flags, 'exclude') } : {}),
          ...(flagString(flags, 'language') ? { language: flagString(flags, 'language') } : {}),
          ...(flagNumber(flags, 'freshness-days') !== undefined ? { freshnessDays: flagNumber(flags, 'freshness-days') } : {}),
          ...(flagString(flags, 'category') ? { category: flagString(flags, 'category') } : {}),
          ...(flagString(flags, 'region') ? { region: flagString(flags, 'region') } : {}),
          ...(flagNumber(flags, 'quota') !== undefined ? { dailyQuotaLimit: flagNumber(flags, 'quota') } : {}),
          ...(flags.disabled === true ? { enabled: false } : {}),
        },
      }
    case 'push': {
      let items: unknown[] | undefined
      const rawItems = flagString(flags, 'items')
      if (rawItems) {
        try {
          const parsed = JSON.parse(rawItems) as unknown
          if (Array.isArray(parsed)) items = parsed
        } catch {
          items = undefined
        }
      }
      return {
        tool: 'send_webhook_digest',
        args: {
          channelId: flagString(flags, 'channel') ?? first ?? '',
          title: flagString(flags, 'title') ?? '',
          ...(flagString(flags, 'summary') ? { summary: flagString(flags, 'summary') } : {}),
          ...(items ? { items } : {}),
        },
      }
    }
    case 'sync':
      return {
        tool: 'trigger_sync',
        args: { ...(flagString(flags, 'network-mode') ? { networkMode: flagString(flags, 'network-mode') } : {}) },
      }
    case 'read-state':
      return {
        tool: 'set_read_state',
        args: {
          keys: flagList(flags, 'keys') ?? [],
          read: flags.unread !== true,
        },
      }
    case 'bookmark':
      return {
        tool: 'toggle_bookmark',
        args: {
          url: first ?? flagString(flags, 'url') ?? '',
          ...(flagString(flags, 'title') ? { title: flagString(flags, 'title') } : {}),
          ...(flagString(flags, 'note') ? { note: flagString(flags, 'note') } : {}),
        },
      }
    case 'feeds-manage':
      return {
        tool: 'manage_rss_feed',
        args: {
          action: flagString(flags, 'action') ?? '',
          url: flagString(flags, 'url') ?? first ?? '',
          ...(flagString(flags, 'title') ? { label: flagString(flags, 'title') } : {}),
        },
      }
    case 'filters':
      return {
        tool: 'update_keyword_filters',
        args: {
          ...(flagList(flags, 'muted') ? { mutedKeywords: flagList(flags, 'muted') } : {}),
          ...(flagList(flags, 'boost') ? { boostKeywords: flagList(flags, 'boost') } : {}),
        },
      }
    case 'debate':
      return {
        tool: 'run_debate',
        args: {
          topicId: first ?? '',
          ...(flagString(flags, 'provider') ? { providerId: flagString(flags, 'provider') } : {}),
        },
      }
    case 'swarm':
      return {
        tool: 'run_swarm',
        args: {
          topicId: first ?? '',
          ...(flagString(flags, 'provider') ? { providerId: flagString(flags, 'provider') } : {}),
          ...(flagString(flags, 'depth') ? { depth: flagString(flags, 'depth') } : {}),
        },
      }
    case 'feed-sync-accounts':
      return {
        tool: 'list_feed_sync_accounts',
        args: {
          ...(flags['enabled-only'] === true ? { enabledOnly: true } : {}),
          ...(flagNumber(flags, 'limit') !== undefined ? { limit: flagNumber(flags, 'limit') } : {}),
        },
      }
    case 'reading-stats':
      return {
        tool: 'get_reading_stats',
        args: {
          ...(flagNumber(flags, 'days') !== undefined ? { days: flagNumber(flags, 'days') } : {}),
        },
      }
    case 'weekly-review':
      return {
        tool: 'generate_weekly_review',
        args: {
          ...(flagString(flags, 'week') ? { weekKey: flagString(flags, 'week') } : {}),
          ...(flagNumber(flags, 'limit') !== undefined ? { maxTopics: flagNumber(flags, 'limit') } : {}),
        },
      }
    case 'export-briefing-html': {
      const topicId = first ?? flagString(flags, 'topic')
      return {
        tool: 'export_briefing_html',
        args: {
          kind: flagString(flags, 'kind') ?? 'daily',
          ...(flagString(flags, 'date') ? { dateKey: flagString(flags, 'date') } : {}),
          ...(flagString(flags, 'week') ? { weekKey: flagString(flags, 'week') } : {}),
          ...(topicId ? { topicId } : {}),
          ...(flagString(flags, 'url') ? { articleUrl: flagString(flags, 'url') } : {}),
          ...(flagString(flags, 'theme') ? { paperTheme: flagString(flags, 'theme') } : {}),
          ...(flagString(flags, 'language') ? { language: flagString(flags, 'language') } : {}),
          ...(flagString(flags, 'filename') ? { filename: flagString(flags, 'filename') } : {}),
        },
      }
    }
    case 'local-sync':
      return { tool: 'trigger_local_sync', args: {} }
    default:
      return null
  }
}

function normalizedEnvelope(envelope: ToolEnvelope): { ok: boolean; data: unknown; error: unknown } {
  if (envelope.ok) return { ok: true, data: envelope.data, error: null }
  return { ok: false, data: null, error: envelope.error }
}

function pickRows(data: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(data)) return data.map((item) => (item && typeof item === 'object' ? item as Record<string, unknown> : { value: item }))
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>
    for (const key of ['comments', 'entries', 'topics', 'results', 'items', 'sources', 'feeds', 'highlights', 'briefings', 'trackedTopics', 'savedArticles', 'adapters', 'packs', 'rules', 'channels', 'dossiers', 'surgingTopics', 'newlyAppearedTopics', 'crossPlatformTopics', 'crossRegionLagTopics', 'hourlyMatrix', 'citations', 'webWatches', 'searchWatches', 'accounts']) {
      if (Array.isArray(record[key])) {
        return (record[key] as unknown[]).map((item) => (item && typeof item === 'object' ? item as Record<string, unknown> : { value: item }))
      }
    }
  }
  return []
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.replace(/\s+/g, ' ').slice(0, 80)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value).slice(0, 80)
}

export function renderTable(data: unknown): string {
  const rows = pickRows(data)
  if (rows.length === 0) return renderPlain(data)
  const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row)))).slice(0, 8)
  const widths = keys.map((key) => Math.max(key.length, ...rows.map((row) => formatCell(row[key]).length)))
  const renderRow = (values: string[]) => values.map((value, index) => value.padEnd(widths[index])).join('  ').trimEnd()
  return [renderRow(keys), renderRow(widths.map((width) => '-'.repeat(Math.min(width, 24)))), ...rows.map((row) => renderRow(keys.map((key) => formatCell(row[key]))))].join('\n')
}

export function renderPlain(data: unknown): string {
  if (data === null || data === undefined) return ''
  if (typeof data === 'string' || typeof data === 'number' || typeof data === 'boolean') return String(data)
  if (Array.isArray(data)) {
    return data.map((item) => (item && typeof item === 'object' ? JSON.stringify(item) : String(item))).join('\n')
  }
  return Object.entries(data as Record<string, unknown>)
    .map(([key, value]) => `${key}: ${typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value)}`)
    .join('\n')
}

export async function runCli(argv: string[], io: CliIo = { stdout: process.stdout, stderr: process.stderr, stdin: process.stdin }): Promise<number> {
  const parsed = parseCliArgs(argv)
  const { command, flags } = parsed
  const format = (flagString(flags, 'format') ?? 'table') as OutputFormat
  const writeOut = (text: string) => { io.stdout.write(text.endsWith('\n') ? text : `${text}\n`) }
  const writeErr = (text: string) => { io.stderr.write(text.endsWith('\n') ? text : `${text}\n`) }

  if (!command || command === 'help' || command === '--help' || flags.help === true) {
    writeOut(CLI_HELP.trimEnd())
    return command ? 0 : 1
  }

  const coreOptions = {
    dataDir: flagString(flags, 'data-dir'),
    agentToken: flagString(flags, 'token'),
    desktopBaseUrl: flagString(flags, 'port') ? `http://127.0.0.1:${flagNumber(flags, 'port')}` : undefined,
  }
  const core = new GlassNewsCoreService(coreOptions)

  if (command === 'mcp') {
    await serveMcpStdio(core, {
      input: (io.stdin ?? process.stdin) as NodeJS.ReadableStream as never,
      output: io.stdout as never,
    })
    return 0
  }

  let envelope: ToolEnvelope
  if (command === 'status') {
    envelope = core.describeCliStatus()
  } else {
    const spec = mapCliCommand(parsed)
    if (!spec) {
      envelope = { ok: false, error: { code: 'UNKNOWN_COMMAND', message: `未知命令：${command}。运行 glassnews --help 查看用法。` } }
    } else {
      envelope = await core.callTool(spec.tool, spec.args)
    }
  }

  if (format === 'json') {
    writeOut(JSON.stringify(normalizedEnvelope(envelope), null, 2))
  } else if (envelope.ok) {
    writeOut(format === 'plain' ? renderPlain(envelope.data) : renderTable(envelope.data))
  } else {
    writeErr(`${envelope.error.code}: ${envelope.error.message}`)
  }
  return envelope.ok ? 0 : 1
}

const isMain = (() => {
  try {
    const entry = process.argv[1]
    return Boolean(entry) && import.meta.url === pathToFileURL(entry).href
  } catch {
    return false
  }
})()

if (isMain) {
  void runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code
  }).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
