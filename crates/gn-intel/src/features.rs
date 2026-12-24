//! Deterministic linguistic/IR clustering features (1:1 port of `src/core/clustering/features.ts`).

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;

/// Detect morning/evening briefings, roundups, and multi-event digests
/// (prevents single-event articles from getting sucked into digest blackholes).
#[must_use]
pub fn is_digest_or_roundup(title: &str, excerpt: &str) -> bool {
    static PATTERNS: OnceLock<Vec<Regex>> = OnceLock::new();
    static BRAND_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static EXCERPT_NUM_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static SENT_SPLIT_RE: OnceLock<Option<Regex>> = OnceLock::new();

    let clean = title.trim();
    if clean.is_empty() {
        return false;
    }

    let patterns = PATTERNS.get_or_init(|| {
        [
            r"(?i)\b(?:morning|evening|daily|weekly|weekend|midday|afternoon)\s+(?:news\s+)?(?:brief|briefing|digest|roundup|wrap|wrap-up|update|reads|newsletter|bulletin)\b",
            r"(?i)\b(?:news\s+)?(?:roundup|digest|briefing|recap|highlights|top\s+stories|what\s+to\s+know|things\s+to\s+know)\b",
            r"(?i)\b(?:\d+\s+things\s+to\s+know|this\s+week\s+in|week\s+in\s+review|daily\s+brief)\b",
            r"(?:早报|晚报|日报|周报|午报|晨报|夜报|新闻汇总|热点汇总|一周精选|每日精选|今日要闻|早间必读|晚间必读|热点盘点|一周盘点|全天回顾|限免\s*\d+\s*款|今日限免)",
            r"(?i)\.\s+And,\s+",
        ]
        .into_iter()
        .filter_map(|p| Regex::new(p).ok())
        .collect()
    });
    if patterns.iter().any(|re| re.is_match(clean)) {
        return true;
    }

    let segments: Vec<&str> = clean
        .split(['；', ';', '｜', '|'])
        .map(str::trim)
        .filter(|part| part.chars().count() >= 4)
        .collect();
    if segments.len() >= 3 {
        return true;
    }
    let brand_hit = BRAND_RE
        .get_or_init(|| {
            Regex::new(r"(?:早知道|速览|速递|简报|必读|要闻|盘点|汇总|一览|早点|夜读|周末版)").ok()
        })
        .as_ref()
        .is_some_and(|re| re.is_match(clean));
    if segments.len() >= 2 && brand_hit {
        return true;
    }

    // Multi-sentence stitched headline ("A happens. B happens. And, C happens").
    // Rust `regex` doesn't support lookahead, so split on `. ` / `。` / `；` / `; ` and check next char.
    if let Some(re) = SENT_SPLIT_RE
        .get_or_init(|| Regex::new(r"[.。；;]\s+").ok())
        .as_ref()
    {
        let mut long_parts = 0usize;
        for part in re.split(clean) {
            if part.trim().chars().count() > 10 {
                long_parts += 1;
            }
        }
        if long_parts >= 3 {
            return true;
        }
    }

    if !excerpt.is_empty() {
        let num_hit = EXCERPT_NUM_RE
            .get_or_init(|| {
                Regex::new(r"(?:^|\s)[1①][、.)]\s*.{6,}[2②][、.)]\s*.{6,}[3③][、.)]").ok()
            })
            .as_ref()
            .is_some_and(|re| re.is_match(excerpt));
        if num_hit {
            return true;
        }
    }
    false
}

fn en_abbrev_map() -> &'static HashMap<&'static str, &'static str> {
    static MAP: OnceLock<HashMap<&'static str, &'static str>> = OnceLock::new();
    MAP.get_or_init(|| {
        [
            ("pow", "prisoner"),
            ("pows", "prisoner"),
            ("prisoners", "prisoner"),
            ("uk", "british"),
            ("britain", "british"),
            ("u_k", "british"),
            ("us", "american"),
            ("usa", "american"),
            ("eu", "european"),
            ("un", "united_nations"),
            ("merger", "merge"),
            ("mergers", "merge"),
            ("merging", "merge"),
            ("merged", "merge"),
            ("acquired", "acquire"),
            ("acquiring", "acquire"),
            ("acquisition", "acquire"),
            ("acquisitions", "acquire"),
            ("ceo", "chief_executive"),
            ("cfo", "chief_financial"),
            ("cto", "chief_technology"),
            ("ev", "electric_vehicle"),
            ("evs", "electric_vehicle"),
            ("ai", "artificial_intelligence"),
            ("ipo", "public_offering"),
            ("fed", "federal_reserve"),
            ("boj", "bank_of_japan"),
            ("ecb", "european_central_bank"),
            ("boe", "bank_of_england"),
            ("gdp", "gross_domestic_product"),
            ("cpi", "inflation"),
        ]
        .into_iter()
        .collect()
    })
}

fn irregular_en_map() -> &'static HashMap<&'static str, &'static str> {
    static MAP: OnceLock<HashMap<&'static str, &'static str>> = OnceLock::new();
    MAP.get_or_init(|| {
        [
            ("won", "win"), ("beaten", "beat"), ("became", "become"), ("began", "begin"),
            ("begun", "begin"), ("bent", "bend"), ("bit", "bite"), ("bitten", "bite"),
            ("bled", "bleed"), ("blew", "blow"), ("blown", "blow"), ("broke", "break"),
            ("broken", "break"), ("brought", "bring"), ("built", "build"), ("bought", "buy"),
            ("caught", "catch"), ("chose", "choose"), ("chosen", "choose"), ("came", "come"),
            ("dealt", "deal"), ("drew", "draw"), ("drawn", "draw"), ("drank", "drink"),
            ("drunk", "drink"), ("drove", "drive"), ("driven", "drive"), ("ate", "eat"),
            ("eaten", "eat"), ("fed", "feed"), ("fought", "fight"), ("fled", "flee"),
            ("flew", "fly"), ("flown", "fly"), ("froze", "freeze"), ("frozen", "freeze"),
            ("got", "get"), ("gotten", "get"), ("gave", "give"), ("given", "give"),
            ("went", "go"), ("gone", "go"), ("grew", "grow"), ("grown", "grow"),
            ("hung", "hang"), ("heard", "hear"), ("hid", "hide"), ("hidden", "hide"),
            ("held", "hold"), ("kept", "keep"), ("knew", "know"), ("known", "know"),
            ("lent", "lend"), ("lost", "lose"), ("made", "make"), ("meant", "mean"),
            ("met", "meet"), ("paid", "pay"), ("quit", "quit"), ("rode", "ride"),
            ("ridden", "ride"), ("rang", "ring"), ("rung", "ring"), ("risen", "rise"),
            ("ran", "run"), ("said", "say"), ("seen", "see"), ("sought", "seek"),
            ("sold", "sell"), ("sent", "send"), ("shook", "shake"), ("shaken", "shake"),
            ("shone", "shine"), ("shot", "shoot"), ("shown", "show"), ("shut", "shut"),
            ("sang", "sing"), ("sung", "sing"), ("sank", "sink"), ("sunk", "sink"),
            ("sat", "sit"), ("slept", "sleep"), ("slid", "slide"), ("spoke", "speak"),
            ("spoken", "speak"), ("spent", "spend"), ("spun", "spin"), ("split", "split"),
            ("sprang", "spring"), ("stood", "stand"), ("stole", "steal"), ("stolen", "steal"),
            ("stuck", "stick"), ("struck", "strike"), ("swept", "sweep"), ("swam", "swim"),
            ("swum", "swim"), ("swung", "swing"), ("took", "take"), ("taken", "take"),
            ("taught", "teach"), ("tore", "tear"), ("torn", "tear"), ("told", "tell"),
            ("thought", "think"), ("threw", "throw"), ("thrown", "throw"),
            ("understood", "understand"), ("woke", "wake"), ("woken", "wake"),
            ("wore", "wear"), ("worn", "wear"), ("wove", "weave"), ("woven", "weave"),
            ("wept", "weep"), ("wrote", "write"), ("written", "write"),
        ]
        .into_iter()
        .collect()
    })
}

/// Deterministic English morphological, US/UK spelling, and abbreviation normalization.
#[must_use]
pub fn normalize_english_token(raw: &str) -> String {
    let mut token = raw
        .to_ascii_lowercase()
        .trim_matches(|c| c == '\'' || c == '’')
        .to_string();
    if token.len() < 2 {
        return token;
    }
    if let Some(stripped) = token.strip_suffix("'s").or_else(|| token.strip_suffix("’s")) {
        token = stripped.to_string();
    }
    if let Some(&mapped) = en_abbrev_map().get(token.as_str()) {
        return mapped.to_string();
    }
    if let Some(&mapped) = irregular_en_map().get(token.as_str()) {
        return mapped.to_string();
    }
    if token.bytes().any(|b| b.is_ascii_digit()) || token.contains('/') || token.contains('.') {
        return token;
    }

    if token.len() >= 9 && (token.ends_with("izations") || token.ends_with("isations")) {
        token.truncate(token.len() - 8);
    } else if token.len() >= 8 && (token.ends_with("ization") || token.ends_with("isation")) {
        token.truncate(token.len() - 7);
    } else if token.len() >= 7 && (token.ends_with("izes") || token.ends_with("ized")) {
        token.truncate(token.len() - 4);
    } else if token.len() >= 7 && token.ends_with("izing") {
        token.truncate(token.len() - 5);
    } else if token.len() >= 7 && token.ends_with("ize") {
        token.truncate(token.len() - 3);
    }

    if token.len() >= 6 && token.ends_with("ised") {
        token.truncate(token.len() - 4);
        token.push_str("ized");
    } else if token.len() >= 6 && token.ends_with("ising") {
        token.truncate(token.len() - 5);
        token.push_str("izing");
    } else if token.len() >= 5 && token.ends_with("ise") {
        token.truncate(token.len() - 3);
        token.push_str("ize");
    } else if token.len() >= 6 && token.ends_with("isation") {
        token.truncate(token.len() - 7);
        token.push_str("ization");
    } else if token.len() >= 5
        && token.ends_with("our")
        && !matches!(
            token.as_str(),
            "four" | "hour" | "pour" | "sour" | "tour" | "your"
        )
    {
        token.truncate(token.len() - 3);
        token.push_str("or");
    }

    if token.len() >= 6 && token.ends_with("ies") {
        token.truncate(token.len() - 3);
        token.push('y');
        return token;
    }
    if token.len() >= 7 && token.ends_with("ing") {
        token.truncate(token.len() - 3);
        return token;
    }
    if token.len() >= 6 && token.ends_with("ed") && !token.ends_with("eed") {
        token.truncate(token.len() - 2);
        return token;
    }
    if token.len() >= 5
        && (token.ends_with("ches")
            || token.ends_with("shes")
            || token.ends_with("sses")
            || token.ends_with("xes")
            || token.ends_with("zes"))
    {
        token.truncate(token.len() - 2);
        return token;
    }
    if token.len() >= 5
        && token.ends_with('s')
        && !token.ends_with("ss")
        && !token.ends_with("us")
        && !token.ends_with("is")
    {
        token.truncate(token.len() - 1);
        return token;
    }

    en_abbrev_map()
        .get(token.as_str())
        .map(|&s| s.to_string())
        .unwrap_or(token)
}

fn cap_stop_words() -> &'static HashSet<&'static str> {
    static SET: OnceLock<HashSet<&'static str>> = OnceLock::new();
    SET.get_or_init(|| {
        [
            "the", "a", "an", "in", "on", "at", "to", "for", "of", "by", "with", "from", "after",
            "before", "as", "and", "or", "but", "is", "are", "was", "were", "be", "will", "may",
            "can", "how", "why", "what", "when", "where", "who", "new", "top", "best", "live",
            "watch", "update", "breaking", "exclusive", "report", "reports", "says", "said",
            "over", "under", "into", "amid", "first", "monday", "tuesday", "wednesday", "thursday",
            "friday", "saturday", "sunday", "january", "february", "march", "april", "may", "june",
            "july", "august", "september", "october", "november", "december", "bring", "brings",
            "attempt", "attempts", "play", "plays", "win", "wins", "won", "score", "scores",
            "hold", "held", "punish", "punishes", "cost", "costs", "extend", "extends", "defeat",
            "defeats", "beat", "beats", "die", "dies", "died", "dead", "tell", "tells", "reveal",
            "reveals", "show", "shows", "get", "gets", "make", "makes", "take", "takes", "give",
            "gives", "set", "sets", "call", "calls", "ask", "asks", "urge", "urges", "warn",
            "warns", "face", "faces", "join", "joins", "leave", "leaves", "return", "returns",
            "open", "opens", "close", "closes", "cut", "cuts", "raise", "raises", "buy", "buys",
            "sell", "sells", "plan", "plans", "seek", "seeks", "hit", "hits", "lead", "leads",
            "rise", "rises", "fall", "falls", "drop", "drops", "gain", "gains", "launch",
            "launches", "unveil", "unveils",
        ]
        .into_iter()
        .collect()
    })
}

/// Extract quoted works/projects, capitalized proper-noun phrases (`np:` / `p:`),
/// and Chinese 2-6 character runs (`zh:`) from raw headline text.
#[must_use]
pub fn extract_headline_salient_tokens(raw_title: &str) -> HashSet<String> {
    static QUOTED_RES: OnceLock<Vec<Regex>> = OnceLock::new();
    static PROPER_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static ALLCAPS_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static TWO_CAPS_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static CJK_RUN_RE: OnceLock<Option<Regex>> = OnceLock::new();

    let mut salient = HashSet::new();
    let trimmed = raw_title.trim();
    if trimmed.is_empty() {
        return salient;
    }

    let quoted_res = QUOTED_RES.get_or_init(|| {
        [
            r"《([^》]{2,32})》",
            r"「([^」]{2,32})」",
            r"“([^”]{2,32})”",
            r#""([^"]{2,36})""#,
        ]
        .into_iter()
        .filter_map(|p| Regex::new(p).ok())
        .collect()
    });
    for re in quoted_res {
        for caps in re.captures_iter(trimmed) {
            if let Some(m) = caps.get(1) {
                let inner = m.as_str().trim().to_lowercase();
                if inner.chars().count() >= 2 {
                    salient.insert(format!("q:{inner}"));
                }
            }
        }
    }

    let proper_re = PROPER_RE
        .get_or_init(|| Regex::new(r"^(?:[A-Z][a-zA-Z0-9'-]+|[A-Z]{2,6})$").ok())
        .as_ref();
    let allcaps_re = ALLCAPS_RE
        .get_or_init(|| Regex::new(r"^[A-Z]{2,}$").ok())
        .as_ref();
    let two_caps_re = TWO_CAPS_RE
        .get_or_init(|| Regex::new(r"[A-Z].*[A-Z]").ok())
        .as_ref();

    let mut phrase_buf: Vec<(String, bool)> = Vec::new();
    let flush = |buf: &mut Vec<(String, bool)>, out: &mut HashSet<String>| {
        if buf.len() >= 2 && buf.len() <= 3 {
            let joined = buf
                .iter()
                .map(|(n, _)| n.as_str())
                .collect::<Vec<_>>()
                .join(" ");
            out.insert(format!("np:{joined}"));
        } else {
            for (norm, eligible) in buf.iter() {
                if *eligible {
                    out.insert(format!("p:{norm}"));
                }
            }
        }
        buf.clear();
    };

    let stops = cap_stop_words();
    for (i, word) in trimmed.split_whitespace().enumerate() {
        let clean = word
            .trim_start_matches(|c: char| !c.is_ascii_alphanumeric())
            .trim_end_matches(|c: char| !(c.is_ascii_alphanumeric() || c == '\'' || c == '-'));
        if clean.is_empty() {
            flush(&mut phrase_buf, &mut salient);
            continue;
        }
        let lower = clean.to_ascii_lowercase();
        let is_proper = proper_re.is_some_and(|re| re.is_match(clean));
        if is_proper && !stops.contains(lower.as_str()) {
            let norm = normalize_english_token(clean);
            let eligible = i > 0
                || allcaps_re.is_some_and(|re| re.is_match(clean))
                || two_caps_re.is_some_and(|re| re.is_match(clean));
            phrase_buf.push((norm, eligible));
        } else {
            flush(&mut phrase_buf, &mut salient);
        }
    }
    flush(&mut phrase_buf, &mut salient);

    if let Some(re) = CJK_RUN_RE
        .get_or_init(|| Regex::new(r"[\u{4e00}-\u{9fff}]{2,}").ok())
        .as_ref()
    {
        for m in re.find_iter(trimmed) {
            let len = m.as_str().chars().count();
            if (2..=6).contains(&len) {
                salient.insert(format!("zh:{}", m.as_str()));
            }
        }
    }
    salient
}

#[derive(Debug, Clone, Copy)]
pub struct SalientOverlap {
    pub shared: usize,
    pub jaccard: f64,
    pub overlap_coeff: f64,
}

fn salient_token_weight(token: &str) -> usize {
    if token.starts_with("np:") { 2 } else { 1 }
}

#[must_use]
pub fn compute_salient_overlap(left: &HashSet<String>, right: &HashSet<String>) -> SalientOverlap {
    if left.is_empty() || right.is_empty() {
        return SalientOverlap {
            shared: 0,
            jaccard: 0.0,
            overlap_coeff: 0.0,
        };
    }
    let left_w: usize = left.iter().map(|t| salient_token_weight(t)).sum();
    let right_w: usize = right.iter().map(|t| salient_token_weight(t)).sum();
    let shared: usize = left
        .iter()
        .filter(|t| right.contains(*t))
        .map(|t| salient_token_weight(t))
        .sum();
    if shared == 0 {
        return SalientOverlap {
            shared: 0,
            jaccard: 0.0,
            overlap_coeff: 0.0,
        };
    }
    let union = left_w + right_w - shared;
    let min_size = left_w.min(right_w);
    SalientOverlap {
        shared,
        jaccard: shared as f64 / union as f64,
        overlap_coeff: shared as f64 / min_size as f64,
    }
}

fn event_frame_rules() -> &'static [(&'static str, Regex)] {
    static RULES: OnceLock<Vec<(&'static str, Regex)>> = OnceLock::new();
    RULES.get_or_init(|| {
        [
            ("stock-rating", r"(?i)\b(?:stock\s+price|share\s+price|price\s+target|analyst\s+rating|buy\s+rating|sell\s+rating|valuation|market\s+cap|earnings\s+call|dividend)\b|股价|目标价|评级|市值|估值|涨停|跌停"),
            ("scandal-diplomacy", r"(?i)\b(?:scandal|misconduct|diplomatic|phone\s+call|spoke\s+with|summit|ambassador|sanction)\b|丑闻|外交通话|通电话|会晤|大使"),
            ("prisoner-swap", r"(?i)\b(?:prisoner\s+swap|prisoner\s+exchange|pow\s+exchange|hostage\s+release|hostage\s+deal)\b|战俘交换|换俘|人质释放"),
            ("resignation-talks", r"(?i)\b(?:resigns?|resignation|steps?\s+down|ceasefire\s+talks|peace\s+talks)\b|辞职|下台|停火谈判|和平谈判"),
            ("game-review", r"(?i)\b(?:review|retrospective|impressions|hands-on|walkthrough|guide|tier\s+list)\b|评测|回顾|上手体验|攻略"),
            ("sale-promo", r"(?i)\b(?:discount|on\s+sale|deals?|%\s*off|free\s+to\s+keep|giveaway|bundle|promo)\b|打折|促销|限免|特惠|史低|优惠"),
            ("esports-match", r"(?i)\b(?:esports|tournament|grand\s+finals|playoffs|worlds|major|match\s+result|defeats|beats)\b|电竞|锦标赛|总决赛|战队|击败"),
            ("corp-ma", r"(?i)\b(?:acquires?|acquisition|merger|buyout|takeover|sec\s+filing)\b|并购|收购|合并案"),
        ]
        .into_iter()
        .filter_map(|(id, pat)| Regex::new(pat).ok().map(|re| (id, re)))
        .collect()
    })
}

const MUTUALLY_EXCLUSIVE_FRAMES: &[(&str, &str)] = &[
    ("stock-rating", "scandal-diplomacy"),
    ("prisoner-swap", "resignation-talks"),
    ("game-review", "sale-promo"),
    ("esports-match", "corp-ma"),
];

#[must_use]
pub fn has_contradictory_event_frame(left_headline: &str, right_headline: &str) -> bool {
    let rules = event_frame_rules();
    let left: HashSet<&str> = rules
        .iter()
        .filter(|(_, re)| re.is_match(left_headline))
        .map(|(id, _)| *id)
        .collect();
    let right: HashSet<&str> = rules
        .iter()
        .filter(|(_, re)| re.is_match(right_headline))
        .map(|(id, _)| *id)
        .collect();
    if left.is_empty() || right.is_empty() {
        return false;
    }
    if left.iter().any(|f| right.contains(f)) {
        return false;
    }
    MUTUALLY_EXCLUSIVE_FRAMES
        .iter()
        .any(|(a, b)| (left.contains(a) && right.contains(b)) || (left.contains(b) && right.contains(a)))
}

fn common_news_terms() -> &'static HashSet<&'static str> {
    static SET: OnceLock<HashSet<&'static str>> = OnceLock::new();
    SET.get_or_init(|| {
        [
            "year", "years", "week", "weeks", "month", "months", "day", "days", "time", "times",
            "today", "yesterday", "tomorrow", "recent", "recently", "latest", "earlier", "later",
            "first", "second", "third", "last", "next", "past", "future", "many", "some", "more",
            "most", "other", "others", "several", "various", "including", "according",
            "reportedly", "expected", "likely", "possible", "still", "even", "back", "way", "ways",
            "part", "parts", "number", "numbers", "group", "groups", "member", "members", "leader",
            "leaders", "people", "person", "official", "officials", "company", "companies",
            "country", "countries", "city", "cities", "state", "states", "government", "million",
            "billion", "percent", "deal", "deals", "plan", "plans", "report", "reports", "news",
            "said", "says", "told", "made", "make", "makes", "take", "takes", "took", "give",
            "gives", "gave", "come", "comes", "came", "going", "went", "know", "think", "want",
            "need", "needs", "use", "uses", "used", "work", "works", "help", "helps", "start",
            "starts", "started", "end", "ends", "ended", "show", "shows", "showed", "called",
            "named", "set", "sets", "put", "puts", "keep", "keeps",
        ]
        .into_iter()
        .collect()
    })
}

/// Static news term-rarity prior (IR prior independent of candidate pool size).
#[must_use]
pub fn static_news_term_weight(token: &str) -> f64 {
    if token.is_empty() {
        return 1.0;
    }
    if token.starts_with("ent:") || token.starts_with("act:") {
        return 1.25;
    }
    if token.bytes().any(|b| b.is_ascii_digit()) {
        return 1.15;
    }
    if common_news_terms().contains(token) {
        return 0.55;
    }
    let char_len = token.chars().count();
    if char_len >= 10 {
        return 1.12;
    }
    if char_len <= 3 {
        return 0.9;
    }
    1.0
}

fn action_family_rules() -> &'static [(&'static str, Regex)] {
    static RULES: OnceLock<Vec<(&'static str, Regex)>> = OnceLock::new();
    RULES.get_or_init(|| {
        [
            ("finalize-rule", r"(?i)\b(?:finali[sz](?:e|es|ed|ing|ation)|final\s+rules?|issue[sd]?\s+(?:the\s+)?final\s+rules?|rules?\s+(?:finali[sz]ed|issued|approved|moderni[sz]ed))\b|(?:最终规则|定稿规则|正式规则|敲定规则|规则落地)"),
            ("approve", r"(?i)\b(?:approv(?:e|es|ed|al)|greenlights?|greenlit|clears?|cleared)\b|(?:批准|获批|核准|放行)"),
            ("reject", r"(?i)\b(?:reject(?:s|ed|ion)?|den(?:y|ies|ied)|blocks?|blocked|veto(?:es|ed)?|turns?\s+down)\b|(?:否决|驳回|拒绝|叫停)"),
            ("acquire", r"(?i)\b(?:acquir(?:e|es|ed|ing)|acquisitions?|merg(?:e|es|ed|er)|buyouts?|takeovers?)\b|(?:收购|并购|合并|买断)"),
            ("launch", r"(?i)\b(?:launch(?:es|ed|ing)?|unveil(?:s|ed)?|introduc(?:e|es|ed|ing)|debut(?:s|ed)?|rolls?\s+out)\b|(?:发布|推出|上线|首发|亮相)"),
            ("release", r"(?i)\b(?:releas(?:e|es|ed|ing)|ships?\s+(?:a|the|new))\b|(?:发售|上市|开售)"),
            ("defeat", r"(?i)\b(?:defeat(?:s|ed)?|beat(?:s|en)?|loss\s+to|lose\s+to|lost\s+to|beaten\s+by|held\s+by|draw(?:s|n)?|punish(?:es|ed)?)\b|(?:击败|战胜|负于|不敌|战平|逼平)"),
            ("die", r"(?i)\b(?:dies?|died|death|dead|passes?\s+away|passed\s+away|obituary)\b|(?:去世|逝世|离世|身亡|讣告)"),
            ("win-award", r"(?i)\b(?:wins?|won|crowned|named|awarded|honou?red|scoops?|takes?\s+home)\b|(?:获得|荣获|当选|夺得|加冕|获奖)"),
            ("sue", r"(?i)\b(?:sue[sd]?|suing|lawsuit|legal\s+action)\b|(?:起诉|诉讼|控告)"),
            ("resign", r"(?i)\b(?:resign(?:s|ed|ation)?|steps?\s+down|stepped\s+down|quits?|leaves?\s+role)\b|(?:辞职|卸任|下台|离任)"),
            ("appoint", r"(?i)\b(?:appoint(?:s|ed|ment)?|names?\s+(?:as|to)|hires?|hired)\b|(?:任命|提名|聘请)"),
            ("transfer", r"(?i)\b(?:transfers?|transferring|signing|joins?|joined)\b|(?:转会|加盟|签约)"),
            ("rescue", r"(?i)\b(?:rescu(?:e|es|ed|ing|ers?)|search\s+and\s+rescue|survivors?)\b|(?:救援|搜救|幸存者)"),
            ("quake", r"(?i)\b(?:earthquakes?|quakes?|tremors?|magnitude)\b|(?:地震|震级|余震)"),
            ("ban", r"(?i)\b(?:bans?|banned|banning|prohibit(?:s|ed)?|restrict(?:s|ed|ion)?)\b|(?:禁令|禁止|封禁|限制)"),
            ("investigate", r"(?i)\b(?:probe[sd]?|investigat(?:e|es|ed|ion|ing)|inquiry|inquiries)\b|(?:调查|审查|问询)"),
            ("recall", r"(?i)\b(?:recall(?:s|ed|ing)?)\b|(?:召回)"),
            ("layoff", r"(?i)\b(?:layoffs?|lays?\s+off|job\s+cuts?|cuts?\s+jobs?|redundanc(?:y|ies))\b|(?:裁员|岗位削减)"),
            ("delay", r"(?i)\b(?:delay(?:s|ed|ing)?|postpon(?:e|es|ed|ing)|pushes?\s+back|pushed\s+back)\b|(?:推迟|延期|延后)"),
            ("partner", r"(?i)\b(?:partners?\s+with|partnership|teams?\s+up|tie-?up)\b|(?:合作|联手|达成合作)"),
        ]
        .into_iter()
        .filter_map(|(id, pat)| Regex::new(pat).ok().map(|re| (id, re)))
        .collect()
    })
}

#[must_use]
pub fn is_corroborating_action_family(id: &str) -> bool {
    matches!(
        id,
        "finalize-rule"
            | "reject"
            | "acquire"
            | "die"
            | "sue"
            | "resign"
            | "appoint"
            | "transfer"
            | "rescue"
            | "quake"
            | "ban"
            | "investigate"
            | "recall"
            | "layoff"
            | "delay"
            | "partner"
    )
}

#[must_use]
pub fn extract_event_action_families(text: &str) -> HashSet<&'static str> {
    let mut families = HashSet::new();
    if text.is_empty() {
        return families;
    }
    for (id, re) in action_family_rules() {
        if re.is_match(text) {
            families.insert(*id);
        }
    }
    families
}

#[derive(Debug, Clone, Copy)]
pub struct SportGender {
    pub womens: bool,
    pub mens: bool,
}

#[must_use]
pub fn detect_sport_gender(text: &str) -> SportGender {
    static WOMENS_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static MENS_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let womens = WOMENS_RE
        .get_or_init(|| {
            Regex::new(r"(?i)women['’]s\s+(?:super league|football|soccer|team|national team|singles|doubles|title|game|match)|\bwsl\b|女足|女子足球|女子单打|女子双打|女单|女双").ok()
        })
        .as_ref()
        .is_some_and(|re| re.is_match(text));
    let mens = MENS_RE
        .get_or_init(|| {
            Regex::new(r"(?i)\bpremier league\b|\bchampions league\b|\bla liga\b|\bserie a\b|\bbundesliga\b|\bligue 1\b|men['’]s\s+(?:football|soccer|team|national team|singles|doubles|title|game|match)|男足|男子足球|男子单打|男子双打|男单|男双").ok()
        })
        .as_ref()
        .is_some_and(|re| re.is_match(text));
    SportGender { womens, mens }
}

#[must_use]
pub fn has_gender_competition_mismatch(left: SportGender, right: SportGender) -> bool {
    left.womens != right.womens
}

#[must_use]
pub fn time_span_decay_factor(distance_ms: f64, window_ms: f64, max_penalty: f64) -> f64 {
    if !distance_ms.is_finite() || distance_ms <= 0.0 || !window_ms.is_finite() || window_ms <= 0.0
    {
        return 1.0;
    }
    let ratio = (distance_ms / window_ms).clamp(0.0, 1.0);
    1.0 - max_penalty.clamp(0.0, 1.0) * ratio
}

#[derive(Debug, Clone, Copy)]
pub struct GeneralizationPenaltyInput {
    pub entities: usize,
    pub notable: usize,
    pub strong_facets: usize,
    pub models: usize,
    pub dates: usize,
    pub actions: usize,
    pub salient_shared: usize,
    pub lexical: f64,
}

#[must_use]
pub fn generalization_penalty_factor(input: GeneralizationPenaltyInput) -> f64 {
    if input.entities >= 1
        && input.notable == 0
        && input.strong_facets == 0
        && input.models == 0
        && input.dates == 0
        && input.actions == 0
        && input.salient_shared < 2
        && input.lexical < 0.4
    {
        0.6
    } else {
        1.0
    }
}
