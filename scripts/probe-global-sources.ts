import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { parseHTML } from 'linkedom';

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
  kind: 'adapter' | 'rss-preset';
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
  kind: 'adapter' | 'rss-preset';
  name: string;
  role: string;
  bestCandidate: CandidateMetrics;
  allCandidates: CandidateMetrics[];
  articlePrecheck: ArticlePrecheckResult | null;
}

const REQUEST_TIMEOUT_MS = 10_000;
const ROUND_COUNT = 3;
const ROUND_DELAY_MS = 350;
const CONCURRENCY_LIMIT = 4;

const DEFAULT_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const REDDIT_POLITE_UA = 'desktop:GlassNews:v0.1.0 (local read-only news aggregator)';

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
    lowerUrl.includes('/login') ||
    lowerUrl.includes('/signin') ||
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
    pageTitle.includes('just a moment') ||
    pageTitle.includes('access denied') ||
    pageTitle.includes('attention required') ||
    pageTitle.includes('verify you are human')
  ) {
    return `Challenge title: ${pageTitle.slice(0, 60)}`;
  }

  return null;
}

async function decodeResponseText(res: Response): Promise<{ text: string; contentType: string; bytes: number }> {
  const contentType = res.headers.get('content-type') ?? '';
  const buffer = await res.arrayBuffer();
  return {
    text: new TextDecoder('utf-8').decode(buffer),
    contentType,
    bytes: buffer.byteLength,
  };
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
        Accept: 'application/json, application/rss+xml, application/atom+xml, application/xml, text/xml, text/html, */*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,zh-CN;q=0.8',
        ...extraHeaders,
      },
    });
    const elapsedMs = performance.now() - start;
    return { res, elapsedMs };
  } finally {
    clearTimeout(timer);
  }
}

function parseGitHubTrending(html: string): ParsedItem[] {
  const { document } = parseHTML(html);
  const rows = Array.from(document.querySelectorAll('article.Box-row'));
  const items: ParsedItem[] = [];
  for (const row of rows) {
    const linkEl = row.querySelector('h2 a');
    const href = linkEl?.getAttribute('href')?.trim() ?? '';
    if (!href) continue;
    const repoPath = href.replace(/^\/+/, '');
    const title = repoPath;
    const desc = (row.querySelector('p')?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const lang = (row.querySelector('[itemprop="programmingLanguage"]')?.textContent ?? '').trim();
    const todayMatch = (row.textContent ?? '').match(/([\d,]+)\s+stars\s+today/i);
    const totalStarsEl = row.querySelector(`a[href="/${repoPath}/stargazers"]`);
    const totalStars = (totalStarsEl?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const heatParts = [
      lang || null,
      todayMatch?.[1] ? `+${todayMatch[1]} stars today` : null,
      totalStars ? `${totalStars} stars` : null,
    ].filter(Boolean);
    items.push({
      title,
      url: `https://github.com/${repoPath}`,
      timestamp: new Date().toISOString(),
      summaryOrHeat: [heatParts.join(' · '), desc].filter(Boolean).join(' — ').slice(0, 140) || null,
    });
  }
  return items;
}

const PLATFORMS: PlatformSpec[] = [
  {
    id: 'hn',
    kind: 'adapter',
    name: 'Hacker News',
    role: '海外科技社区主力',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'hn-algolia-front-page',
        label: 'hn.algolia.com/api/v1/search?tags=front_page',
        url: 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30',
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const hits = asArray(root.hits);
          return hits.map((raw) => {
            const r = asRecord(raw);
            const id = asString(r.objectID);
            const title = asString(r.title);
            const url = asString(r.url) || (id ? `https://news.ycombinator.com/item?id=${id}` : '');
            const points = asString(r.points);
            const comments = asString(r.num_comments);
            const author = asString(r.author);
            return {
              title: decodeHtmlEntities(title),
              url,
              timestamp: formatTimestamp(r.created_at),
              summaryOrHeat:
                [
                  points ? `${points} pts` : '',
                  comments ? `${comments} comments` : '',
                  author ? `by ${author}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ') || null,
            };
          });
        },
      },
      {
        key: 'hn-firebase-topstories',
        label: 'hacker-news.firebaseio.com/v0/topstories.json',
        url: 'https://hacker-news.firebaseio.com/v0/topstories.json',
        parse: (body) => {
          const ids = asArray(safeJsonParse(body)).slice(0, 30);
          return ids.map((id) => ({
            title: `HN story #${asString(id)}`,
            url: `https://news.ycombinator.com/item?id=${asString(id)}`,
            timestamp: null,
            summaryOrHeat: 'ID index reachable (requires item fan-out)',
          }));
        },
      },
    ],
  },
  {
    id: 'github',
    kind: 'adapter',
    name: 'GitHub Trending',
    role: '开源生态日榜',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'github-trending-daily',
        label: 'github.com/trending?since=daily',
        url: 'https://github.com/trending?since=daily',
        parse: (body) => parseGitHubTrending(body),
      },
    ],
  },
  {
    id: 'producthunt',
    kind: 'adapter',
    name: 'Product Hunt',
    role: '新产品发布官方 Atom',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'producthunt-feed',
        label: 'www.producthunt.com/feed',
        url: 'https://www.producthunt.com/feed',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'reddit',
    kind: 'adapter',
    name: 'Reddit',
    role: '海外社区热议（严禁绕过反爬）',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'reddit-rss-www',
        label: 'www.reddit.com/r/technology+worldnews+MachineLearning/hot.rss',
        url: 'https://www.reddit.com/r/technology+worldnews+MachineLearning/hot.rss?limit=25',
        headers: { 'User-Agent': REDDIT_POLITE_UA },
        parse: (body) => parseRssOrAtom(body),
      },
      {
        key: 'reddit-rss-old',
        label: 'old.reddit.com/r/technology+worldnews/hot.rss',
        url: 'https://old.reddit.com/r/technology+worldnews/hot.rss?limit=25',
        headers: { 'User-Agent': REDDIT_POLITE_UA },
        parse: (body) => parseRssOrAtom(body),
      },
      {
        key: 'reddit-json-www',
        label: 'www.reddit.com/r/technology+worldnews/hot.json',
        url: 'https://www.reddit.com/r/technology+worldnews/hot.json?limit=25&raw_json=1',
        headers: { 'User-Agent': REDDIT_POLITE_UA },
        parse: (body) => {
          const root = asRecord(safeJsonParse(body));
          const data = asRecord(root.data);
          const children = asArray(data.children);
          return children.map((raw) => {
            const r = asRecord(asRecord(raw).data);
            const permalink = asString(r.permalink);
            return {
              title: decodeHtmlEntities(asString(r.title)),
              url: permalink ? `https://www.reddit.com${permalink}` : asString(r.url),
              timestamp: formatTimestamp(r.created_utc),
              summaryOrHeat: `r/${asString(r.subreddit)} · ${asString(r.score)} pts`,
            };
          });
        },
      },
    ],
  },
  {
    id: 'rss-bbc-world',
    kind: 'rss-preset',
    name: 'BBC World News RSS',
    role: '海外官方主流媒体预设',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'bbc-world-rss',
        label: 'feeds.bbci.co.uk/news/world/rss.xml',
        url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'rss-bbc-tech',
    kind: 'rss-preset',
    name: 'BBC Technology RSS',
    role: '海外官方科技新闻预设',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'bbc-tech-rss',
        label: 'feeds.bbci.co.uk/news/technology/rss.xml',
        url: 'https://feeds.bbci.co.uk/news/technology/rss.xml',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'rss-techcrunch',
    kind: 'rss-preset',
    name: 'TechCrunch RSS',
    role: '海外科技创投预设',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'techcrunch-feed',
        label: 'techcrunch.com/feed/',
        url: 'https://techcrunch.com/feed/',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'rss-theverge',
    kind: 'rss-preset',
    name: 'The Verge RSS',
    role: '海外数码科技预设',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'theverge-atom',
        label: 'www.theverge.com/rss/index.xml',
        url: 'https://www.theverge.com/rss/index.xml',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'rss-arstechnica',
    kind: 'rss-preset',
    name: 'Ars Technica RSS',
    role: '海外工程与科学预设',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'arstechnica-feed',
        label: 'feeds.arstechnica.com/arstechnica/index',
        url: 'https://feeds.arstechnica.com/arstechnica/index',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'rss-reuters',
    kind: 'rss-preset',
    name: 'Reuters RSS 候选',
    role: '国际通讯社候选',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'reutersagency-feed',
        label: 'www.reutersagency.com/feed/',
        url: 'https://www.reutersagency.com/feed/',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'rss-apnews',
    kind: 'rss-preset',
    name: 'AP News RSS 候选',
    role: '国际通讯社候选',
    hasArticlePrecheck: false,
    candidates: [
      {
        key: 'apnews-rss',
        label: 'apnews.com/index.rss',
        url: 'https://apnews.com/index.rss',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'rss-guardian',
    kind: 'rss-preset',
    name: 'The Guardian World RSS',
    role: '备选主流国际新闻预设',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'guardian-world-rss',
        label: 'www.theguardian.com/world/rss',
        url: 'https://www.theguardian.com/world/rss',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'rss-npr',
    kind: 'rss-preset',
    name: 'NPR News RSS',
    role: '备选主流美国新闻预设',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'npr-news-rss',
        label: 'feeds.npr.org/1001/rss.xml',
        url: 'https://feeds.npr.org/1001/rss.xml',
        parse: (body) => parseRssOrAtom(body),
      },
    ],
  },
  {
    id: 'rss-cnbc',
    kind: 'rss-preset',
    name: 'CNBC World Finance RSS',
    role: '海外财经与市场预设',
    hasArticlePrecheck: true,
    candidates: [
      {
        key: 'cnbc-world-rss',
        label: 'www.cnbc.com/id/100727362/device/rss/rss.html',
        url: 'https://www.cnbc.com/id/100727362/device/rss/rss.html',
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
    metrics.itemCount >= 10 &&
    metrics.titleRate === 1 &&
    metrics.urlRate === 1
  ) {
    return 'DEFAULT_ON';
  }
  return 'OPTIONAL';
}

async function probeCandidate(
  candidate: CandidateSpec,
): Promise<{ metrics: CandidateMetrics; lastItems: ParsedItem[] }> {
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
    sampleTitle: items[0]?.title.slice(0, 48) ?? '-',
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
    Math.round(m.timestampRate * 5_000) +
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
  lines.push('# GlassNews R3.0 海外免费公开源实网只读探针报告');
  lines.push('');
  lines.push(`- **实测时间**: ${generatedAt}`);
  lines.push(`- **Node 版本**: ${process.version}`);
  lines.push(
    `- **环境代理变量存在状态**: \`HTTP_PROXY=${envProxyFlags.HTTP_PROXY}\`, \`HTTPS_PROXY=${envProxyFlags.HTTPS_PROXY}\`, \`ALL_PROXY=${envProxyFlags.ALL_PROXY}\`, \`NODE_USE_ENV_PROXY=${envProxyFlags.NODE_USE_ENV_PROXY}\``,
  );
  lines.push('');
  lines.push('## 1. 候选海外源综合实测结果（择优汇总）');
  lines.push('');
  lines.push(
    '| 类型 | 平台 | 最佳端点 | 成功率 | P95 / 中位耗时 | 条数 | 标题 / URL / 时间 / 摘要热度 | 登录墙/拦截 | 建议分级 | 样本标题（前48字） |',
  );
  lines.push('| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- | :---: | :--- |');

  for (const rep of reports) {
    const b = rep.bestCandidate;
    const fields = `${pct(b.titleRate)} / ${pct(b.urlRate)} / ${pct(b.timestampRate)} / ${pct(b.summaryOrHeatRate)}`;
    const gate = b.loginOrWafReason ?? (b.errors.length > 0 ? b.errors[0] : '无');
    const safeTitle = b.sampleTitle.replace(/\|/g, '\\|');
    lines.push(
      `| ${rep.kind} | **${rep.name}** (\`${rep.id}\`) | \`${b.label}\` | ${b.okRounds}/${b.totalRounds} | ${b.p95Ms}ms / ${b.medianMs}ms | ${b.itemCount} | ${fields} | ${gate} | **${b.classification}** | ${safeTitle} |`,
    );
  }

  lines.push('');
  lines.push('## 2. 详情页正文 HTML 预检结果（Readability 可行性）');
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
  lines.push('## 4. R3.0 退出门禁分级结论');
  lines.push('');
  lines.push(
    `- **默认开启（DEFAULT_ON · ${defaults.length} 个）**: ${defaults.map((r) => `${r.name}(\`${r.id}\`)`).join('、') || '无'}`,
  );
  lines.push(
    `- **可选开启（OPTIONAL · ${optionals.length} 个）**: ${optionals.map((r) => `${r.name}(\`${r.id}\`)`).join('、') || '无'}`,
  );
  lines.push(
    `- **降级/剔除（DEGRADED_OR_BLOCKED · ${blocked.length} 个）**: ${blocked.map((r) => `${r.name}(\`${r.id}\`: ${r.bestCandidate.loginOrWafReason ?? r.bestCandidate.errors[0] ?? '不可达'})`).join('、') || '无'}`,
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

  console.log('=== GlassNews R3.0 Global Public Source Read-Only Probe ===');
  console.log('Node:', process.version);
  console.log('Env proxy flags:', JSON.stringify(envProxyFlags));
  console.log(`Probing ${PLATFORMS.length} targets (${ROUND_COUNT} rounds each, timeout ${REQUEST_TIMEOUT_MS}ms)...`);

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
      kind: platform.kind,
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
    path.join(artifactsDir, 'r3-0-global-probe-report.json'),
    JSON.stringify({ generatedAt, nodeVersion: process.version, envProxyFlags, reports }, null, 2),
    'utf8',
  );
  await writeFile(path.join(artifactsDir, 'r3-0-global-probe-report.md'), markdown, 'utf8');

  console.log('');
  console.log(markdown);
}

main().catch((err) => {
  console.error('Probe failed:', err);
  process.exitCode = 1;
});
