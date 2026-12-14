import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

type TierClassification = 'DEFAULT_ON' | 'OPTIONAL' | 'DEGRADED_OR_BLOCKED';

interface ParsedItem {
  title: string;
  url: string;
  timestamp: string | null;
  summaryOrHeat: string | null;
}

interface CandidateSpec {
  key: string;
  label: string;
  url: string;
  headers?: Record<string, string>;
  parse: (body: string, contentType: string) => ParsedItem[];
}

interface PlatformSpec {
  id: string;
  name: string;
  role: string;
  hasArticlePrecheck: boolean;
  candidates: CandidateSpec[];
}

interface RoundSample {
  round: number;
  ok: boolean;
  status: number | null;
  finalUrl: string;
  elapsedMs: number;
  loginOrWafReason: string | null;
  error: string | null;
  itemCount: number;
  items: ParsedItem[];
}

interface CandidateMetrics {
  key: string;
  label: string;
  url: string;
  okRounds: number;
  totalRounds: number;
  statuses: Array<number | null>;
  minMs: number;
  medianMs: number;
  p95Ms: number;
  loginOrWafReason: string | null;
  errors: string[];
  itemCount: number;
  titleRate: number;
  urlRate: number;
  timestampRate: number;
  summaryOrHeatRate: number;
  sampleTitle: string;
  sampleUrl: string;
  classification: TierClassification;
}

interface ArticlePrecheckResult {
  targetUrl: string;
  finalUrl: string;
  status: number | null;
  elapsedMs: number;
  loginOrWafReason: string | null;
  htmlBytes: number;
  plainTextChars: number;
  error: string | null;
  readabilityViable: boolean;
}

interface PlatformReport {
  id: string;
  name: string;
  role: string;
  bestCandidate: CandidateMetrics;
  allCandidates: CandidateMetrics[];
  articlePrecheck: ArticlePrecheckResult | null;
}

const REQUEST_TIMEOUT_MS = 8000;
const ROUND_COUNT = 3;
const ROUND_DELAY_MS = 300;
const CONCURRENCY_LIMIT = 4;

const DEFAULT_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function clsSign(params: Record<string, string | number>): string {
  const sorted = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  const sha1Hex = createHash('sha1').update(sorted).digest('hex');
  return createHash('md5').update(sha1Hex).digest('hex');
}

function buildClsUrl(base: string, params: Record<string, string | number>, withSign: boolean): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    search.set(k, String(v));
  }
  if (withSign) {
    search.set('sign', clsSign(params));
  }
  return `${base}?${search.toString()}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeHtmlEntities(input: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    mdash: '—',
    ndash: '–',
    hellip: '…',
    lsquo: '‘',
    rsquo: '’',
    ldquo: '“',
    rdquo: '”',
  };
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&([a-zA-Z]+);/g, (full, name: string) => named[name] ?? full)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  );
}

function parseRssOrAtom(xml: string): ParsedItem[] {
  const cleaned = xml.replace(/^\uFEFF/, '');
  const items: ParsedItem[] = [];

  const rssItemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null = null;
  while ((match = rssItemRegex.exec(cleaned)) !== null) {
    const block = match[1] ?? '';
    const title = extractXmlTag(block, 'title');
    const link = extractXmlTag(block, 'link') || extractXmlTag(block, 'guid');
    const pubDate =
      extractXmlTag(block, 'pubDate') ||
      extractXmlTag(block, 'dc:date') ||
      extractXmlTag(block, 'published');
    const desc =
      extractXmlTag(block, 'description') || extractXmlTag(block, 'content:encoded');
    items.push({
      title: stripTags(title),
      url: decodeHtmlEntities(link),
      timestamp: pubDate ? decodeHtmlEntities(pubDate) : null,
      summaryOrHeat: desc ? stripTags(desc).slice(0, 140) : null,
    });
  }

  if (items.length > 0) {
    return items;
  }

  const atomEntryRegex = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  while ((match = atomEntryRegex.exec(cleaned)) !== null) {
    const block = match[1] ?? '';
    const title = extractXmlTag(block, 'title');
    const linkHrefMatch =
      block.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i) ||
      block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
    const link = linkHrefMatch?.[1] ?? extractXmlTag(block, 'link') ?? extractXmlTag(block, 'id');
    const pubDate =
      extractXmlTag(block, 'published') || extractXmlTag(block, 'updated');
    const summary =
      extractXmlTag(block, 'summary') || extractXmlTag(block, 'content');
    items.push({
      title: stripTags(title),
      url: decodeHtmlEntities(link),
      timestamp: pubDate ? decodeHtmlEntities(pubDate) : null,
      summaryOrHeat: summary ? stripTags(summary).slice(0, 140) : null,
    });
  }

  return items;
}

function extractXmlTag(block: string, tag: string): string {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`<${escaped}\\b[^>]*>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const m = block.match(regex);
  return m?.[1] ?? '';
}

function safeJsonParse(text: string): unknown {
  const cleaned = text.replace(/^\uFEFF/, '').trim();
  return JSON.parse(cleaned);
}

function detectLoginOrWaf(
  status: number,
  finalUrl: string,
  body: string,
  contentType: string,
): string | null {
  if (status === 401 || status === 403) {
    return `HTTP ${status}`;
  }
  const lowerUrl = finalUrl.toLowerCase();
  if (
    lowerUrl.includes('passport.') ||
    lowerUrl.includes('/login') ||
    lowerUrl.includes('signin') ||
    lowerUrl.includes('captcha') ||
    lowerUrl.includes('verify')
  ) {
    return `Redirected to ${finalUrl}`;
  }

  const trimmed = body.trimStart();
  const lowerCt = contentType.toLowerCase();
  const isFeedOrJson =
    lowerCt.includes('xml') ||
    lowerCt.includes('rss') ||
    lowerCt.includes('atom') ||
    lowerCt.includes('json') ||
    trimmed.startsWith('<?xml') ||
    trimmed.startsWith('<rss') ||
    trimmed.startsWith('<feed') ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[');

  if (isFeedOrJson) {
    return null;
  }

  const lowerHead = body.slice(0, 6000).toLowerCase();
  const titleMatch = lowerHead.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch?.[1]?.trim() ?? '';

  if (
    pageTitle.includes('访问验证') ||
    pageTitle.includes('安全验证') ||
    pageTitle.includes('just a moment') ||
    pageTitle.includes('access denied') ||
    pageTitle.includes('登录')
  ) {
    return `Challenge title: ${pageTitle.slice(0, 60)}`;
  }

  if (
    lowerHead.includes('aliyun') && lowerHead.includes('waf') ||
    lowerHead.includes('renderwaf') ||
    lowerHead.includes('edgeone') && lowerHead.includes('captcha') ||
    lowerHead.includes('__waf') ||
    lowerHead.includes('tt_scid') && body.length < 30000 && lowerHead.includes('waf')
  ) {
    return 'WAF challenge page';
  }

  // Fallback for small JS challenge pages (e.g., 36kr Edge/WAF page ~25KB with minimal visible text)
  const visibleChars = stripTags(body).length;
  if (
    visibleChars < 300 &&
    (lowerHead.includes('waf') ||
      lowerHead.includes('captcha') ||
      lowerHead.includes('访问验证') ||
      lowerHead.includes('安全验证') ||
      lowerHead.includes('请先登录'))
  ) {
    return `Blocked challenge page (visibleChars=${visibleChars})`;
  }

  return null;
}

async function decodeResponseText(res: Response): Promise<{ text: string; contentType: string; bytes: number }> {
  const contentType = res.headers.get('content-type') ?? '';
  const buffer = await res.arrayBuffer();
  const bytes = buffer.byteLength;
  const charsetMatch = contentType.match(/charset=([^;\s]+)/i);
  const rawCharset = (charsetMatch?.[1] ?? 'utf-8').toLowerCase();
  let encoding = 'utf-8';
  if (rawCharset.includes('gbk') || rawCharset.includes('gb2312') || rawCharset.includes('gb18030')) {
    encoding = 'gbk';
  }
  try {
    const decoder = new TextDecoder(encoding);
    return { text: decoder.decode(buffer), contentType, bytes };
  } catch {
    return { text: new TextDecoder('utf-8').decode(buffer), contentType, bytes };
  }
}

async function fetchWithTimeout(
  url: string,
  extraHeaders?: Record<string, string>,
): Promise<{ res: Response; elapsedMs: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const start = performance.now();
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': DEFAULT_BROWSER_UA,
        Accept: 'application/json, application/xml, text/xml, text/html, */*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        ...extraHeaders,
      },
    });
    const elapsedMs = performance.now() - start;
    return { res, elapsedMs };
  } finally {
    clearTimeout(timer);
  }
}

function asArray(val: unknown): unknown[] {
  return Array.isArray(val) ? val : [];
}

function asRecord(val: unknown): Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : {};
}

function asString(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return '';
}

function formatTimestamp(val: unknown): string | null {
  if (typeof val === 'number' && Number.isFinite(val)) {
    const ms = val > 1e12 ? val : val * 1000;
    return new Date(ms).toISOString();
  }
  if (typeof val === 'string' && val.trim()) {
    return val.trim();
  }
  return null;
}

const PLATFORMS: PlatformSpec[] = [
  {
    id: 'cls',
    name: '财联社电报',
    role: '第一梯队（默认候选）',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'cls-telegraph-unsigned',
        label: 'nodeapi/updateTelegraphList (unsigned)',
        url: buildClsUrl(
          'https://www.cls.cn/nodeapi/updateTelegraphList',
          { app: 'CailianpressWeb', os: 'web', rn: 20, sv: '8.4.6' },
          false,
        ),
        headers: { Referer: 'https://www.cls.cn/telegraph' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asRecord(root.data);
          const list = asArray(data.roll_data);
          return list.map((raw) => {
            const r = asRecord(raw);
            const id = asString(r.id);
            const title = asString(r.title) || asString(r.brief).slice(0, 60);
            const shareUrl = asString(r.shareurl) || (id ? `https://www.cls.cn/detail/${id}` : '');
            return {
              title: decodeHtmlEntities(title),
              url: shareUrl,
              timestamp: formatTimestamp(r.ctime),
              summaryOrHeat: decodeHtmlEntities(asString(r.brief) || asString(r.content)).slice(0, 140) || null,
            };
          });
        },
      },
      {
        key: 'cls-telegraph-signed',
        label: 'nodeapi/updateTelegraphList (signed)',
        url: buildClsUrl(
          'https://www.cls.cn/nodeapi/updateTelegraphList',
          { app: 'CailianpressWeb', os: 'web', rn: 20, sv: '8.4.6' },
          true,
        ),
        headers: { Referer: 'https://www.cls.cn/telegraph' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asRecord(root.data);
          const list = asArray(data.roll_data);
          return list.map((raw) => {
            const r = asRecord(raw);
            const id = asString(r.id);
            const title = asString(r.title) || asString(r.brief).slice(0, 60);
            const shareUrl = asString(r.shareurl) || (id ? `https://www.cls.cn/detail/${id}` : '');
            return {
              title: decodeHtmlEntities(title),
              url: shareUrl,
              timestamp: formatTimestamp(r.ctime),
              summaryOrHeat: decodeHtmlEntities(asString(r.brief) || asString(r.content)).slice(0, 140) || null,
            };
          });
        },
      },
      {
        key: 'cls-roll-signed',
        label: 'v1/roll/get_roll_list (signed)',
        url: buildClsUrl(
          'https://www.cls.cn/v1/roll/get_roll_list',
          { app: 'CailianpressWeb', category: '', os: 'web', refresh_type: 1, rn: 20, sv: '8.4.6' },
          true,
        ),
        headers: { Referer: 'https://www.cls.cn/telegraph' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asRecord(root.data);
          const list = asArray(data.roll_data);
          return list.map((raw) => {
            const r = asRecord(raw);
            const id = asString(r.id);
            const title = asString(r.title) || asString(r.brief).slice(0, 60);
            const shareUrl = asString(r.shareurl) || (id ? `https://www.cls.cn/detail/${id}` : '');
            return {
              title: decodeHtmlEntities(title),
              url: shareUrl,
              timestamp: formatTimestamp(r.ctime),
              summaryOrHeat: decodeHtmlEntities(asString(r.brief) || asString(r.content)).slice(0, 140) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'bilibili',
    name: 'B站热门 / 热搜',
    role: '第一梯队（默认候选）',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'bilibili-popular',
        label: 'x/web-interface/popular',
        url: 'https://api.bilibili.com/x/web-interface/popular?ps=20&pn=1',
        headers: { Referer: 'https://www.bilibili.com/v/popular/all' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asRecord(root.data);
          const list = asArray(data.list);
          return list.map((raw) => {
            const r = asRecord(raw);
            const owner = asRecord(r.owner);
            const stat = asRecord(r.stat);
            const bvid = asString(r.bvid);
            const url = asString(r.short_link_v2) || (bvid ? `https://www.bilibili.com/video/${bvid}` : '');
            const views = asString(stat.view);
            const author = asString(owner.name);
            const desc = asString(r.desc);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url,
              timestamp: formatTimestamp(r.pubdate),
              summaryOrHeat: [author ? `UP:${author}` : '', views ? `播放:${views}` : '', desc].filter(Boolean).join(' · ').slice(0, 140) || null,
            };
          });
        },
      },
      {
        key: 'bilibili-hotword',
        label: 's.search.bilibili.com/main/hotword',
        url: 'https://s.search.bilibili.com/main/hotword?limit=30',
        headers: { Referer: 'https://www.bilibili.com/' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const list = asArray(root.list);
          return list.map((raw) => {
            const r = asRecord(raw);
            const keyword = asString(r.keyword);
            const showName = asString(r.show_name) || keyword;
            return {
              title: decodeHtmlEntities(showName),
              url: keyword ? `https://search.bilibili.com/all?keyword=${encodeURIComponent(keyword)}` : '',
              timestamp: null,
              summaryOrHeat: asString(r.heat_score) ? `热度:${asString(r.heat_score)}` : null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'zhihu',
    name: '知乎热榜',
    role: '第一梯队（边界验证）',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'zhihu-v3-hot',
        label: 'www.zhihu.com/api/v3/feed/topstory/hot-lists/total',
        url: 'https://www.zhihu.com/api/v3/feed/topstory/hot-lists/total?limit=30&desktop=true',
        headers: { Referer: 'https://www.zhihu.com/hot' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asArray(root.data);
          return data.map((raw) => {
            const r = asRecord(raw);
            const target = asRecord(r.target);
            const id = asString(target.id);
            const rawUrl = asString(target.url).replace('api.zhihu.com/questions', 'www.zhihu.com/question');
            return {
              title: decodeHtmlEntities(asString(target.title)),
              url: rawUrl || (id ? `https://www.zhihu.com/question/${id}` : ''),
              timestamp: formatTimestamp(target.created),
              summaryOrHeat: asString(r.detail_text) || asString(target.excerpt).slice(0, 140) || null,
            };
          });
        },
      },
      {
        key: 'zhihu-api-hot',
        label: 'api.zhihu.com/topstory/hot-list',
        url: 'https://api.zhihu.com/topstory/hot-list?limit=30',
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asArray(root.data);
          return data.map((raw) => {
            const r = asRecord(raw);
            const target = asRecord(r.target);
            const card = asRecord(r.card_label);
            const titleArea = asRecord(target.title_area);
            const excerptArea = asRecord(target.excerpt_area);
            const metricsArea = asRecord(target.metrics_area);
            const link = asRecord(target.link);
            const id = asString(target.id);
            const title = asString(target.title) || asString(titleArea.text);
            const url = asString(link.url) || asString(target.url) || (id ? `https://www.zhihu.com/question/${id}` : '');
            return {
              title: decodeHtmlEntities(title),
              url,
              timestamp: formatTimestamp(target.created),
              summaryOrHeat: asString(metricsArea.text) || asString(r.detail_text) || asString(excerptArea.text) || asString(card.night_icon) || null,
            };
          });
        },
      },
      {
        key: 'zhihu-rss',
        label: 'www.zhihu.com/rss',
        url: 'https://www.zhihu.com/rss',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'weibo',
    name: '微博热搜',
    role: '第一梯队（仅公开热搜词）',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'weibo-ajax-side',
        label: 'weibo.com/ajax/side/hotSearch',
        url: 'https://weibo.com/ajax/side/hotSearch',
        headers: { Referer: 'https://weibo.com/' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asRecord(root.data);
          const list = asArray(data.realtime);
          return list.map((raw) => {
            const r = asRecord(raw);
            const word = asString(r.word) || asString(r.note);
            return {
              title: decodeHtmlEntities(word),
              url: word ? `https://s.weibo.com/weibo?q=${encodeURIComponent(`#${word}#`)}` : '',
              timestamp: null,
              summaryOrHeat: asString(r.num) ? `热度:${asString(r.num)} · ${asString(r.category)}` : null,
            };
          });
        },
      },
      {
        key: 'weibo-m-container',
        label: 'm.weibo.cn/api/container/getIndex',
        url: 'https://m.weibo.cn/api/container/getIndex?containerid=106003type%3D25%26t%3D3%26disable_hot%3D1%26filter_type%3Drealtimehot',
        headers: { Referer: 'https://m.weibo.cn/' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asRecord(root.data);
          const cards = asArray(data.cards);
          const firstCard = asRecord(cards[0]);
          const cardGroup = asArray(firstCard.card_group);
          return cardGroup
            .map((raw) => {
              const r = asRecord(raw);
              const desc = asString(r.desc);
              if (!desc) return null;
              return {
                title: decodeHtmlEntities(desc),
                url: asString(r.scheme) || `https://s.weibo.com/weibo?q=${encodeURIComponent(desc)}`,
                timestamp: null,
                summaryOrHeat: asString(r.desc_extr) || null,
              };
            })
            .filter((x): x is ParsedItem => x !== null);
        },
      },
    ],
  },
  {
    id: 'baidu',
    name: '百度热搜',
    role: '第一梯队（国民兜底）',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'baidu-wise-api',
        label: 'top.baidu.com/api/board?platform=wise&tab=realtime',
        url: 'https://top.baidu.com/api/board?platform=wise&tab=realtime',
        headers: { Referer: 'https://top.baidu.com/board?tab=realtime' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asRecord(root.data);
          const cards = asArray(data.cards);
          const first = asRecord(cards[0]);
          const content = asArray(first.content);
          const nested = content.length > 0 && Array.isArray(asRecord(content[0]).content)
            ? asArray(asRecord(content[0]).content)
            : content;
          return nested.map((raw) => {
            const r = asRecord(raw);
            const word = asString(r.word) || asString(r.query);
            return {
              title: decodeHtmlEntities(word),
              url: asString(r.url) || asString(r.rawUrl) || (word ? `https://www.baidu.com/s?wd=${encodeURIComponent(word)}` : ''),
              timestamp: null,
              summaryOrHeat: decodeHtmlEntities(asString(r.desc) || asString(r.hotScore)).slice(0, 140) || null,
            };
          });
        },
      },
      {
        key: 'baidu-board-html',
        label: 'top.baidu.com/board?tab=realtime (s-data)',
        url: 'https://top.baidu.com/board?tab=realtime',
        parse: (body) => {
          const match = body.match(/<!--s-data:([\s\S]*?)-->/);
          if (!match?.[1]) return [];
          const root = asRecord(safeJsonParse(match[1]));
          const data = asRecord(root.data);
          const cards = asArray(data.cards);
          const first = asRecord(cards[0]);
          const content = asArray(first.content);
          return content.map((raw) => {
            const r = asRecord(raw);
            const word = asString(r.word) || asString(r.query);
            return {
              title: decodeHtmlEntities(word),
              url: asString(r.url) || asString(r.rawUrl) || (word ? `https://www.baidu.com/s?wd=${encodeURIComponent(word)}` : ''),
              timestamp: null,
              summaryOrHeat: decodeHtmlEntities(asString(r.desc) || asString(r.hotScore)).slice(0, 140) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'toutiao',
    name: '今日头条热榜',
    role: '第一梯队（国民兜底）',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'toutiao-hot-board',
        label: 'www.toutiao.com/hot-event/hot-board/',
        url: 'https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc',
        headers: { Referer: 'https://www.toutiao.com/' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const list = asArray(root.data);
          return list.map((raw) => {
            const r = asRecord(raw);
            return {
              title: decodeHtmlEntities(asString(r.Title)),
              url: asString(r.Url),
              timestamp: null,
              summaryOrHeat: asString(r.HotValue) ? `热度:${asString(r.HotValue)} · ${asString(r.LabelDesc)}` : null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'thepaper',
    name: '澎湃新闻热榜',
    role: '第一梯队（有正文）',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'thepaper-sidebar',
        label: 'cache.thepaper.cn/contentapi/wwwIndex/rightSidebar',
        url: 'https://cache.thepaper.cn/contentapi/wwwIndex/rightSidebar',
        headers: { Referer: 'https://www.thepaper.cn/' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asRecord(root.data);
          const list = asArray(data.hotNews);
          return list.map((raw) => {
            const r = asRecord(raw);
            const contId = asString(r.contId);
            return {
              title: decodeHtmlEntities(asString(r.name)),
              url: contId ? `https://www.thepaper.cn/newsDetail_forward_${contId}` : '',
              timestamp: formatTimestamp(r.pubTimeLong) || asString(r.pubTime) || null,
              summaryOrHeat: asString(r.praiseTimes) ? `点赞:${asString(r.praiseTimes)}` : null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'douyin',
    name: '抖音热点榜',
    role: '候选验证（匿名稳定性）',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'douyin-ies-billboard',
        label: 'www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/',
        url: 'https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/',
        headers: { Referer: 'https://www.douyin.com/hot' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const list = asArray(root.word_list);
          return list.map((raw) => {
            const r = asRecord(raw);
            const word = asString(r.word);
            return {
              title: decodeHtmlEntities(word),
              url: word ? `https://www.douyin.com/hot/${encodeURIComponent(asString(r.sentence_id) || word)}` : '',
              timestamp: null,
              summaryOrHeat: asString(r.hot_value) ? `热度:${asString(r.hot_value)}` : null,
            };
          });
        },
      },
      {
        key: 'douyin-snssdk',
        label: 'aweme.snssdk.com/aweme/v1/hot/search/list/',
        url: 'https://aweme.snssdk.com/aweme/v1/hot/search/list/',
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asRecord(root.data);
          const list = asArray(data.word_list);
          return list.map((raw) => {
            const r = asRecord(raw);
            const word = asString(r.word);
            return {
              title: decodeHtmlEntities(word),
              url: word ? `https://www.douyin.com/search/${encodeURIComponent(word)}` : '',
              timestamp: null,
              summaryOrHeat: asString(r.hot_value) ? `热度:${asString(r.hot_value)}` : null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'wallstreetcn',
    name: '华尔街见闻快讯',
    role: '财经快讯主力',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'wallstreetcn-lives',
        label: 'api-one.wallstcn.com/apiv1/content/lives',
        url: 'https://api-one.wallstcn.com/apiv1/content/lives?channel=global-channel&limit=25',
        headers: { Referer: 'https://wallstreetcn.com/live/global' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asRecord(root.data);
          const list = asArray(data.items);
          return list.map((raw) => {
            const r = asRecord(raw);
            const id = asString(r.id);
            const text = stripTags(asString(r.content_text) || asString(r.content));
            return {
              title: decodeHtmlEntities(asString(r.title)) || text.slice(0, 60),
              url: asString(r.uri) || (id ? `https://wallstreetcn.com/livenews/${id}` : ''),
              timestamp: formatTimestamp(r.display_time),
              summaryOrHeat: text.slice(0, 140) || null,
            };
          });
        },
      },
      {
        key: 'wallstreetcn-articles',
        label: 'api-one.wallstcn.com/apiv1/content/information-flow',
        url: 'https://api-one.wallstcn.com/apiv1/content/information-flow?channel=global-channel&accept=article&limit=20',
        headers: { Referer: 'https://wallstreetcn.com/' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asRecord(root.data);
          const items = asArray(data.items);
          return items
            .map((raw) => {
              const r = asRecord(raw);
              const res = asRecord(r.resource);
              const title = asString(res.title);
              if (!title) return null;
              return {
                title: decodeHtmlEntities(title),
                url: asString(res.uri),
                timestamp: formatTimestamp(res.display_time),
                summaryOrHeat: decodeHtmlEntities(asString(res.content_short)).slice(0, 140) || null,
              };
            })
            .filter((x): x is ParsedItem => x !== null);
        },
      },
    ],
  },
  {
    id: '36kr',
    name: '36氪',
    role: '科技创投主力（有正文）',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: '36kr-feed',
        label: '36kr.com/feed',
        url: 'https://36kr.com/feed',
        parse: (body) => parseRssOrAtom(body),
      },
      {
        key: '36kr-newsflash',
        label: '36kr.com/feed-newsflash',
        url: 'https://36kr.com/feed-newsflash',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'ithome',
    name: 'IT之家',
    role: '科技数码主力（有正文）',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'ithome-rss',
        label: 'www.ithome.com/rss/',
        url: 'https://www.ithome.com/rss/',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'sspai',
    name: '少数派',
    role: '效率/数码深度（有正文）',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'sspai-feed',
        label: 'sspai.com/feed',
        url: 'https://sspai.com/feed',
        parse: (body) => parseRssOrAtom(body),
      },
      {
        key: 'sspai-hot-api',
        label: 'sspai.com/api/v1/article/tag/page/get',
        url: 'https://sspai.com/api/v1/article/tag/page/get?limit=20&offset=0&tag=%E7%83%AD%E9%97%A8%E6%96%87%E7%AB%A0&released=false',
        headers: { Referer: 'https://sspai.com/' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const list = asArray(root.data);
          return list.map((raw) => {
            const r = asRecord(raw);
            const id = asString(r.id);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url: id ? `https://sspai.com/post/${id}` : '',
              timestamp: formatTimestamp(r.released_time),
              summaryOrHeat: decodeHtmlEntities(asString(r.summary)).slice(0, 140) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'juejin',
    name: '掘金',
    role: '开发者社区（有正文）',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'juejin-article-rank',
        label: 'api.juejin.cn/content_api/v1/content/article_rank',
        url: 'https://api.juejin.cn/content_api/v1/content/article_rank?category_id=1&type=hot',
        headers: { Referer: 'https://juejin.cn/' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const list = asArray(root.data);
          return list.map((raw) => {
            const r = asRecord(raw);
            const content = asRecord(r.content);
            const counter = asRecord(r.content_counter);
            const id = asString(content.content_id);
            return {
              title: decodeHtmlEntities(asString(content.title)),
              url: id ? `https://juejin.cn/post/${id}` : '',
              timestamp: formatTimestamp(content.ctime),
              summaryOrHeat: asString(counter.hot_rank) ? `热度:${asString(counter.hot_rank)}` : null,
            };
          });
        },
      },
    ],
  },
];

function percentile95(sortedNums: number[]): number {
  if (sortedNums.length === 0) return 0;
  const idx = Math.min(sortedNums.length - 1, Math.ceil(sortedNums.length * 0.95) - 1);
  return Math.round(sortedNums[idx] ?? 0);
}

function median(sortedNums: number[]): number {
  if (sortedNums.length === 0) return 0;
  const mid = Math.floor(sortedNums.length / 2);
  if (sortedNums.length % 2 === 1) {
    return Math.round(sortedNums[mid] ?? 0);
  }
  return Math.round(((sortedNums[mid - 1] ?? 0) + (sortedNums[mid] ?? 0)) / 2);
}

function classifyCandidate(metrics: Omit<CandidateMetrics, 'classification'>): TierClassification {
  if (metrics.loginOrWafReason || metrics.okRounds <= 1 || metrics.itemCount === 0) {
    return 'DEGRADED_OR_BLOCKED';
  }
  if (
    metrics.okRounds === ROUND_COUNT &&
    metrics.p95Ms < 3000 &&
    metrics.itemCount >= 10 &&
    metrics.titleRate === 1 &&
    metrics.urlRate === 1
  ) {
    return 'DEFAULT_ON';
  }
  return 'OPTIONAL';
}

async function probeCandidate(candidate: CandidateSpec): Promise<{ metrics: CandidateMetrics; lastItems: ParsedItem[] }> {
  const rounds: RoundSample[] = [];

  for (let round = 1; round <= ROUND_COUNT; round += 1) {
    try {
      const { res, elapsedMs } = await fetchWithTimeout(candidate.url, candidate.headers);
      const { text, contentType } = await decodeResponseText(res);
      const gateReason = detectLoginOrWaf(res.status, res.url, text, contentType);

      if (!res.ok || gateReason) {
        rounds.push({
          round,
          ok: false,
          status: res.status,
          finalUrl: res.url,
          elapsedMs,
          loginOrWafReason: gateReason ?? `HTTP ${res.status}`,
          error: gateReason ?? `HTTP ${res.status}`,
          itemCount: 0,
          items: [],
        });
      } else {
        try {
          const items = candidate.parse(text, contentType).filter((it) => it.title.length > 0);
          rounds.push({
            round,
            ok: items.length > 0,
            status: res.status,
            finalUrl: res.url,
            elapsedMs,
            loginOrWafReason: null,
            error: items.length === 0 ? 'Parsed 0 items' : null,
            itemCount: items.length,
            items,
          });
        } catch (parseErr) {
          rounds.push({
            round,
            ok: false,
            status: res.status,
            finalUrl: res.url,
            elapsedMs,
            loginOrWafReason: null,
            error: `Parse error: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`,
            itemCount: 0,
            items: [],
          });
        }
      }
    } catch (err) {
      rounds.push({
        round,
        ok: false,
        status: null,
        finalUrl: candidate.url,
        elapsedMs: REQUEST_TIMEOUT_MS,
        loginOrWafReason: null,
        error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
        itemCount: 0,
        items: [],
      });
    }

    if (round < ROUND_COUNT) {
      await sleep(ROUND_DELAY_MS);
    }
  }

  const okRounds = rounds.filter((r) => r.ok).length;
  const elapsedList = rounds.map((r) => r.elapsedMs).sort((a, b) => a - b);
  const bestRound = rounds.find((r) => r.ok && r.items.length > 0) ?? rounds[0];
  const items = bestRound?.items ?? [];
  const itemCount = items.length;

  const titleCount = items.filter((i) => i.title.length > 0).length;
  const urlCount = items.filter((i) => /^https?:\/\//i.test(i.url)).length;
  const tsCount = items.filter((i) => Boolean(i.timestamp)).length;
  const extraCount = items.filter((i) => Boolean(i.summaryOrHeat)).length;

  const loginOrWafReason = rounds.find((r) => r.loginOrWafReason)?.loginOrWafReason ?? null;
  const errors = Array.from(new Set(rounds.map((r) => r.error).filter((e): e is string => Boolean(e))));

  const baseMetrics: Omit<CandidateMetrics, 'classification'> = {
    key: candidate.key,
    label: candidate.label,
    url: candidate.url,
    okRounds,
    totalRounds: ROUND_COUNT,
    statuses: rounds.map((r) => r.status),
    minMs: Math.round(elapsedList[0] ?? 0),
    medianMs: median(elapsedList),
    p95Ms: percentile95(elapsedList),
    loginOrWafReason,
    errors,
    itemCount,
    titleRate: itemCount > 0 ? titleCount / itemCount : 0,
    urlRate: itemCount > 0 ? urlCount / itemCount : 0,
    timestampRate: itemCount > 0 ? tsCount / itemCount : 0,
    summaryOrHeatRate: itemCount > 0 ? extraCount / itemCount : 0,
    sampleTitle: items[0]?.title.slice(0, 40) ?? '-',
    sampleUrl: items[0]?.url ?? '',
  };

  return {
    metrics: {
      ...baseMetrics,
      classification: classifyCandidate(baseMetrics),
    },
    lastItems: items,
  };
}

async function precheckArticle(url: string): Promise<ArticlePrecheckResult> {
  try {
    const { res, elapsedMs } = await fetchWithTimeout(url);
    const { text, contentType, bytes } = await decodeResponseText(res);
    const gateReason = detectLoginOrWaf(res.status, res.url, text, contentType);
    const plainTextChars = stripTags(text).length;
    const readabilityViable =
      res.ok && !gateReason && bytes >= 2048 && plainTextChars >= 300;
    return {
      targetUrl: url,
      finalUrl: res.url,
      status: res.status,
      elapsedMs: Math.round(elapsedMs),
      loginOrWafReason: gateReason,
      htmlBytes: bytes,
      plainTextChars,
      error: res.ok ? null : `HTTP ${res.status}`,
      readabilityViable,
    };
  } catch (err) {
    return {
      targetUrl: url,
      finalUrl: url,
      status: null,
      elapsedMs: REQUEST_TIMEOUT_MS,
      loginOrWafReason: null,
      htmlBytes: 0,
      plainTextChars: 0,
      error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
      readabilityViable: false,
    };
  }
}

function tierRank(tier: TierClassification): number {
  if (tier === 'DEFAULT_ON') return 3;
  if (tier === 'OPTIONAL') return 2;
  return 1;
}

function scoreCandidate(m: CandidateMetrics): number {
  return (
    tierRank(m.classification) * 1_000_000 +
    m.okRounds * 10_000 +
    Math.min(m.itemCount, 50) * 100 -
    Math.min(m.p95Ms, 9999)
  );
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, idx: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      const item = items[idx];
      if (item !== undefined) {
        results[idx] = await worker(item, idx);
      }
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

function pct(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

function buildMarkdownReport(
  generatedAt: string,
  envProxyFlags: Record<string, boolean>,
  reports: PlatformReport[],
): string {
  const lines: string[] = [];
  lines.push('# GlassNews R1.0 国内直连公开热榜与新闻源实网只读探针报告');
  lines.push('');
  lines.push(`- **实测时间**: ${generatedAt}`);
  lines.push(`- **Node 版本**: ${process.version}`);
  lines.push(
    `- **环境代理变量存在状态**: \`HTTP_PROXY=${envProxyFlags.HTTP_PROXY}\`, \`HTTPS_PROXY=${envProxyFlags.HTTPS_PROXY}\`, \`ALL_PROXY=${envProxyFlags.ALL_PROXY}\`, \`NODE_USE_ENV_PROXY=${envProxyFlags.NODE_USE_ENV_PROXY}\`（原生 \`fetch\` 默认直连不走 env proxy）`,
  );
  lines.push('');
  lines.push('## 1. 13 个候选国内源综合实测结果（择优汇总）');
  lines.push('');
  lines.push(
    '| 平台 | 最佳端点 | 成功率 | P95 / 中位耗时 | 条数 | 标题 / URL / 时间 / 摘要热度 | 登录墙/拦截 | 建议分级 | 样本标题（前40字） |',
  );
  lines.push('| :--- | :--- | :---: | :---: | :---: | :---: | :--- | :---: | :--- |');

  for (const rep of reports) {
    const b = rep.bestCandidate;
    const fields = `${pct(b.titleRate)} / ${pct(b.urlRate)} / ${pct(b.timestampRate)} / ${pct(b.summaryOrHeatRate)}`;
    const gate = b.loginOrWafReason ?? (b.errors.length > 0 ? b.errors[0] : '无');
    const safeTitle = b.sampleTitle.replace(/\|/g, '\\|');
    lines.push(
      `| **${rep.name}** (\`${rep.id}\`) | \`${b.label}\` | ${b.okRounds}/${b.totalRounds} | ${b.p95Ms}ms / ${b.medianMs}ms | ${b.itemCount} | ${fields} | ${gate} | **${b.classification}** | ${safeTitle} |`,
    );
  }

  lines.push('');
  lines.push('## 2. 详情页正文 HTML 预检结果（R1.3 Readability 可行性）');
  lines.push('');
  lines.push('| 平台 | 抽样原文 URL | HTTP | 耗时 | HTML 字节 | 纯文本字符数 | 门禁拦截 | Readability 预判 |');
  lines.push('| :--- | :--- | :---: | :---: | :---: | :---: | :--- | :---: |');

  for (const rep of reports) {
    if (!rep.articlePrecheck) continue;
    const p = rep.articlePrecheck;
    const gate = p.loginOrWafReason ?? p.error ?? '无';
    lines.push(
      `| **${rep.name}** (\`${rep.id}\`) | ${p.targetUrl} | ${p.status ?? 'ERR'} | ${p.elapsedMs}ms | ${p.htmlBytes} | ${p.plainTextChars} | ${gate} | ${p.readabilityViable ? '可行' : '受限/不适用'} |`,
    );
  }

  lines.push('');
  lines.push('## 3. 全量候选端点明细');
  lines.push('');
  lines.push('| 平台 | 端点 Key | 成功率 | 状态码 | P95 | 条数 | 分级 | 错误/备注 |');
  lines.push('| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |');

  for (const rep of reports) {
    for (const c of rep.allCandidates) {
      const note = c.loginOrWafReason ?? c.errors.join('; ') ?? '-';
      lines.push(
        `| ${rep.id} | \`${c.key}\` | ${c.okRounds}/${c.totalRounds} | ${c.statuses.map((s) => s ?? 'ERR').join(',')} | ${c.p95Ms}ms | ${c.itemCount} | ${c.classification} | ${note || '-'} |`,
      );
    }
  }

  const defaults = reports.filter((r) => r.bestCandidate.classification === 'DEFAULT_ON');
  const optionals = reports.filter((r) => r.bestCandidate.classification === 'OPTIONAL');
  const blocked = reports.filter((r) => r.bestCandidate.classification === 'DEGRADED_OR_BLOCKED');

  lines.push('');
  lines.push('## 4. R1.0 退出门禁分级结论');
  lines.push('');
  lines.push(
    `- **默认开启源池（DEFAULT_ON · ${defaults.length} 个）**: ${defaults.map((r) => `${r.name}(\`${r.id}\`)`).join('、') || '无'}`,
  );
  lines.push(
    `- **可选开启源池（OPTIONAL · ${optionals.length} 个）**: ${optionals.map((r) => `${r.name}(\`${r.id}\`)`).join('、') || '无'}`,
  );
  lines.push(
    `- **降级/受限暂不默认接入（DEGRADED_OR_BLOCKED · ${blocked.length} 个）**: ${blocked.map((r) => `${r.name}(\`${r.id}\`: ${r.bestCandidate.loginOrWafReason ?? r.bestCandidate.errors[0] ?? '不可达'})`).join('、') || '无'}`,
  );

  return lines.join('\n');
}

async function main(): Promise<void> {
  const envProxyFlags = {
    HTTP_PROXY: Boolean(process.env.HTTP_PROXY || process.env.http_proxy),
    HTTPS_PROXY: Boolean(process.env.HTTPS_PROXY || process.env.https_proxy),
    ALL_PROXY: Boolean(process.env.ALL_PROXY || process.env.all_proxy),
    NODE_USE_ENV_PROXY: Boolean(process.env.NODE_USE_ENV_PROXY),
  };

  console.log('=== GlassNews R1.0 CN Direct Source Read-Only Probe ===');
  console.log('Node:', process.version);
  console.log('Env proxy flags:', JSON.stringify(envProxyFlags));
  console.log(`Probing ${PLATFORMS.length} platforms (${ROUND_COUNT} rounds each, timeout ${REQUEST_TIMEOUT_MS}ms)...`);

  const reports = await runWithConcurrency(PLATFORMS, CONCURRENCY_LIMIT, async (platform) => {
    const candidateResults: Array<{ metrics: CandidateMetrics; lastItems: ParsedItem[] }> = [];
    for (const candidate of platform.candidates) {
      const res = await probeCandidate(candidate);
      candidateResults.push(res);
    }

    const sorted = [...candidateResults].sort(
      (a, b) => scoreCandidate(b.metrics) - scoreCandidate(a.metrics),
    );
    const best = sorted[0];
    if (!best) {
      throw new Error(`No candidate result for ${platform.id}`);
    }

    let articlePrecheck: ArticlePrecheckResult | null = null;
    if (platform.hasArticlePrecheck) {
      const firstValidUrl = best.lastItems.find((it) => /^https?:\/\//i.test(it.url))?.url;
      if (firstValidUrl) {
        articlePrecheck = await precheckArticle(firstValidUrl);
      }
    }

    return {
      id: platform.id,
      name: platform.name,
      role: platform.role,
      bestCandidate: best.metrics,
      allCandidates: candidateResults.map((c) => c.metrics),
      articlePrecheck,
    } satisfies PlatformReport;
  });

  const generatedAt = new Date().toISOString();
  const markdown = buildMarkdownReport(generatedAt, envProxyFlags, reports);

  const artifactsDir = path.resolve(process.cwd(), 'artifacts');
  await mkdir(artifactsDir, { recursive: true });
  await writeFile(
    path.join(artifactsDir, 'r1-0-cn-probe-report.json'),
    JSON.stringify({ generatedAt, nodeVersion: process.version, envProxyFlags, reports }, null, 2),
    'utf8',
  );
  await writeFile(path.join(artifactsDir, 'r1-0-cn-probe-report.md'), markdown, 'utf8');

  console.log('');
  console.log(markdown);
}

main().catch((err) => {
  console.error('Probe failed:', err);
  process.exitCode = 1;
});
