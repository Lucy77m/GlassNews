import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';

type TierClassification = 'DEFAULT_ON' | 'OPTIONAL' | 'DEGRADED_OR_BLOCKED';
type ProbeGroup = 'A_CN_AI' | 'B_CN_ALL' | 'C_GLOBAL_AI';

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
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  buildBody?: () => string;
  parse: (body: string, contentType: string) => ParsedItem[];
}

interface PlatformSpec {
  id: string;
  group: ProbeGroup;
  category: string;
  name: string;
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
  readabilityChars: number;
  error: string | null;
  readabilityViable: boolean;
}

interface PlatformReport {
  id: string;
  group: ProbeGroup;
  category: string;
  name: string;
  bestCandidate: CandidateMetrics;
  allCandidates: CandidateMetrics[];
  articlePrecheck: ArticlePrecheckResult | null;
}

interface TranslationChannelReport {
  id: string;
  name: string;
  direction: 'en->zh-CN' | 'zh-CN->en';
  okRounds: number;
  totalRounds: number;
  statuses: Array<number | null>;
  medianMs: number;
  p95Ms: number;
  sampleOutput: string;
  errors: string[];
  classification: TierClassification;
}

const REQUEST_TIMEOUT_MS = 9000;
const ROUND_COUNT = 3;
const ROUND_DELAY_MS = 300;
const CONCURRENCY_LIMIT = 4;

const DEFAULT_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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
  const unwrapped = html.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  return decodeHtmlEntities(
    unwrapped
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  );
}

function extractXmlTag(block: string, tag: string): string {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`<(?:(?:[\\w-]+):)?${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:(?:[\\w-]+):)?${escaped}>`, 'i');
  const m = block.match(regex);
  return m?.[1] ?? '';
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
      extractXmlTag(block, 'date') ||
      extractXmlTag(block, 'published');
    const desc =
      extractXmlTag(block, 'description') || extractXmlTag(block, 'encoded');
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

function safeJsonParse(text: string): unknown {
  return JSON.parse(text.replace(/^\uFEFF/, '').trim());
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

function resolveAbsoluteUrl(raw: string, base: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    return new URL(trimmed, base).toString();
  } catch {
    return '';
  }
}

function detectLoginOrWaf(
  status: number,
  finalUrl: string,
  body: string,
  contentType: string,
): string | null {
  if (status === 401 || status === 403 || status === 429) {
    return `HTTP ${status}`;
  }
  const lowerUrl = finalUrl.toLowerCase();
  if (
    lowerUrl.includes('passport.') ||
    lowerUrl.includes('/login') ||
    lowerUrl.includes('/signin') ||
    lowerUrl.includes('captcha') ||
    lowerUrl.includes('/verify')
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
    pageTitle.includes('attention required') ||
    pageTitle.includes('verify you are human') ||
    pageTitle.includes('请登录')
  ) {
    return `Challenge title: ${pageTitle.slice(0, 60)}`;
  }

  if (
    (lowerHead.includes('aliyun') && lowerHead.includes('waf')) ||
    lowerHead.includes('renderwaf') ||
    (lowerHead.includes('edgeone') && lowerHead.includes('captcha')) ||
    lowerHead.includes('__waf')
  ) {
    return 'WAF challenge page';
  }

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
    const decoded = decoder.decode(buffer);
    if (encoding === 'utf-8' && /<\?xml[^>]+encoding=["']gbk["']/i.test(decoded.slice(0, 200))) {
      return { text: new TextDecoder('gbk').decode(buffer), contentType, bytes };
    }
    return { text: decoded, contentType, bytes };
  } catch {
    return { text: new TextDecoder('utf-8').decode(buffer), contentType, bytes };
  }
}

async function fetchWithTimeout(
  url: string,
  options: {
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    acceptLanguage?: string;
  } = {},
): Promise<{ res: Response; elapsedMs: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const start = performance.now();
  try {
    const res = await fetch(url, {
      method: options.method ?? 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': DEFAULT_BROWSER_UA,
        Accept: 'application/json, application/rss+xml, application/atom+xml, application/xml, text/xml, text/html, */*;q=0.8',
        'Accept-Language': options.acceptLanguage ?? 'zh-CN,zh;q=0.9,en;q=0.8',
        ...options.headers,
      },
      body: options.body,
    });
    const elapsedMs = performance.now() - start;
    return { res, elapsedMs };
  } finally {
    clearTimeout(timer);
  }
}

function parseAnchorItems(
  html: string,
  baseUrl: string,
  selector: string,
  hrefPattern?: RegExp,
): ParsedItem[] {
  const { document } = parseHTML(html);
  const seen = new Set<string>();
  const items: ParsedItem[] = [];
  for (const el of document.querySelectorAll(selector)) {
    const href = el.getAttribute('href') ?? '';
    const url = resolveAbsoluteUrl(href, baseUrl);
    if (!url || seen.has(url)) continue;
    if (hrefPattern && !hrefPattern.test(url)) continue;
    const title = decodeHtmlEntities(el.textContent ?? '');
    if (title.length < 6) continue;
    seen.add(url);
    items.push({
      title,
      url,
      timestamp: null,
      summaryOrHeat: null,
    });
    if (items.length >= 30) break;
  }
  return items;
}

const PLATFORMS: PlatformSpec[] = [
  // ==================== Group A · 国内 AI 垂直候选源 ====================
  {
    id: 'qbitai',
    group: 'A_CN_AI',
    category: 'ai',
    name: '量子位',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'qbitai-feed',
        label: 'www.qbitai.com/feed',
        url: 'https://www.qbitai.com/feed',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'jiqizhixin',
    group: 'A_CN_AI',
    category: 'ai',
    name: '机器之心',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'jiqizhixin-rss',
        label: 'www.jiqizhixin.com/rss',
        url: 'https://www.jiqizhixin.com/rss',
        parse: (body) => parseRssOrAtom(body),
      },
      {
        key: 'jiqizhixin-api-v4',
        label: 'www.jiqizhixin.com/api/v4/articles.json',
        url: 'https://www.jiqizhixin.com/api/v4/articles.json?per=20',
        headers: { Referer: 'https://www.jiqizhixin.com/' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const list = asArray(root.articles).length > 0 ? asArray(root.articles) : asArray(root.data);
          return list.map((raw) => {
            const r = asRecord(raw);
            const slug = asString(r.slug) || asString(r.id);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url: asString(r.url) || (slug ? `https://www.jiqizhixin.com/articles/${slug}` : ''),
              timestamp: formatTimestamp(r.published_at ?? r.created_at),
              summaryOrHeat: decodeHtmlEntities(asString(r.excerpt) || asString(r.summary)).slice(0, 140) || null,
            };
          });
        },
      },
      {
        key: 'jiqizhixin-api-v2',
        label: 'www.jiqizhixin.com/api/v2/articles.json',
        url: 'https://www.jiqizhixin.com/api/v2/articles.json?per=20',
        headers: { Referer: 'https://www.jiqizhixin.com/' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const list = asArray(root.articles).length > 0 ? asArray(root.articles) : asArray(root.data);
          return list.map((raw) => {
            const r = asRecord(raw);
            const slug = asString(r.slug) || asString(r.id);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url: asString(r.url) || (slug ? `https://www.jiqizhixin.com/articles/${slug}` : ''),
              timestamp: formatTimestamp(r.published_at ?? r.created_at),
              summaryOrHeat: decodeHtmlEntities(asString(r.excerpt) || asString(r.summary)).slice(0, 140) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'aibase',
    group: 'A_CN_AI',
    category: 'ai',
    name: 'AIbase 快讯',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'aibase-zh-news',
        label: 'www.aibase.com/zh/news (SSR)',
        url: 'https://www.aibase.com/zh/news',
        headers: { Referer: 'https://www.aibase.com/zh' },
        parse: (body) => parseAnchorItems(body, 'https://www.aibase.com', 'a[href*="/news/"]', /\/news\/\d+/),
      },
    ],
  },
  {
    id: 'ifanr',
    group: 'A_CN_AI',
    category: 'ai',
    name: '爱范儿',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'ifanr-feed',
        label: 'www.ifanr.com/feed',
        url: 'https://www.ifanr.com/feed',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'geekpark',
    group: 'A_CN_AI',
    category: 'ai',
    name: '极客公园',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'geekpark-api-v2',
        label: 'mainssl.geekpark.net/api/v2',
        url: 'https://mainssl.geekpark.net/api/v2',
        headers: { Referer: 'https://www.geekpark.net/' },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const list = asArray(root.homepage_posts);
          return list.map((raw) => {
            const post = asRecord(asRecord(raw).post);
            const id = asString(post.id);
            return {
              title: decodeHtmlEntities(asString(post.title)),
              url: id ? `https://www.geekpark.net/news/${id}` : '',
              timestamp: formatTimestamp(post.published_timestamp ?? post.created_at),
              summaryOrHeat: decodeHtmlEntities(asString(post.abstract)).slice(0, 140) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'infoq',
    group: 'A_CN_AI',
    category: 'ai',
    name: 'InfoQ 中文',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'infoq-feed',
        label: 'www.infoq.cn/feed',
        url: 'https://www.infoq.cn/feed',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },

  // ==================== Group B · 国内全品类直连候选源 ====================
  {
    id: 'wallstreetcn',
    group: 'B_CN_ALL',
    category: 'finance',
    name: '华尔街见闻',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'wscn-awtmt-lives',
        label: 'api-one-wscn.awtmt.com/apiv1/content/lives',
        url: 'https://api-one-wscn.awtmt.com/apiv1/content/lives?channel=global-channel&limit=25',
        headers: { Referer: 'https://wallstreetcn.com/' },
        parse: (body) => {
          const list = asArray(asRecord(asRecord(safeJsonParse(body)).data).items);
          return list.map((raw) => {
            const r = asRecord(raw);
            const contentText = decodeHtmlEntities(asString(r.content_text) || stripTags(asString(r.content)));
            return {
              title: decodeHtmlEntities(asString(r.title)) || contentText.slice(0, 68),
              url: asString(r.uri) || (asString(r.id) ? `https://wallstreetcn.com/livenews/${asString(r.id)}` : ''),
              timestamp: formatTimestamp(r.display_time),
              summaryOrHeat: contentText.slice(0, 140) || null,
            };
          });
        },
      },
      {
        key: 'wscn-awtmt-hot',
        label: 'api-one-wscn.awtmt.com/apiv1/content/articles/hot',
        url: 'https://api-one-wscn.awtmt.com/apiv1/content/articles/hot?period=all',
        headers: { Referer: 'https://wallstreetcn.com/' },
        parse: (body) => {
          const data = asRecord(asRecord(safeJsonParse(body)).data);
          const list = asArray(data.day_items).length > 0 ? asArray(data.day_items) : asArray(data.items);
          return list.map((raw) => {
            const r = asRecord(raw);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url: asString(r.uri) || (asString(r.id) ? `https://wallstreetcn.com/articles/${asString(r.id)}` : ''),
              timestamp: formatTimestamp(r.display_time),
              summaryOrHeat: decodeHtmlEntities(asString(r.content_short)).slice(0, 140) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'jin10',
    group: 'B_CN_ALL',
    category: 'finance',
    name: '金十数据快讯',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'jin10-flash-newest',
        label: 'www.jin10.com/flash_newest.js',
        url: 'https://www.jin10.com/flash_newest.js',
        headers: { Referer: 'https://www.jin10.com/' },
        parse: (body) => {
          const stripped = body
            .trim()
            .replace(/^var\s+newest\s*=\s*/i, '')
            .replace(/;\s*$/, '');
          const list = asArray(safeJsonParse(stripped));
          return list
            .map((raw) => {
              const r = asRecord(raw);
              const data = asRecord(r.data);
              const rawText = stripTags(asString(data.content) || asString(data.vip_title) || asString(r.title));
              if (!rawText) return null;
              const match = rawText.match(/^【([^】]+)】(.*)$/);
              const title = match?.[1] ? match[1].trim() : rawText.slice(0, 72);
              const id = asString(r.id);
              return {
                title,
                url: id ? `https://flash.jin10.com/detail/${id}` : 'https://www.jin10.com/',
                timestamp: formatTimestamp(r.time),
                summaryOrHeat: rawText.slice(0, 140),
              };
            })
            .filter((item): item is ParsedItem => item !== null);
        },
      },
    ],
  },
  {
    id: 'gelonghui',
    group: 'B_CN_ALL',
    category: 'finance',
    name: '格隆汇快讯',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'gelonghui-lives-v4',
        label: 'www.gelonghui.com/api/live-channels/all/lives/v4',
        url: 'https://www.gelonghui.com/api/live-channels/all/lives/v4?limit=25',
        headers: { Referer: 'https://www.gelonghui.com/live' },
        parse: (body) => {
          const list = asArray(asRecord(safeJsonParse(body)).result);
          return list.map((raw) => {
            const r = asRecord(raw);
            const content = decodeHtmlEntities(asString(r.content));
            const id = asString(r.id);
            return {
              title: decodeHtmlEntities(asString(r.title)) || content.slice(0, 72),
              url: asString(r.route) ? resolveAbsoluteUrl(asString(r.route), 'https://www.gelonghui.com') : id ? `https://www.gelonghui.com/live/${id}` : '',
              timestamp: formatTimestamp(r.createTimestamp ?? r.updateTimestamp),
              summaryOrHeat: content.slice(0, 140) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'eastmoney',
    group: 'B_CN_ALL',
    category: 'finance',
    name: '东方财富快讯',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'eastmoney-fastnews',
        label: 'np-listapi.eastmoney.com/comm/web/getFastNewsList',
        url: 'https://np-listapi.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&sortEnd=&pageSize=25&req_trace=1',
        headers: { Referer: 'https://kuaixun.eastmoney.com/' },
        parse: (body) => {
          const list = asArray(asRecord(asRecord(safeJsonParse(body)).data).fastNewsList);
          return list.map((raw) => {
            const r = asRecord(raw);
            const code = asString(r.code);
            return {
              title: decodeHtmlEntities(asString(r.title) || asString(r.summary).slice(0, 72)),
              url: asString(r.url) || (code ? `https://finance.eastmoney.com/a/${code}.html` : ''),
              timestamp: formatTimestamp(r.showTime),
              summaryOrHeat: decodeHtmlEntities(asString(r.summary)).slice(0, 140) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'xueqiu',
    group: 'B_CN_ALL',
    category: 'finance',
    name: '雪球热股',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'xueqiu-hot-stock',
        label: 'stock.xueqiu.com/v5/stock/hot_stock/list.json',
        url: 'https://stock.xueqiu.com/v5/stock/hot_stock/list.json?size=30&type=10',
        headers: { Referer: 'https://xueqiu.com/' },
        parse: (body) => {
          const list = asArray(asRecord(asRecord(safeJsonParse(body)).data).items);
          return list.map((raw) => {
            const r = asRecord(raw);
            const symbol = asString(r.symbol);
            const name = asString(r.name);
            const percent = asString(r.percent);
            return {
              title: `${name}${symbol ? ` (${symbol})` : ''}`,
              url: symbol ? `https://xueqiu.com/S/${encodeURIComponent(symbol)}` : '',
              timestamp: null,
              summaryOrHeat: percent ? `涨跌幅 ${percent}%` : null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'qqnews',
    group: 'B_CN_ALL',
    category: 'society',
    name: '腾讯新闻热点榜',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'qqnews-hot-ranking',
        label: 'r.inews.qq.com/gw/event/hot_ranking_list',
        url: 'https://r.inews.qq.com/gw/event/hot_ranking_list?page_size=30',
        headers: { Referer: 'https://news.qq.com/' },
        parse: (body) => {
          const idlist = asArray(asRecord(safeJsonParse(body)).idlist);
          const newslist = asArray(asRecord(idlist[0]).newslist);
          return newslist
            .filter((raw) => asString(asRecord(raw).title))
            .map((raw) => {
              const r = asRecord(raw);
              const id = asString(r.id);
              const hotEvent = asRecord(r.hotEvent);
              return {
                title: decodeHtmlEntities(asString(r.title)),
                url: asString(r.url) || asString(r.surl) || (id ? `https://new.qq.com/rain/a/${id}` : ''),
                timestamp: formatTimestamp(r.timestamp ?? r.time),
                summaryOrHeat: asString(hotEvent.hotScore) ? `热度 ${asString(hotEvent.hotScore)}` : decodeHtmlEntities(asString(r.abstract)).slice(0, 140) || null,
              };
            });
        },
      },
      {
        key: 'qqnews-pc-hot-ranking',
        label: 'r.inews.qq.com/gw/event/pc_hot_ranking_list',
        url: 'https://r.inews.qq.com/gw/event/pc_hot_ranking_list?ids_hash=&offset=0&page_size=30',
        headers: { Referer: 'https://news.qq.com/' },
        parse: (body) => {
          const idlist = asArray(asRecord(safeJsonParse(body)).idlist);
          const newslist = asArray(asRecord(idlist[0]).newslist);
          return newslist
            .filter((raw) => asString(asRecord(raw).title))
            .map((raw) => {
              const r = asRecord(raw);
              const id = asString(r.id);
              const hotEvent = asRecord(r.hotEvent);
              return {
                title: decodeHtmlEntities(asString(r.title)),
                url: asString(r.url) || asString(r.surl) || (id ? `https://new.qq.com/rain/a/${id}` : ''),
                timestamp: formatTimestamp(r.timestamp ?? r.time),
                summaryOrHeat: asString(hotEvent.hotScore) ? `热度 ${asString(hotEvent.hotScore)}` : decodeHtmlEntities(asString(r.abstract)).slice(0, 140) || null,
              };
            });
        },
      },
    ],
  },
  {
    id: 'netease',
    group: 'B_CN_ALL',
    category: 'society',
    name: '网易新闻热榜',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'netease-fe-hot-flow',
        label: 'm.163.com/fe/api/hot/news/flow',
        url: 'https://m.163.com/fe/api/hot/news/flow',
        headers: { Referer: 'https://m.163.com/' },
        parse: (body) => {
          const list = asArray(asRecord(asRecord(safeJsonParse(body)).data).list);
          return list.map((raw) => {
            const r = asRecord(raw);
            const docid = asString(r.docid);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url: asString(r.url) || (docid ? `https://www.163.com/dy/article/${docid}.html` : ''),
              timestamp: formatTimestamp(r.ptime),
              summaryOrHeat: asString(r.hotScore) ? `热度 ${asString(r.hotScore)}` : asString(r.source) || null,
            };
          });
        },
      },
      {
        key: 'netease-gw-hot-list',
        label: 'gw.m.163.com/nc-main/api/v1/hqc/no-repeat-hot-list',
        url: 'https://gw.m.163.com/nc-main/api/v1/hqc/no-repeat-hot-list?size=30',
        headers: { Referer: 'https://m.163.com/' },
        parse: (body) => {
          const list = asArray(asRecord(asRecord(safeJsonParse(body)).data).items);
          return list.map((raw) => {
            const r = asRecord(raw);
            const contentId = asString(r.contentId) || asString(r.docId);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url: asString(r.url) || (contentId ? `https://www.163.com/dy/article/${contentId}.html` : ''),
              timestamp: formatTimestamp(r.ptime),
              summaryOrHeat: asString(r.hotScore) ? `热度 ${asString(r.hotScore)}` : asString(r.source) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'ifeng',
    group: 'B_CN_ALL',
    category: 'society',
    name: '凤凰网热榜',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'ifeng-alldata',
        label: 'www.ifeng.com (allData.hotNews1)',
        url: 'https://www.ifeng.com/',
        parse: (body) => {
          const match = body.match(/var\s+allData\s*=\s*(\{[\s\S]*?\});\s*\n/);
          if (!match?.[1]) return [];
          const root = asRecord(safeJsonParse(match[1]));
          const list = asArray(root.hotNews1);
          return list.map((raw) => {
            const r = asRecord(raw);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url: asString(r.url),
              timestamp: formatTimestamp(r.newsTime),
              summaryOrHeat: null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'chinanews',
    group: 'B_CN_ALL',
    category: 'society',
    name: '中新网 RSS',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'chinanews-scroll-rss',
        label: 'www.chinanews.com.cn/rss/scroll-news.xml',
        url: 'https://www.chinanews.com.cn/rss/scroll-news.xml',
        parse: (body) => parseRssOrAtom(body),
      },
      {
        key: 'chinanews-import-rss',
        label: 'www.chinanews.com.cn/rss/importnews.xml',
        url: 'https://www.chinanews.com.cn/rss/importnews.xml',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'jiemian',
    group: 'B_CN_ALL',
    category: 'society',
    name: '界面新闻',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'jiemian-getlist',
        label: 'a.jiemian.com/index.php?m=article&a=getList',
        url: 'https://a.jiemian.com/index.php?m=article&a=getList&cid=4&page=1',
        headers: { Referer: 'https://www.jiemian.com/' },
        parse: (body) => {
          const trimmed = body.trim().replace(/^[^(]*\(/, '').replace(/\);?$/, '');
          const root = asRecord(safeJsonParse(trimmed));
          const rst = asString(root.rst);
          if (rst) {
            return parseAnchorItems(rst, 'https://www.jiemian.com', 'a[href*="/article/"]', /\/article\/\d+/);
          }
          const list = asArray(root.list);
          return list.map((raw) => {
            const r = asRecord(raw);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url: asString(r.url) || (asString(r.id) ? `https://www.jiemian.com/article/${asString(r.id)}.html` : ''),
              timestamp: formatTimestamp(r.published),
              summaryOrHeat: decodeHtmlEntities(asString(r.summary)).slice(0, 140) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'kr36',
    group: 'B_CN_ALL',
    category: 'tech',
    name: '36氪快讯',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'kr36-gateway-newsflash',
        label: 'gateway.36kr.com/api/mis/nav/newsflash/flow',
        url: 'https://gateway.36kr.com/api/mis/nav/newsflash/flow',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://36kr.com',
          Referer: 'https://36kr.com/newsflashes',
        },
        buildBody: () =>
          JSON.stringify({
            partner_id: 'web',
            timestamp: Date.now(),
            param: { pageSize: 20, pageEvent: 0, siteId: 1, platformId: 2 },
          }),
        parse: (body) => {
          const list = asArray(asRecord(asRecord(safeJsonParse(body)).data).itemList);
          return list.map((raw) => {
            const r = asRecord(raw);
            const mat = asRecord(r.templateMaterial);
            const itemId = asString(r.itemId) || asString(mat.itemId);
            return {
              title: decodeHtmlEntities(asString(mat.widgetTitle)),
              url: itemId ? `https://36kr.com/newsflashes/${itemId}` : '',
              timestamp: formatTimestamp(mat.publishTime),
              summaryOrHeat: decodeHtmlEntities(asString(mat.widgetContent)).slice(0, 140) || null,
            };
          });
        },
      },
      {
        key: 'kr36-feed',
        label: '36kr.com/feed',
        url: 'https://36kr.com/feed',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'huxiu',
    group: 'B_CN_ALL',
    category: 'tech',
    name: '虎嗅',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'huxiu-rss',
        label: 'www.huxiu.com/rss/0.xml',
        url: 'https://www.huxiu.com/rss/0.xml',
        parse: (body) => parseRssOrAtom(body),
      },
      {
        key: 'huxiu-moment-api',
        label: 'moment-api.huxiu.com/web-v3/moment/feed',
        url: 'https://moment-api.huxiu.com/web-v3/moment/feed?platform=www',
        headers: { Referer: 'https://www.huxiu.com/' },
        parse: (body) => {
          const datalist = asArray(asRecord(asRecord(safeJsonParse(body)).data).datalist);
          return datalist.map((raw) => {
            const r = asRecord(raw);
            const content = decodeHtmlEntities(stripTags(asString(r.content)));
            const id = asString(r.object_id) || asString(r.moment_id);
            return {
              title: content.slice(0, 72),
              url: asString(r.url) || (id ? `https://www.huxiu.com/moment/${id}.html` : ''),
              timestamp: formatTimestamp(r.publish_time),
              summaryOrHeat: content.slice(0, 140) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'v2ex',
    group: 'B_CN_ALL',
    category: 'tech',
    name: 'V2EX 最热',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'v2ex-hot-json',
        label: 'www.v2ex.com/api/topics/hot.json',
        url: 'https://www.v2ex.com/api/topics/hot.json',
        parse: (body) => {
          const list = asArray(safeJsonParse(body));
          return list.map((raw) => {
            const r = asRecord(raw);
            const node = asRecord(r.node);
            const replies = asString(r.replies);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url: asString(r.url),
              timestamp: formatTimestamp(r.created),
              summaryOrHeat: [asString(node.title), replies ? `${replies} 回复` : ''].filter(Boolean).join(' · ') || null,
            };
          });
        },
      },
      {
        key: 'v2ex-latest-json',
        label: 'www.v2ex.com/api/topics/latest.json',
        url: 'https://www.v2ex.com/api/topics/latest.json',
        parse: (body) => {
          const list = asArray(safeJsonParse(body));
          return list.map((raw) => {
            const r = asRecord(raw);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url: asString(r.url),
              timestamp: formatTimestamp(r.created),
              summaryOrHeat: decodeHtmlEntities(asString(r.content)).slice(0, 140) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'oschina',
    group: 'B_CN_ALL',
    category: 'tech',
    name: '开源中国资讯',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'oschina-news-rss',
        label: 'www.oschina.net/news/rss',
        url: 'https://www.oschina.net/news/rss',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'tieba',
    group: 'B_CN_ALL',
    category: 'culture',
    name: '百度贴吧热议',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'tieba-topiclist',
        label: 'tieba.baidu.com/hottopic/browse/topicList',
        url: 'https://tieba.baidu.com/hottopic/browse/topicList',
        headers: { Referer: 'https://tieba.baidu.com/' },
        parse: (body) => {
          const list = asArray(asRecord(asRecord(asRecord(safeJsonParse(body)).data).bang_topic).topic_list);
          return list.map((raw) => {
            const r = asRecord(raw);
            return {
              title: decodeHtmlEntities(asString(r.topic_name)),
              url: asString(r.topic_url),
              timestamp: formatTimestamp(r.create_time),
              summaryOrHeat: [asString(r.discuss_num) ? `${asString(r.discuss_num)} 讨论` : '', decodeHtmlEntities(asString(r.topic_desc))].filter(Boolean).join(' · ').slice(0, 140) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'hupu',
    group: 'B_CN_ALL',
    category: 'culture',
    name: '虎扑步行街',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'hupu-topic-threads',
        label: 'm.hupu.com/api/v2/bbs/topicThreads',
        url: 'https://m.hupu.com/api/v2/bbs/topicThreads?topicId=1&page=1',
        headers: { Referer: 'https://m.hupu.com/' },
        parse: (body) => {
          const list = asArray(asRecord(asRecord(safeJsonParse(body)).data).topicThreads);
          return list.map((raw) => {
            const r = asRecord(raw);
            const tid = asString(r.tid);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url: asString(r.url) || (tid ? `https://bbs.hupu.com/${tid}.html` : ''),
              timestamp: formatTimestamp(r.createTime),
              summaryOrHeat: asString(r.replies) ? `${asString(r.replies)} 回复` : null,
            };
          });
        },
      },
      {
        key: 'hupu-all-gambia',
        label: 'bbs.hupu.com/all-gambia',
        url: 'https://bbs.hupu.com/all-gambia',
        parse: (body) => parseAnchorItems(body, 'https://bbs.hupu.com', 'a[href*=".html"]', /bbs\.hupu\.com\/\d+\.html/),
      },
    ],
  },
  {
    id: 'douban',
    group: 'B_CN_ALL',
    category: 'culture',
    name: '豆瓣热议',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'douban-hot-topics',
        label: 'm.douban.com/rexxar/api/v2/chart/hot_topics',
        url: 'https://m.douban.com/rexxar/api/v2/chart/hot_topics',
        headers: { Referer: 'https://m.douban.com/' },
        parse: (body) => {
          const list = asArray(asRecord(safeJsonParse(body)).items);
          return list.map((raw) => {
            const r = asRecord(raw);
            return {
              title: decodeHtmlEntities(asString(r.title) || asString(r.name)),
              url: asString(r.url) || asString(r.uri),
              timestamp: null,
              summaryOrHeat: asString(r.card_subtitle) || asString(r.read_count) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'gcores',
    group: 'B_CN_ALL',
    category: 'culture',
    name: '机核 GCORES',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'gcores-rss',
        label: 'www.gcores.com/rss',
        url: 'https://www.gcores.com/rss',
        parse: (body) => parseRssOrAtom(body),
      },
      {
        key: 'gcores-gapi-articles',
        label: 'www.gcores.com/gapi/v1/articles',
        url: 'https://www.gcores.com/gapi/v1/articles?page[limit]=20&sort=-published-at',
        headers: { Referer: 'https://www.gcores.com/' },
        parse: (body) => {
          const list = asArray(asRecord(safeJsonParse(body)).data);
          return list.map((raw) => {
            const r = asRecord(raw);
            const attr = asRecord(r.attributes);
            const id = asString(r.id);
            return {
              title: decodeHtmlEntities(asString(attr.title)),
              url: id ? `https://www.gcores.com/articles/${id}` : '',
              timestamp: formatTimestamp(attr['published-at']),
              summaryOrHeat: decodeHtmlEntities(asString(attr.desc)).slice(0, 140) || null,
            };
          });
        },
      },
    ],
  },
  {
    id: 'yystv',
    group: 'B_CN_ALL',
    category: 'culture',
    name: '游研社',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'yystv-rss',
        label: 'www.yystv.cn/rss/feed',
        url: 'https://www.yystv.cn/rss/feed',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'smzdm',
    group: 'B_CN_ALL',
    category: 'culture',
    name: '什么值得买',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'smzdm-rank-json',
        label: 'post.smzdm.com/rank/json_more/',
        url: 'https://post.smzdm.com/rank/json_more/?unit=1&p=1',
        headers: { Referer: 'https://post.smzdm.com/' },
        parse: (body) => {
          const list = asArray(asRecord(safeJsonParse(body)).data);
          return list.map((raw) => {
            const r = asRecord(raw);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url: asString(r.article_url) || asString(r.url),
              timestamp: formatTimestamp(r.publish_date_lt ?? r.publish_date),
              summaryOrHeat: decodeHtmlEntities(asString(r.content)).slice(0, 140) || null,
            };
          });
        },
      },
      {
        key: 'smzdm-feed',
        label: 'feed.smzdm.com/',
        url: 'https://feed.smzdm.com/',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'ruanyifeng',
    group: 'B_CN_ALL',
    category: 'tech',
    name: '阮一峰科技周刊 (RSS预设)',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'ruanyifeng-atom',
        label: 'www.ruanyifeng.com/blog/atom.xml',
        url: 'https://www.ruanyifeng.com/blog/atom.xml',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'meituan-tech',
    group: 'B_CN_ALL',
    category: 'tech',
    name: '美团技术团队 (RSS预设)',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'meituan-tech-feed',
        label: 'tech.meituan.com/feed/',
        url: 'https://tech.meituan.com/feed/',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },

  // ==================== Group C · 海外 AI 官方博客与垂直 RSS ====================
  {
    id: 'openai-news',
    group: 'C_GLOBAL_AI',
    category: 'ai',
    name: 'OpenAI News',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'openai-rss',
        label: 'openai.com/news/rss.xml',
        url: 'https://openai.com/news/rss.xml',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'deepmind-blog',
    group: 'C_GLOBAL_AI',
    category: 'ai',
    name: 'Google DeepMind Blog',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'deepmind-rss',
        label: 'deepmind.google/blog/rss.xml',
        url: 'https://deepmind.google/blog/rss.xml',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'google-ai-blog',
    group: 'C_GLOBAL_AI',
    category: 'ai',
    name: 'Google AI Blog',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'google-ai-rss',
        label: 'blog.google/technology/ai/rss/',
        url: 'https://blog.google/technology/ai/rss/',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'huggingface-blog',
    group: 'C_GLOBAL_AI',
    category: 'ai',
    name: 'Hugging Face Blog',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'hf-blog-feed',
        label: 'huggingface.co/blog/feed.xml',
        url: 'https://huggingface.co/blog/feed.xml',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'anthropic-news',
    group: 'C_GLOBAL_AI',
    category: 'ai',
    name: 'Anthropic News',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'anthropic-news-html',
        label: 'www.anthropic.com/news (SSR)',
        url: 'https://www.anthropic.com/news',
        parse: (body) => parseAnchorItems(body, 'https://www.anthropic.com', 'a[href^="/news/"]', /\/news\/[^/]+$/),
      },
    ],
  },
  {
    id: 'xai-news',
    group: 'C_GLOBAL_AI',
    category: 'ai',
    name: 'xAI News',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'xai-news-html',
        label: 'x.ai/news (SSR)',
        url: 'https://x.ai/news',
        parse: (body) => parseAnchorItems(body, 'https://x.ai', 'a[href^="/news/"]', /\/news\/[^/]+$/),
      },
    ],
  },
  {
    id: 'mit-tr-ai',
    group: 'C_GLOBAL_AI',
    category: 'ai',
    name: 'MIT Tech Review AI',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'mit-tr-ai-feed',
        label: 'technologyreview.com/topic/artificial-intelligence/feed',
        url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'the-decoder',
    group: 'C_GLOBAL_AI',
    category: 'ai',
    name: 'The Decoder',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'the-decoder-feed',
        label: 'the-decoder.com/feed/',
        url: 'https://the-decoder.com/feed/',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'simonwillison',
    group: 'C_GLOBAL_AI',
    category: 'ai',
    name: 'Simon Willison Weblog',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'simonwillison-atom',
        label: 'simonwillison.net/atom/everything/',
        url: 'https://simonwillison.net/atom/everything/',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'arxiv-cs-ai',
    group: 'C_GLOBAL_AI',
    category: 'ai',
    name: 'arXiv cs.AI',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'arxiv-cs-ai-rss',
        label: 'rss.arxiv.org/rss/cs.AI',
        url: 'https://rss.arxiv.org/rss/cs.AI',
        parse: (body) => parseRssOrAtom(body),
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
    metrics.p95Ms < 5000 &&
    metrics.itemCount >= 8 &&
    metrics.titleRate === 1 &&
    metrics.urlRate === 1
  ) {
    return 'DEFAULT_ON';
  }
  return 'OPTIONAL';
}

function scoreCandidate(m: CandidateMetrics): number {
  const tierScore = m.classification === 'DEFAULT_ON' ? 1000 : m.classification === 'OPTIONAL' ? 500 : 0;
  return tierScore + m.okRounds * 100 + Math.min(m.itemCount, 50) - m.p95Ms / 200;
}

async function probeCandidate(
  candidate: CandidateSpec,
): Promise<{ metrics: CandidateMetrics; lastItems: ParsedItem[] }> {
  const rounds: RoundSample[] = [];

  for (let round = 1; round <= ROUND_COUNT; round += 1) {
    try {
      const { res, elapsedMs } = await fetchWithTimeout(candidate.url, {
        method: candidate.method,
        headers: candidate.headers,
        body: candidate.buildBody?.(),
      });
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
          const items = candidate.parse(text, contentType).filter((it) => it.title.length > 0 && /^https?:\/\//i.test(it.url));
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
    sampleTitle: items[0]?.title.slice(0, 44) ?? '-',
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
    let readabilityChars = 0;
    if (res.ok && !gateReason && bytes >= 1024) {
      try {
        const { document } = parseHTML(text);
        const parsed = new Readability(
          document as unknown as ConstructorParameters<typeof Readability>[0],
          { charThreshold: 120 },
        ).parse();
        readabilityChars = decodeHtmlEntities(parsed?.textContent ?? '').length;
      } catch {
        readabilityChars = 0;
      }
    }
    const readabilityViable =
      res.ok && !gateReason && (readabilityChars >= 160 || plainTextChars >= 400);
    return {
      targetUrl: url,
      finalUrl: res.url,
      status: res.status,
      elapsedMs: Math.round(elapsedMs),
      loginOrWafReason: gateReason,
      htmlBytes: bytes,
      plainTextChars,
      readabilityChars,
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
      readabilityChars: 0,
      error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
      readabilityViable: false,
    };
  }
}

// ==================== Group D · 免费免 Key 在线翻译通道实测 ====================

const SAMPLE_EN_TO_ZH = 'OpenAI and DeepMind researchers announced a new mathematical reasoning benchmark today.';
const SAMPLE_ZH_TO_EN = '深度求索与月之暗面发布新一代推理模型，显著降低企业部署成本。';

interface TranslationChannelSpec {
  id: string;
  name: string;
  runOnce: (text: string, direction: 'en->zh-CN' | 'zh-CN->en') => Promise<{
    status: number | null;
    elapsedMs: number;
    translated: string;
    error: string | null;
  }>;
}

const TRANSLATION_CHANNELS: TranslationChannelSpec[] = [
  {
    id: 'edge-translatetext',
    name: 'Microsoft Edge translatetext',
    async runOnce(text, direction) {
      const to = direction === 'en->zh-CN' ? 'zh-Hans' : 'en';
      const from = direction === 'en->zh-CN' ? 'en' : 'zh-Hans';
      const url = `https://edge.microsoft.com/translate/translatetext?from=${from}&to=${to}&isEnterpriseClient=false`;
      try {
        const { res, elapsedMs } = await fetchWithTimeout(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://www.microsoft.com',
            Referer: 'https://www.bing.com/translator',
          },
          body: JSON.stringify([text]),
        });
        const body = await res.text();
        if (!res.ok) {
          return { status: res.status, elapsedMs, translated: '', error: `HTTP ${res.status}: ${body.slice(0, 80)}` };
        }
        const parsed = safeJsonParse(body);
        const first = asRecord(asArray(parsed)[0]);
        const translations = asArray(first.translations);
        const translated = asString(asRecord(translations[0]).text);
        return {
          status: res.status,
          elapsedMs,
          translated,
          error: translated ? null : 'Empty translation payload',
        };
      } catch (err) {
        return {
          status: null,
          elapsedMs: REQUEST_TIMEOUT_MS,
          translated: '',
          error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
        };
      }
    },
  },
  {
    id: 'bing-cn-web',
    name: 'Bing CN Web ttranslatev3',
    async runOnce(text, direction) {
      const start = performance.now();
      try {
        const pageRes = await fetchWithTimeout('https://cn.bing.com/translator');
        const pageHtml = await pageRes.res.text();
        const ig = pageHtml.match(/IG:"([A-F0-9]+)"/i)?.[1] ?? '';
        const iid = pageHtml.match(/data-iid="([^"]+)"/i)?.[1] ?? 'translator.5028';
        const abuseMatch = pageHtml.match(/params_AbusePreventionHelper\s*=\s*\[(\d+),"([^"]+)",(\d+)\]/);
        if (!ig || !abuseMatch) {
          return {
            status: pageRes.res.status,
            elapsedMs: performance.now() - start,
            translated: '',
            error: 'Missing IG or params_AbusePreventionHelper token',
          };
        }
        const [, key, token] = abuseMatch;
        const fromLang = direction === 'en->zh-CN' ? 'en' : 'zh-Hans';
        const toLang = direction === 'en->zh-CN' ? 'zh-Hans' : 'en';
        const cookie = pageRes.res.headers.get('set-cookie') ?? '';
        const form = new URLSearchParams({
          fromLang,
          to: toLang,
          text,
          tryFetchingGenderDebiasedTranslations: 'true',
          token,
          key,
        });
        const postUrl = `https://cn.bing.com/ttranslatev3?isVertical=1&&IG=${encodeURIComponent(ig)}&IID=${encodeURIComponent(iid)}.1`;
        const postRes = await fetchWithTimeout(postUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Referer: 'https://cn.bing.com/translator',
            ...(cookie ? { Cookie: cookie.split(';')[0] ?? '' } : {}),
          },
          body: form.toString(),
        });
        const elapsedMs = performance.now() - start;
        const rawText = await postRes.res.text();
        if (!postRes.res.ok) {
          return { status: postRes.res.status, elapsedMs, translated: '', error: `HTTP ${postRes.res.status}` };
        }
        const parsed = safeJsonParse(rawText);
        const first = asRecord(asArray(parsed)[0]);
        const translated = asString(asRecord(asArray(first.translations)[0]).text);
        return {
          status: postRes.res.status,
          elapsedMs,
          translated,
          error: translated ? null : `Unexpected response: ${rawText.slice(0, 80)}`,
        };
      } catch (err) {
        return {
          status: null,
          elapsedMs: performance.now() - start,
          translated: '',
          error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
        };
      }
    },
  },
  {
    id: 'tencent-transmart',
    name: 'Tencent TranSmart API',
    async runOnce(text, direction) {
      const source = direction === 'en->zh-CN' ? 'en' : 'zh';
      const target = direction === 'en->zh-CN' ? 'zh' : 'en';
      try {
        const { res, elapsedMs } = await fetchWithTimeout('https://transmart.qq.com/api/imt', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://transmart.qq.com',
            Referer: 'https://transmart.qq.com/zh-CN/index',
          },
          body: JSON.stringify({
            header: {
              fn: 'auto_translation',
              client_key: 'browser-chrome-131.0.0-Windows 10-probe-glassnews',
            },
            type: 'plain',
            model_category: 'normal',
            source: { lang: source, text_list: [text] },
            target: { lang: target },
          }),
        });
        const body = await res.text();
        if (!res.ok) {
          return { status: res.status, elapsedMs, translated: '', error: `HTTP ${res.status}` };
        }
        const root = asRecord(safeJsonParse(body));
        const translated = asString(asArray(root.auto_translation)[0]);
        return {
          status: res.status,
          elapsedMs,
          translated,
          error: translated ? null : `Unexpected payload: ${body.slice(0, 80)}`,
        };
      } catch (err) {
        return {
          status: null,
          elapsedMs: REQUEST_TIMEOUT_MS,
          translated: '',
          error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
        };
      }
    },
  },
  {
    id: 'google-gtx',
    name: 'Google Translate (gtx)',
    async runOnce(text, direction) {
      const sl = direction === 'en->zh-CN' ? 'en' : 'zh-CN';
      const tl = direction === 'en->zh-CN' ? 'zh-CN' : 'en';
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&q=${encodeURIComponent(text)}`;
      try {
        const { res, elapsedMs } = await fetchWithTimeout(url);
        const body = await res.text();
        if (!res.ok) {
          return { status: res.status, elapsedMs, translated: '', error: `HTTP ${res.status}` };
        }
        const parsed = asArray(safeJsonParse(body));
        const segments = asArray(parsed[0]);
        const translated = segments.map((seg) => asString(asArray(seg)[0])).join('');
        return {
          status: res.status,
          elapsedMs,
          translated,
          error: translated ? null : 'Empty gtx translation',
        };
      } catch (err) {
        return {
          status: null,
          elapsedMs: REQUEST_TIMEOUT_MS,
          translated: '',
          error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
        };
      }
    },
  },
  {
    id: 'mymemory',
    name: 'MyMemory Public API',
    async runOnce(text, direction) {
      const pair = direction === 'en->zh-CN' ? 'en|zh-CN' : 'zh-CN|en';
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(pair)}`;
      try {
        const { res, elapsedMs } = await fetchWithTimeout(url);
        const body = await res.text();
        if (!res.ok) {
          return { status: res.status, elapsedMs, translated: '', error: `HTTP ${res.status}` };
        }
        const root = asRecord(safeJsonParse(body));
        const translated = asString(asRecord(root.responseData).translatedText);
        const quotaStatus = asString(root.responseStatus);
        if (quotaStatus && quotaStatus !== '200') {
          return { status: res.status, elapsedMs, translated: '', error: `responseStatus=${quotaStatus}` };
        }
        return {
          status: res.status,
          elapsedMs,
          translated,
          error: translated ? null : 'Empty MyMemory response',
        };
      } catch (err) {
        return {
          status: null,
          elapsedMs: REQUEST_TIMEOUT_MS,
          translated: '',
          error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
        };
      }
    },
  },
];

async function probeTranslationChannels(): Promise<TranslationChannelReport[]> {
  const reports: TranslationChannelReport[] = [];
  const directions: Array<{ dir: 'en->zh-CN' | 'zh-CN->en'; text: string }> = [
    { dir: 'en->zh-CN', text: SAMPLE_EN_TO_ZH },
    { dir: 'zh-CN->en', text: SAMPLE_ZH_TO_EN },
  ];

  for (const ch of TRANSLATION_CHANNELS) {
    for (const { dir, text } of directions) {
      const statuses: Array<number | null> = [];
      const elapsedList: number[] = [];
      const errors: string[] = [];
      let okRounds = 0;
      let sampleOutput = '';

      for (let round = 1; round <= ROUND_COUNT; round += 1) {
        const res = await ch.runOnce(text, dir);
        statuses.push(res.status);
        elapsedList.push(res.elapsedMs);
        if (!res.error && res.translated.trim()) {
          okRounds += 1;
          if (!sampleOutput) sampleOutput = res.translated.trim();
        } else if (res.error) {
          errors.push(res.error);
        }
        if (round < ROUND_COUNT) await sleep(ROUND_DELAY_MS);
      }

      const sortedElapsed = [...elapsedList].sort((a, b) => a - b);
      const classification: TierClassification =
        okRounds === ROUND_COUNT && percentile95(sortedElapsed) < 5000
          ? 'DEFAULT_ON'
          : okRounds >= 2
            ? 'OPTIONAL'
            : 'DEGRADED_OR_BLOCKED';

      reports.push({
        id: ch.id,
        name: ch.name,
        direction: dir,
        okRounds,
        totalRounds: ROUND_COUNT,
        statuses,
        medianMs: median(sortedElapsed),
        p95Ms: percentile95(sortedElapsed),
        sampleOutput: sampleOutput || '-',
        errors: Array.from(new Set(errors)),
        classification,
      });
    }
  }

  return reports;
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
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

function appendSourceGroupTable(lines: string[], title: string, groupReports: PlatformReport[]): void {
  lines.push(`## ${title}`);
  lines.push('');
  lines.push('| 平台 | 分类 | 最佳端点 | 成功率 | P95 / 中位耗时 | 条数 | 标题/URL/时间/摘要 | 拦截/报错 | 分级 | 样本标题（前44字） |');
  lines.push('| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :--- | :---: | :--- |');
  for (const rep of groupReports) {
    const b = rep.bestCandidate;
    const fields = `${pct(b.titleRate)}/${pct(b.urlRate)}/${pct(b.timestampRate)}/${pct(b.summaryOrHeatRate)}`;
    const gate = (b.loginOrWafReason ?? b.errors[0] ?? '无').replace(/\|/g, '\\|');
    const safeTitle = b.sampleTitle.replace(/\|/g, '\\|');
    lines.push(
      `| **${rep.name}** (\`${rep.id}\`) | \`${rep.category}\` | \`${b.label}\` | ${b.okRounds}/${b.totalRounds} | ${b.p95Ms}ms / ${b.medianMs}ms | ${b.itemCount} | ${fields} | ${gate} | **${b.classification}** | ${safeTitle} |`,
    );
  }
  lines.push('');
}

function buildMarkdownReport(
  generatedAt: string,
  envProxyFlags: Record<string, boolean>,
  reports: PlatformReport[],
  translationReports: TranslationChannelReport[],
): string {
  const lines: string[] = [];
  lines.push('# GlassNews R5.0 扩源与免 Key 免费翻译实网只读探针报告');
  lines.push('');
  lines.push(`- **实测时间**: ${generatedAt}`);
  lines.push(`- **Node 版本**: ${process.version}`);
  lines.push(
    `- **环境代理变量存在状态**: \`HTTP_PROXY=${envProxyFlags.HTTP_PROXY}\`, \`HTTPS_PROXY=${envProxyFlags.HTTPS_PROXY}\`, \`ALL_PROXY=${envProxyFlags.ALL_PROXY}\`, \`NODE_USE_ENV_PROXY=${envProxyFlags.NODE_USE_ENV_PROXY}\``,
  );
  lines.push('');

  appendSourceGroupTable(
    lines,
    '1. Group A · 国内 AI 垂直候选源',
    reports.filter((r) => r.group === 'A_CN_AI'),
  );
  appendSourceGroupTable(
    lines,
    '2. Group B · 国内全品类直连候选源',
    reports.filter((r) => r.group === 'B_CN_ALL'),
  );
  appendSourceGroupTable(
    lines,
    '3. Group C · 海外 AI 官方博客与垂直 RSS 候选',
    reports.filter((r) => r.group === 'C_GLOBAL_AI'),
  );

  lines.push('## 4. Group D · 免费免 Key 在线翻译通道实测');
  lines.push('');
  lines.push('| 通道 | 方向 | 成功率 | 状态码 | P95 / 中位耗时 | 分级 | 错误摘要 | 样本译文 |');
  lines.push('| :--- | :---: | :---: | :---: | :---: | :---: | :--- | :--- |');
  for (const t of translationReports) {
    const errText = (t.errors[0] ?? '无').replace(/\|/g, '\\|');
    const outText = t.sampleOutput.slice(0, 80).replace(/\|/g, '\\|');
    lines.push(
      `| **${t.name}** (\`${t.id}\`) | \`${t.direction}\` | ${t.okRounds}/${t.totalRounds} | ${t.statuses.map((s) => s ?? 'ERR').join(',')} | ${t.p95Ms}ms / ${t.medianMs}ms | **${t.classification}** | ${errText} | ${outText} |`,
    );
  }
  lines.push('');

  lines.push('## 5. 详情页正文 HTML 与 Readability 预检结果');
  lines.push('');
  lines.push('| 平台 | 抽样原文 URL | HTTP | 耗时 | HTML 字节 | Readability 字符 | 拦截/报错 | Readability 预判 |');
  lines.push('| :--- | :--- | :---: | :---: | :---: | :---: | :--- | :---: |');
  for (const rep of reports) {
    if (!rep.articlePrecheck) continue;
    const p = rep.articlePrecheck;
    const gate = (p.loginOrWafReason ?? p.error ?? '无').replace(/\|/g, '\\|');
    lines.push(
      `| **${rep.name}** (\`${rep.id}\`) | ${p.targetUrl} | ${p.status ?? 'ERR'} | ${p.elapsedMs}ms | ${p.htmlBytes} | ${p.readabilityChars} | ${gate} | ${p.readabilityViable ? '可行' : '受限/不适用'} |`,
    );
  }
  lines.push('');

  lines.push('## 6. R5.0 分级结论汇总');
  lines.push('');
  for (const [groupKey, groupTitle] of [
    ['A_CN_AI', 'Group A 国内 AI 垂直'],
    ['B_CN_ALL', 'Group B 国内全品类'],
    ['C_GLOBAL_AI', 'Group C 海外 AI 官方/垂直'],
  ] as const) {
    const sub = reports.filter((r) => r.group === groupKey);
    const def = sub.filter((r) => r.bestCandidate.classification === 'DEFAULT_ON');
    const opt = sub.filter((r) => r.bestCandidate.classification === 'OPTIONAL');
    const blk = sub.filter((r) => r.bestCandidate.classification === 'DEGRADED_OR_BLOCKED');
    lines.push(`### ${groupTitle}`);
    lines.push(`- **DEFAULT_ON (${def.length})**: ${def.map((r) => `${r.name}(\`${r.id}\`)`).join('、') || '无'}`);
    lines.push(`- **OPTIONAL (${opt.length})**: ${opt.map((r) => `${r.name}(\`${r.id}\`)`).join('、') || '无'}`);
    lines.push(
      `- **DEGRADED_OR_BLOCKED (${blk.length})**: ${blk.map((r) => `${r.name}(\`${r.id}\`: ${r.bestCandidate.loginOrWafReason ?? r.bestCandidate.errors[0] ?? '不可达'})`).join('、') || '无'}`,
    );
    lines.push('');
  }

  const okTrans = translationReports.filter((t) => t.classification === 'DEFAULT_ON');
  const optTrans = translationReports.filter((t) => t.classification === 'OPTIONAL');
  const badTrans = translationReports.filter((t) => t.classification === 'DEGRADED_OR_BLOCKED');
  lines.push('### Group D 免费翻译通道');
  lines.push(`- **DEFAULT_ON (${okTrans.length})**: ${okTrans.map((t) => `${t.id}[${t.direction}]`).join('、') || '无'}`);
  lines.push(`- **OPTIONAL (${optTrans.length})**: ${optTrans.map((t) => `${t.id}[${t.direction}]`).join('、') || '无'}`);
  lines.push(`- **DEGRADED_OR_BLOCKED (${badTrans.length})**: ${badTrans.map((t) => `${t.id}[${t.direction}]: ${t.errors[0] ?? '不可达'}`).join('、') || '无'}`);

  return lines.join('\n');
}

async function main(): Promise<void> {
  const envProxyFlags = {
    HTTP_PROXY: Boolean(process.env.HTTP_PROXY || process.env.http_proxy),
    HTTPS_PROXY: Boolean(process.env.HTTPS_PROXY || process.env.https_proxy),
    ALL_PROXY: Boolean(process.env.ALL_PROXY || process.env.all_proxy),
    NODE_USE_ENV_PROXY: Boolean(process.env.NODE_USE_ENV_PROXY),
  };

  console.log('=== GlassNews R5.0 Sources & Free Translation Probe ===');
  console.log('Node:', process.version);
  console.log('Env proxy flags:', JSON.stringify(envProxyFlags));
  console.log(`Probing ${PLATFORMS.length} source targets + ${TRANSLATION_CHANNELS.length} translation channels...`);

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
      group: platform.group,
      category: platform.category,
      name: platform.name,
      bestCandidate: best.metrics,
      allCandidates: candidateResults.map((c) => c.metrics),
      articlePrecheck,
    } satisfies PlatformReport;
  });

  const translationReports = await probeTranslationChannels();

  const generatedAt = new Date().toISOString();
  const markdown = buildMarkdownReport(generatedAt, envProxyFlags, reports, translationReports);

  const artifactsDir = path.resolve(process.cwd(), 'artifacts');
  await mkdir(artifactsDir, { recursive: true });
  await writeFile(
    path.join(artifactsDir, 'r5-0-probe-report.json'),
    JSON.stringify({ generatedAt, nodeVersion: process.version, envProxyFlags, reports, translationReports }, null, 2),
    'utf8',
  );
  await writeFile(path.join(artifactsDir, 'r5-0-probe-report.md'), markdown, 'utf8');

  console.log('');
  console.log(markdown);
}

main().catch((err) => {
  console.error('Probe failed:', err);
  process.exitCode = 1;
});
