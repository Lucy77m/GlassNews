//! Core Zero-AI deterministic topic clustering engine:
//! - Exact 1:1 port of `src/core/clustering/scoring.ts`, `candidate-index.ts`, and `category-and-heat.ts`
//! - Bilingual entity/facet/version/event-number extraction
//! - Anti-digest blackhole, anti-chain-bridging cohesion check, and time-span decay
//! - Inverted-index `CandidateIndex` with normalized IDF and rare-posting + ranked top-32 pool

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::features::{
    compute_salient_overlap, detect_sport_gender, extract_event_action_families,
    extract_headline_salient_tokens, generalization_penalty_factor, has_contradictory_event_frame,
    has_gender_competition_mismatch, is_corroborating_action_family, is_digest_or_roundup,
    normalize_english_token, static_news_term_weight, time_span_decay_factor,
    GeneralizationPenaltyInput, SportGender,
};
use crate::ontology::{
    en_stop_words, entity_matchers, facet_matchers, normalize_clustering_text, zh_stop_bigrams,
};
use crate::provenance::canonicalize_url;
use crate::xlingual::{
    compare_languages, detect_dominant_language, extract_entity_keys, ScriptLanguage,
    XlingualInput, XlingualOutcome,
};

pub const CLUSTER_WINDOW_MS: i64 = 48 * 60 * 60 * 1000;
pub const DEFAULT_SIMILARITY_THRESHOLD: f64 = 0.24;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TopicCategoryKind {
    Hot,
    Ai,
    Tech,
    Finance,
    Society,
    Sports,
    Culture,
}

impl TopicCategoryKind {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Hot => "hot",
            Self::Ai => "ai",
            Self::Tech => "tech",
            Self::Finance => "finance",
            Self::Society => "society",
            Self::Sports => "sports",
            Self::Culture => "culture",
        }
    }

    #[must_use]
    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "ai" => Self::Ai,
            "tech" => Self::Tech,
            "finance" => Self::Finance,
            "society" => Self::Society,
            "sports" => Self::Sports,
            "culture" => Self::Culture,
            _ => Self::Hot,
        }
    }
}

fn high_signal_terms() -> &'static HashSet<&'static str> {
    static SET: OnceLock<HashSet<&'static str>> = OnceLock::new();
    SET.get_or_init(|| {
        [
            "openai", "deepseek", "anthropic", "claude", "gpt", "gemini", "nvidia", "blackwell",
            "apple", "tesla", "microsoft", "google", "meta", "amazon", "huawei", "xiaomi",
            "bytedance", "alibaba", "tencent", "baidu", "qwen", "llama", "sora", "英伟达", "苹果",
            "特斯拉", "微软", "谷歌", "华为", "小米", "字节", "阿里", "腾讯", "百度", "比亚迪",
            "宁德时代", "大模型", "人工智能", "开源", "芯片", "算力", "机器人", "自动驾驶",
            "美联储", "央行", "降息", "关税", "a股", "港股", "美股", "黄金", "原油", "g20",
        ]
        .into_iter()
        .collect()
    })
}

const CJK_SIGNAL_TERMS: &[&str] = &[
    "英伟达", "苹果", "特斯拉", "微软", "谷歌", "华为", "小米", "字节", "阿里", "腾讯", "百度",
    "比亚迪", "宁德时代", "大模型", "人工智能", "开源", "芯片", "算力", "机器人", "自动驾驶",
    "美联储", "央行", "降息", "关税", "a股", "港股", "美股", "黄金", "原油",
];

pub const GENERIC_ENTITIES: &[&str] = &[
    "china", "us", "apple", "tesla", "trump", "google", "microsoft", "amazon", "meta", "nvidia",
    "openai", "anthropic", "japan", "uk", "france",
];

const GENERIC_FACETS: &[&str] = &[
    "formal-announcement",
    "launch",
    "milestone",
    "contract",
    "energy",
];

const CONSOLE_ENTITIES: &[&str] = &["nintendo", "playstation 5", "switch 2"];
const GAME_TITLES: &[&str] = &[
    "mario-kart-world",
    "zelda",
    "pokemon",
    "warcraft",
    "minecraft",
    "gta",
    "black myth",
];

#[must_use]
pub fn is_generic_entity(id: &str) -> bool {
    GENERIC_ENTITIES.contains(&id)
}

fn category_rules() -> &'static [(TopicCategoryKind, Regex, usize)] {
    static RULES: OnceLock<Vec<(TopicCategoryKind, Regex, usize)>> = OnceLock::new();
    RULES.get_or_init(|| {
        [
            (
                TopicCategoryKind::Ai,
                r"(?i)\b(?:ai|aigc|agi|llm|llms|gpt|claude|deepseek|openai|anthropic|gemini|grok|kimi|qwen|xai|deepmind|huggingface|hugging face|alphafold|alphaproof|sora|llama|ollama|vllm|mistral|midjourney|agentic|ai agent|ai agents)\b|(?:人工智能|大模型|深度求索|月之暗面|通义千问|智谱|智能体|具身智能|推理模型|生成式ai|aigc)",
                2usize,
            ),
            (
                TopicCategoryKind::Tech,
                r"(?i)\b(?:nvidia|gpu|semiconductor|chip|chips|quantum|robotics|autonomy|autonomous|software|developer|programming|rust|python|typescript|linux|github|open-source|open source|ios|android|cloud|cybersecurity|breach)\b|(?:英伟达|开源|芯片|半导体|算力|编程|代码|开发者|软件|鸿蒙|苹果|华为|小米|科技|数码|量子|机器人|自动驾驶|储能|电池|新能源车)",
                2,
            ),
            (
                TopicCategoryKind::Finance,
                r"(?i)\b(?:fed|federal reserve|tariff|tariffs|inflation|cpi|gdp|wall street|nasdaq|stocks|stock|shares|earnings|revenue|profit|market|markets|economy|economic|ipo|merger|acquisition|bank|banks|treasury|rate cut|rate hike|oil|tankers|crude|gold|bitcoin|crypto|recession|supply chain)\b|(?:a股|港股|美股|股市|股价|财报|营收|利润|市值|融资|并购|基金|债券|汇率|人民币|美元|黄金|原油|美联储|央行|降息|加息|利率|关税|通胀|期货|涨停|跌停|电报|财经|金融|经济|供应链|出货)",
                2,
            ),
            (
                TopicCategoryKind::Society,
                r"(?i)\b(?:election|senate|congress|parliament|government|court|lawsuit|antitrust|policy|regulation|climate|outbreak|disease|health|education|university|strike|earthquake|blast|police|privacy|ceasefire|treaty|nato)\b|(?:政策|法规|条例|国务院|部委|医保|社保|养老|教育|高校|高考|就业|裁员|房价|楼市|交通|地铁|高铁|天气|台风|地震|案件|警方|法院|通报|整治|治理|合规|隐私|民生|医院|食品安全)",
                2,
            ),
            (
                TopicCategoryKind::Sports,
                r"(?i)\b(?:nba|nfl|mlb|nhl|fifa|uefa|premier league|champions league|wtt|f1|ufc|olympics|tennis|football|soccer|basketball)\b|乒乓球|羽毛球|篮球|足球|网球|英超|欧冠|世乒赛|奥运会|夺冠|决赛|季后赛|锦标赛|国足|孙颖莎|王楚钦|世界杯",
                4,
            ),
            (
                TopicCategoryKind::Culture,
                r"(?i)\b(?:pitchfork|tmz|ye|kanye|hip[ -]?hop|rap|rapper|grammy|oscar|hollywood|celebrity|billboard|anime|manga|movie|film|box office|tv|series|actor|actress|music|album|concert|game|gaming|nintendo|switch|playstation|steam|book|novel|streaming|netflix|youtube|creator|podcast|festival)\b|(?:电影|票房|电视剧|综艺|演唱会|音乐|歌手|明星|演员|游戏|电竞|说唱|嘻哈|乐队|专辑|番剧|漫展|二次元|动漫|小说|摄影|创作者|版权|短剧|文旅)",
                2,
            ),
        ]
        .into_iter()
        .filter_map(|(c, pat, w)| Regex::new(pat).ok().map(|re| (c, re, w)))
        .collect()
    })
}

#[must_use]
pub fn infer_normalized_category(text: &str, fallback: TopicCategoryKind) -> TopicCategoryKind {
    if text.contains("超级碗") || text.contains("super bowl") {
        return TopicCategoryKind::Sports;
    }
    if text.contains("奥斯卡") {
        return TopicCategoryKind::Culture;
    }
    if text.contains("航天局")
        || text.contains("太空望远镜")
        || text.contains("阿耳忒弥斯")
        || text.contains("osiris-rex")
    {
        return TopicCategoryKind::Tech;
    }
    if (text.contains("财报")
        || text.contains("quarterly earnings")
        || text.contains("quarter results"))
        && !(text.contains("体育")
            || text.contains("电影")
            || text.contains("票房")
            || text.contains("nba")
            || text.contains("nfl")
            || text.contains("box office"))
    {
        return TopicCategoryKind::Finance;
    }

    let mut scores = [0usize; 7];
    let idx = |c: TopicCategoryKind| -> usize {
        match c {
            TopicCategoryKind::Ai => 0,
            TopicCategoryKind::Hot => 1,
            TopicCategoryKind::Tech => 2,
            TopicCategoryKind::Finance => 3,
            TopicCategoryKind::Society => 4,
            TopicCategoryKind::Sports => 5,
            TopicCategoryKind::Culture => 6,
        }
    };
    for (cat, re, weight) in category_rules() {
        let count = re.find_iter(text).count();
        if count > 0 {
            scores[idx(*cat)] += count * weight;
        }
    }
    if fallback != TopicCategoryKind::Hot {
        scores[idx(fallback)] += 3;
    }

    let mut best_cat = fallback;
    let mut best_score = 0usize;
    for cat in [
        TopicCategoryKind::Ai,
        TopicCategoryKind::Tech,
        TopicCategoryKind::Finance,
        TopicCategoryKind::Society,
        TopicCategoryKind::Sports,
        TopicCategoryKind::Culture,
    ] {
        let sc = scores[idx(cat)];
        if sc > best_score {
            best_score = sc;
            best_cat = cat;
        }
    }

    if fallback != TopicCategoryKind::Hot
        && fallback != TopicCategoryKind::Ai
        && best_cat == TopicCategoryKind::Ai
        && scores[idx(TopicCategoryKind::Ai)] <= scores[idx(fallback)] + 2
    {
        return fallback;
    }
    if best_score >= 2 {
        return best_cat;
    }
    fallback
}

#[must_use]
pub fn infer_topic_category(text: &str, fallback: TopicCategoryKind) -> TopicCategoryKind {
    infer_normalized_category(&normalize_clustering_text(text), fallback)
}

#[must_use]
pub fn extract_canonical_urls(primary_url: Option<&str>, text: &str) -> HashSet<String> {
    static URL_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let mut urls = HashSet::new();
    if let Some(u) = primary_url {
        if let Some(c) = canonicalize_url(u) {
            urls.insert(c);
        }
    }
    if let Some(re) = URL_RE
        .get_or_init(|| Regex::new(r#"(?i)https?://[^\s"'<>)\]]+"#).ok())
        .as_ref()
    {
        for m in re.find_iter(text) {
            if let Some(c) = canonicalize_url(m.as_str()) {
                urls.insert(c);
            }
        }
    }
    urls
}

fn is_predominantly_cjk(text: &str) -> bool {
    let mut cjk = 0usize;
    let mut latin = 0usize;
    for ch in text.chars() {
        let u = ch as u32;
        if (0x3400..=0x9fff).contains(&u) {
            cjk += 1;
        } else if ch.is_ascii_alphabetic() {
            latin += 1;
        }
    }
    cjk > 0 && (cjk as f64) >= (latin as f64 * 0.2).max(4.0)
}

fn is_specific_model_or_repo_token(token: &str) -> bool {
    static YEAR_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static REPO_RE: OnceLock<Option<Regex>> = OnceLock::new();
    if token.len() < 2 {
        return false;
    }
    if YEAR_RE
        .get_or_init(|| Regex::new(r"^20\d{2}$").ok())
        .as_ref()
        .is_some_and(|re| re.is_match(token))
    {
        return false;
    }
    if en_stop_words().contains(token) {
        return false;
    }
    let has_alpha = token.bytes().any(|b| b.is_ascii_lowercase());
    let has_digit = token.bytes().any(|b| b.is_ascii_digit());
    let is_repo = REPO_RE
        .get_or_init(|| Regex::new(r"^[a-z][\w-]+/[a-z][\w-]+$").ok())
        .as_ref()
        .is_some_and(|re| re.is_match(token));
    has_alpha && (has_digit || is_repo)
}

fn version_pattern() -> Option<&'static Regex> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    // Avoid lookahead: match version followed by non-word or end or `-`.
    RE.get_or_init(|| {
        Regex::new(
            r"\b(gpt|iphone|pixel|claude(?:\s+(?:opus|sonnet|haiku))?|gemini|deepseek(?:\s+v)?|llama|qwen|grok|glm|switch|playstation)[\s-]*(\d+(?:\.\d+){0,2}[a-z]?)(?:\b|-)",
        )
        .ok()
    })
    .as_ref()
}

fn extract_normalized_event_numbers(text: &str) -> HashSet<String> {
    static RE_DATE: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_MAG1: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_MAG2: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_PEOPLE: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_EUR1: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_EUR2: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_AMT: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_VNUM: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_YEAR: OnceLock<Option<Regex>> = OnceLock::new();

    let normalized = match RE_DATE
        .get_or_init(|| Regex::new(r"\b(?:19|20)\d{2}[-/]\d{1,2}[-/]\d{1,2}\b|\d{1,2}月\d{1,2}日").ok())
        .as_ref()
    {
        Some(re) => re.replace_all(text, " ").into_owned(),
        None => text.to_string(),
    };
    let year_re = RE_YEAR
        .get_or_init(|| Regex::new(r"^(?:19|20)\d{2}$").ok())
        .as_ref();
    let mut values = HashSet::new();

    let push_num = |unit: &str, raw: &str, set: &mut HashSet<String>| {
        if unit != "magnitude" && year_re.is_some_and(|re| re.is_match(raw)) {
            return;
        }
        if let Ok(v) = raw.parse::<f64>() {
            if (v - v.trunc()).abs() < 1e-9 {
                set.insert(format!("{unit}:{}", v as i64));
            } else {
                set.insert(format!("{unit}:{v}"));
            }
        }
    };

    if let Some(re) = RE_MAG1
        .get_or_init(|| Regex::new(r"(?:magnitude\s*[- ]?|震级\s*)?(\d\.\d)\s*(?:级|magnitude\b)").ok())
        .as_ref()
    {
        for caps in re.captures_iter(&normalized) {
            push_num("magnitude", &caps[1], &mut values);
        }
    }
    if let Some(re) = RE_MAG2
        .get_or_init(|| Regex::new(r"magnitude\s*[- ]?(\d\.\d)").ok())
        .as_ref()
    {
        for caps in re.captures_iter(&normalized) {
            push_num("magnitude", &caps[1], &mut values);
        }
    }
    if let Some(re) = RE_PEOPLE
        .get_or_init(|| Regex::new(r"\b(\d{2,6})\s*(?:人|people\b|dead\b|killed\b|injured\b)").ok())
        .as_ref()
    {
        for caps in re.captures_iter(&normalized) {
            push_num("people", &caps[1], &mut values);
        }
    }
    if let Some(re) = RE_EUR1
        .get_or_init(|| Regex::new(r"\b(\d+(?:\.\d+)?)\s*(?:欧元|euros?\b|eur\b)").ok())
        .as_ref()
    {
        for caps in re.captures_iter(&normalized) {
            push_num("eur", &caps[1], &mut values);
        }
    }
    if let Some(re) = RE_EUR2
        .get_or_init(|| Regex::new(r"€\s*(\d+(?:\.\d+)?)").ok())
        .as_ref()
    {
        for caps in re.captures_iter(&normalized) {
            push_num("eur", &caps[1], &mut values);
        }
    }
    if let Some(re) = RE_AMT
        .get_or_init(|| Regex::new(r"\b(\d+(?:\.\d+)?)\s*(?:bn\b|billion\b|亿|万)").ok())
        .as_ref()
    {
        for caps in re.captures_iter(&normalized) {
            push_num("amount", &caps[1], &mut values);
        }
    }
    if let Some(re) = version_pattern() {
        for caps in re.captures_iter(&normalized) {
            let fam = caps[1].split_whitespace().collect::<Vec<_>>().join("-");
            values.insert(format!("model:{fam}-{}", &caps[2]));
        }
    }
    if let Some(re) = RE_VNUM
        .get_or_init(|| Regex::new(r"\bv\d+(?:\.\d+)+(?:-[a-z0-9]+)*\b").ok())
        .as_ref()
    {
        for m in re.find_iter(&normalized) {
            values.insert(format!("version:{}", m.as_str()));
        }
    }
    values
}

#[derive(Debug, Clone)]
pub struct BilingualConcepts {
    pub entities: HashSet<&'static str>,
    pub facets: HashSet<&'static str>,
    pub specific_tokens: HashSet<String>,
}

fn extract_bilingual_concepts(text: &str) -> BilingualConcepts {
    static TOK_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let mut entities = HashSet::new();
    let mut facets = HashSet::new();
    let mut specific_tokens = HashSet::new();

    for m in entity_matchers() {
        if m.pattern.is_match(text) {
            entities.insert(m.id);
        }
    }
    for m in facet_matchers() {
        if m.pattern.is_match(text) {
            facets.insert(m.id);
        }
    }
    if let Some(re) = TOK_RE
        .get_or_init(|| Regex::new(r"[a-z0-9][a-z0-9._/-]+").ok())
        .as_ref()
    {
        let lower = text.to_lowercase();
        for m in re.find_iter(&lower) {
            let tok = m.as_str();
            if is_specific_model_or_repo_token(tok) {
                specific_tokens.insert(tok.to_string());
            }
        }
    }
    BilingualConcepts {
        entities,
        facets,
        specific_tokens,
    }
}

fn add_weighted_segment(
    weights: &mut HashMap<String, f64>,
    normalized: &str,
    base_weight: f64,
    precomputed_entities: Option<&HashSet<&'static str>>,
) {
    static EN_TOK_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static ZH_RUN_RE: OnceLock<Option<Regex>> = OnceLock::new();

    let stops = en_stop_words();
    let high_sig = high_signal_terms();
    if let Some(re) = EN_TOK_RE
        .get_or_init(|| Regex::new(r"[a-z0-9][a-z0-9._'-]+").ok())
        .as_ref()
    {
        for m in re.find_iter(normalized) {
            let raw = m.as_str();
            let token = normalize_english_token(raw);
            if token.len() < 2 || stops.contains(token.as_str()) || stops.contains(raw) {
                continue;
            }
            let boost = if high_sig.contains(token.as_str()) || high_sig.contains(raw) {
                2.2
            } else {
                1.0
            };
            *weights.entry(token).or_insert(0.0) += base_weight * boost;
        }
    }

    let zh_stops = zh_stop_bigrams();
    if let Some(re) = ZH_RUN_RE
        .get_or_init(|| Regex::new(r"[\u{3400}-\u{9fff}]{2,}").ok())
        .as_ref()
    {
        for m in re.find_iter(normalized) {
            let chars: Vec<char> = m.as_str().chars().collect();
            for i in 0..chars.len().saturating_sub(1) {
                let mut bg = String::with_capacity(6);
                bg.push(chars[i]);
                bg.push(chars[i + 1]);
                if zh_stops.contains(bg.as_str()) {
                    continue;
                }
                let boost = if high_sig.contains(bg.as_str()) {
                    1.8
                } else {
                    1.0
                };
                *weights.entry(bg).or_insert(0.0) += base_weight * boost;
            }
        }
    }

    for &term in CJK_SIGNAL_TERMS {
        if normalized.contains(term) {
            *weights.entry(format!("term:{term}")).or_insert(0.0) += base_weight * 2.2;
        }
    }

    if let Some(ents) = precomputed_entities {
        for &ent in ents {
            *weights.entry(format!("ent:{ent}")).or_insert(0.0) += base_weight * 2.2;
        }
    } else {
        for m in entity_matchers() {
            if m.pattern.is_match(normalized) {
                *weights.entry(format!("ent:{}", m.id)).or_insert(0.0) += base_weight * 2.2;
            }
        }
    }
}

#[must_use]
pub fn tokenize_weighted(title: &str, excerpt: &str) -> HashMap<String, f64> {
    let mut weights = HashMap::new();
    add_weighted_segment(&mut weights, &normalize_clustering_text(title), 2.0, None);
    if !excerpt.is_empty() && excerpt != title {
        add_weighted_segment(&mut weights, &normalize_clustering_text(excerpt), 1.0, None);
    }
    weights
}

pub fn compute_weighted_similarity<F>(
    left: &HashMap<String, f64>,
    right: &HashMap<String, f64>,
    weight_for: F,
) -> f64
where
    F: Fn(&str) -> f64,
{
    if left.is_empty() || right.is_empty() {
        return 0.0;
    }
    let mut intersection = 0.0;
    let mut total = 0.0;
    for (k, &w) in left {
        let idf = weight_for(k);
        total += w * idf;
        if let Some(&rw) = right.get(k) {
            intersection += w.min(rw) * idf;
        }
    }
    if intersection == 0.0 {
        return 0.0;
    }
    for (k, &w) in right {
        total += w * weight_for(k);
    }
    let denom = total - intersection;
    if denom <= 0.0 {
        0.0
    } else {
        intersection / denom
    }
}

#[derive(Debug, Clone)]
pub struct TextFeatures {
    pub concepts: BilingualConcepts,
    pub title_concepts: BilingualConcepts,
    pub actions: HashSet<&'static str>,
    pub title_actions: HashSet<&'static str>,
    pub weights: HashMap<String, f64>,
    pub title_weights: HashMap<String, f64>,
    pub salient: HashSet<String>,
    pub is_digest: bool,
    pub cjk: bool,
    pub urls: HashSet<String>,
    pub events: HashSet<String>,
    pub title_events: HashSet<String>,
    pub headline: String,
    pub category: TopicCategoryKind,
    pub versions: Vec<(String, String)>,
    pub gender: SportGender,
    pub raw_title: String,
    pub raw_excerpt: String,
}

#[must_use]
pub fn extract_features(title: &str, excerpt: &str) -> TextFeatures {
    let text = format!("{title} {excerpt}");
    let headline = normalize_clustering_text(title);
    let has_excerpt = !excerpt.is_empty();
    let normalized = if has_excerpt {
        normalize_clustering_text(&text)
    } else {
        headline.clone()
    };
    let concepts = extract_bilingual_concepts(&normalized);
    let title_concepts = if has_excerpt {
        extract_bilingual_concepts(&headline)
    } else {
        concepts.clone()
    };
    let actions = extract_event_action_families(&normalized);
    let title_actions = if has_excerpt {
        extract_event_action_families(&headline)
    } else {
        actions.clone()
    };
    let mut title_weights = HashMap::new();
    add_weighted_segment(
        &mut title_weights,
        &headline,
        2.0,
        if has_excerpt {
            None
        } else {
            Some(&concepts.entities)
        },
    );
    let mut weights = title_weights.clone();
    if has_excerpt && excerpt != title {
        add_weighted_segment(&mut weights, &normalize_clustering_text(excerpt), 1.0, None);
    }
    let gender = detect_sport_gender(&normalized);
    let events = extract_normalized_event_numbers(&normalized);
    let title_events = if has_excerpt {
        extract_normalized_event_numbers(&headline)
    } else {
        events.clone()
    };
    let versions = version_pattern()
        .map(|re| {
            re.captures_iter(&headline)
                .map(|c| {
                    let fam = c[1].split_whitespace().next().unwrap_or("").to_string();
                    (fam, c[2].to_string())
                })
                .collect()
        })
        .unwrap_or_default();

    TextFeatures {
        concepts,
        title_concepts,
        actions,
        title_actions,
        weights,
        title_weights,
        salient: extract_headline_salient_tokens(title),
        is_digest: is_digest_or_roundup(title, excerpt),
        cjk: is_predominantly_cjk(&text),
        urls: extract_canonical_urls(None, &text),
        events,
        title_events,
        category: infer_normalized_category(&headline, TopicCategoryKind::Hot),
        headline,
        versions,
        gender,
        raw_title: title.to_string(),
        raw_excerpt: excerpt.to_string(),
    }
}

fn contradicts_version(left: &TextFeatures, right: &TextFeatures) -> bool {
    static COMPARE_RE: OnceLock<Option<Regex>> = OnceLock::new();
    if let Some(re) = COMPARE_RE
        .get_or_init(|| {
            Regex::new(r"\b(?:vs|versus|compares?|comparison|outperform|upgrade from)\b|对比|超越|比拼|升级自").ok()
        })
        .as_ref()
    {
        if re.is_match(&left.headline) || re.is_match(&right.headline) {
            return false;
        }
    }

    if !left.versions.is_empty() && !right.versions.is_empty() {
        for (fam, ver) in &left.versions {
            let other: Vec<&str> = right
                .versions
                .iter()
                .filter(|(k, _)| k == fam)
                .map(|(_, v)| v.as_str())
                .collect();
            if !other.is_empty() && other.iter().all(|&v| v != ver.as_str()) {
                let any_shared = left
                    .versions
                    .iter()
                    .any(|(k, v)| k == fam && other.contains(&v.as_str()));
                if !any_shared {
                    return true;
                }
            }
        }
    }

    let left_v: Vec<&str> = left
        .events
        .iter()
        .filter_map(|e| e.strip_prefix("version:"))
        .collect();
    let right_v: Vec<&str> = right
        .events
        .iter()
        .filter_map(|e| e.strip_prefix("version:"))
        .collect();
    if !left_v.is_empty() && !right_v.is_empty() {
        let shared = left_v.iter().any(|v| right_v.contains(v));
        if !shared {
            let ext = left_v.iter().any(|&a| {
                right_v.iter().any(|&b| {
                    a.starts_with(&format!("{b}-")) || b.starts_with(&format!("{a}-"))
                })
            });
            if ext {
                return true;
            }
        }
    }
    false
}

fn contradictory_events(left: &TextFeatures, right: &TextFeatures) -> bool {
    if has_contradictory_event_frame(&left.headline, &right.headline) {
        return true;
    }
    if has_gender_competition_mismatch(left.gender, right.gender) {
        return true;
    }
    let a: Vec<&str> = left
        .concepts
        .facets
        .iter()
        .copied()
        .filter(|f| !GENERIC_FACETS.contains(f))
        .collect();
    let b: Vec<&str> = right
        .concepts
        .facets
        .iter()
        .copied()
        .filter(|f| !GENERIC_FACETS.contains(f))
        .collect();

    if !left.concepts.entities.is_empty() && !right.concepts.entities.is_empty() {
        let shared: Vec<&str> = left
            .concepts
            .entities
            .iter()
            .copied()
            .filter(|id| right.concepts.entities.contains(id))
            .collect();
        let left_only = left
            .concepts
            .entities
            .iter()
            .any(|id| !right.concepts.entities.contains(id));
        let right_only = right
            .concepts
            .entities
            .iter()
            .any(|id| !left.concepts.entities.contains(id));
        let shares_title_anchor = !left.title_events.is_disjoint(&right.title_events)
            || !left
                .title_concepts
                .specific_tokens
                .is_disjoint(&right.title_concepts.specific_tokens);
        let shared_notable = shared.iter().filter(|&&id| !is_generic_entity(id)).count();
        let shares_strong_facet = ["championship", "album", "space"].iter().any(|&facet| {
            !GENERIC_FACETS.contains(&facet)
                && left.title_concepts.facets.contains(facet)
                && right.title_concepts.facets.contains(facet)
        });
        if left.cjk == right.cjk {
            if shares_strong_facet && shared_notable <= 1 && left_only && right_only {
                return true;
            }
        } else if !shares_title_anchor
            && shared_notable == 1
            && shares_strong_facet
            && left_only
            && right_only
        {
            return true;
        }
    }

    if a.contains(&"summit")
        && b.contains(&"summit")
        && (a.contains(&"traffic-advisory") != b.contains(&"traffic-advisory"))
    {
        return true;
    }
    let left_has_game = GAME_TITLES
        .iter()
        .any(|&g| left.concepts.entities.contains(g));
    let right_has_game = GAME_TITLES
        .iter()
        .any(|&g| right.concepts.entities.contains(g));
    if CONSOLE_ENTITIES
        .iter()
        .any(|&c| left.concepts.entities.contains(c) && right.concepts.entities.contains(c))
        && left_has_game != right_has_game
    {
        return true;
    }

    if a.iter().any(|f| b.contains(f)) {
        return false;
    }
    const INCOMPATIBLE: &[&[&str]] = &[
        &["earnings", "recall", "launch", "layoff", "acquisition"],
        &["outage", "launch", "earnings"],
        &["earthquake", "flood", "fire", "storm"],
    ];
    INCOMPATIBLE.iter().any(|group| {
        a.iter().any(|f| group.contains(f)) && b.iter().any(|f| group.contains(f))
    })
}

/// Core deterministic pairwise semantic similarity (0.0 ..= 1.0).
pub fn semantic_similarity_with_weight<F>(
    left: &TextFeatures,
    right: &TextFeatures,
    weight_for: F,
) -> f64
where
    F: Fn(&str) -> f64 + Copy,
{
    if contradicts_version(left, right) || contradictory_events(left, right) {
        return 0.0;
    }
    let xl = compare_languages(
        XlingualInput {
            title: &left.raw_title,
            excerpt: &left.raw_excerpt,
        },
        XlingualInput {
            title: &right.raw_title,
            excerpt: &right.raw_excerpt,
        },
    );
    if xl == XlingualOutcome::Conflict {
        return 0.0;
    }
    if !left.headline.is_empty() && left.headline == right.headline {
        return 1.0;
    }
    let title_lex = compute_weighted_similarity(&left.title_weights, &right.title_weights, weight_for);
    if left.is_digest || right.is_digest {
        let min_digest = if left.is_digest && right.is_digest {
            0.5
        } else {
            0.45
        };
        return if title_lex >= min_digest {
            title_lex
        } else {
            0.0
        };
    }

    let salient_stats = compute_salient_overlap(&left.salient, &right.salient);
    let title_entities_shared = left
        .title_concepts
        .entities
        .intersection(&right.title_concepts.entities)
        .count();
    let title_facets_shared = left
        .title_concepts
        .facets
        .intersection(&right.title_concepts.facets)
        .count();
    let title_models = left
        .title_concepts
        .specific_tokens
        .intersection(&right.title_concepts.specific_tokens)
        .count();
    let title_dates = left.title_events.intersection(&right.title_events).count();
    let title_actions_shared = left
        .title_actions
        .intersection(&right.title_actions)
        .count();

    let anchored = title_lex >= 0.05
        || salient_stats.shared >= 1
        || title_entities_shared > 0
        || title_facets_shared > 0
        || title_models > 0
        || title_dates > 0
        || title_actions_shared > 0;

    let entities: Vec<&str> = if anchored {
        left.concepts
            .entities
            .intersection(&right.concepts.entities)
            .copied()
            .collect()
    } else {
        Vec::new()
    };
    let facets: Vec<&str> = if anchored {
        left.concepts
            .facets
            .intersection(&right.concepts.facets)
            .copied()
            .collect()
    } else {
        Vec::new()
    };
    let models = if anchored {
        left.concepts
            .specific_tokens
            .intersection(&right.concepts.specific_tokens)
            .count()
    } else {
        0
    };
    let dates = if anchored {
        left.events.intersection(&right.events).count()
    } else {
        0
    };
    let actions = if anchored {
        left.actions
            .intersection(&right.actions)
            .filter(|&&a| is_corroborating_action_family(a))
            .count()
    } else {
        0
    };
    let notable = entities.iter().filter(|&&e| !is_generic_entity(e)).count();
    let strong_facets = facets
        .iter()
        .filter(|&&f| !GENERIC_FACETS.contains(&f))
        .count();
    let shared_works = if anchored {
        left.salient
            .iter()
            .filter(|t| t.starts_with("q:") && right.salient.contains(*t))
            .count()
    } else {
        0
    };

    let full_lexical = compute_weighted_similarity(&left.weights, &right.weights, weight_for);
    let lexical = full_lexical.max(title_lex * 0.94);

    if entities.len() == 1
        && models == 0
        && dates == 0
        && actions == 0
        && strong_facets == 0
        && shared_works == 0
        && lexical < 0.32
        && title_lex < 0.26
        && salient_stats.shared < 2
    {
        return match xl {
            XlingualOutcome::Score(s) => s,
            _ => 0.0,
        };
    }

    let corroborated = models > 0
        || dates > 0
        || (notable > 0 && (entities.len() > 1 || strong_facets > 0 || shared_works > 0))
        || (!entities.is_empty() && strong_facets > 1)
        || (strong_facets > 0 && actions > 0)
        || (entities.len() > 1 && actions > 0);

    let semantic = if corroborated {
        (0.12
            + notable as f64 * 0.09
            + entities.len().min(3) as f64 * 0.035
            + facets.len().min(3) as f64 * 0.05
            + shared_works.min(2) as f64 * 0.05
            + actions.min(2) as f64 * 0.08
            + models.min(2) as f64 * 0.18
            + dates.min(2) as f64 * 0.13)
            .min(0.84)
    } else {
        0.0
    };

    let salient_boost = if salient_stats.shared >= 2
        && salient_stats.overlap_coeff >= 0.5
        && title_lex >= 0.14
    {
        (0.18 + salient_stats.jaccard * 0.35 + title_lex * 0.3).min(0.42)
    } else {
        0.0
    };

    let mut score = lexical.max(semantic).max(salient_boost);
    score *= generalization_penalty_factor(GeneralizationPenaltyInput {
        entities: entities.len(),
        notable,
        strong_facets,
        models,
        dates,
        actions,
        salient_shared: salient_stats.shared,
        lexical,
    });
    if let XlingualOutcome::Score(xl_score) = xl {
        score = score.max(xl_score);
    }

    let sports_clash = (left.category == TopicCategoryKind::Sports
        && matches!(
            right.category,
            TopicCategoryKind::Finance | TopicCategoryKind::Ai
        ))
        || (right.category == TopicCategoryKind::Sports
            && matches!(
                left.category,
                TopicCategoryKind::Finance | TopicCategoryKind::Ai
            ));
    if sports_clash {
        score *= 0.55;
    }
    score
}

#[must_use]
pub fn semantic_similarity(left: &TextFeatures, right: &TextFeatures) -> f64 {
    semantic_similarity_with_weight(left, right, static_news_term_weight)
}

#[derive(Debug, Clone)]
pub struct ClusterMatchSource {
    pub title: String,
    pub excerpt: String,
    pub url: Option<String>,
    pub published_at_ms: Option<i64>,
    pub publisher: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ClusterMatchCandidate {
    pub id: String,
    pub headline: String,
    pub neutral_summary: String,
    pub updated_at_ms: Option<i64>,
    pub source_urls: Vec<String>,
    pub representatives: Vec<ClusterMatchSource>,
}

#[must_use]
pub fn compute_topic_similarity(
    source: &ClusterMatchSource,
    candidate: &ClusterMatchCandidate,
    window_ms: i64,
) -> f64 {
    if let (Some(st), Some(ct)) = (source.published_at_ms, candidate.updated_at_ms) {
        if (st - ct).abs() > window_ms {
            return 0.0;
        }
    }
    let left = extract_features(&source.title, &source.excerpt);
    let right = extract_features(&candidate.headline, &candidate.neutral_summary);
    let primary = source.url.as_deref().and_then(canonicalize_url);
    if let Some(ref p) = primary {
        if right.urls.contains(p) {
            return 0.85;
        }
    }
    if left.urls.iter().any(|u| right.urls.contains(u)) {
        return 0.85;
    }
    if primary.is_some() || !left.urls.is_empty() {
        for raw in &candidate.source_urls {
            if let Some(u) = canonicalize_url(raw) {
                if primary.as_deref() == Some(u.as_str()) || left.urls.contains(&u) {
                    return 0.85;
                }
            }
        }
    }
    semantic_similarity(&left, &right)
}

struct CandidateEntry {
    candidate: ClusterMatchCandidate,
    titles: Vec<TextFeatures>,
    urls: HashSet<String>,
    signals: HashMap<String, f64>,
    centroid: HashMap<String, f64>,
    updated_ms: Option<i64>,
    cohesion: Option<f64>,
}

fn source_signals(text: &TextFeatures, query: bool) -> HashMap<String, f64> {
    let mut signals: HashMap<String, f64> = text
        .weights
        .iter()
        .map(|(k, &v)| (format!("word:{k}"), v))
        .collect();
    let lang = detect_dominant_language(&text.raw_title);
    if matches!(lang, ScriptLanguage::En | ScriptLanguage::Zh) {
        let target = if query {
            if lang == ScriptLanguage::En {
                "zh"
            } else {
                "en"
            }
        } else if lang == ScriptLanguage::En {
            "en"
        } else {
            "zh"
        };
        for id in extract_entity_keys(&text.raw_title) {
            signals.insert(format!("xl:{target}:{id}"), 5.0);
        }
    }
    if !text.headline.is_empty() {
        signals.insert(format!("title:{}", text.headline), 12.0);
    }
    for &key in &text.concepts.entities {
        signals.insert(
            format!("entity:{key}"),
            if is_generic_entity(key) { 2.0 } else { 5.0 },
        );
    }
    for key in &text.concepts.specific_tokens {
        signals.insert(format!("model:{key}"), 9.0);
    }
    for key in &text.events {
        signals.insert(format!("number:{key}"), 8.0);
    }
    signals
}

/// Scalable inverted-signal incremental clustering index (`CandidateIndex` 1:1 port).
#[derive(Default)]
pub struct CandidateIndex {
    entries: HashMap<String, CandidateEntry>,
    by_url: HashMap<String, HashSet<String>>,
    by_signal: HashMap<String, HashSet<String>>,
    window_hours: i64,
}

impl std::fmt::Debug for CandidateIndex {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CandidateIndex")
            .field("entries", &self.entries.len())
            .field("window_hours", &self.window_hours)
            .finish()
    }
}

impl CandidateIndex {
    #[must_use]
    pub fn new(candidates: Vec<ClusterMatchCandidate>, window_hours: i64) -> Self {
        let mut idx = Self {
            entries: HashMap::new(),
            by_url: HashMap::new(),
            by_signal: HashMap::new(),
            window_hours: window_hours.max(1),
        };
        for c in candidates {
            idx.upsert(c);
        }
        idx
    }

    fn idf_factor(&self, frequency: usize) -> f64 {
        let denom = ((self.entries.len() + 1) as f64).ln_1p();
        if denom <= 0.0 {
            return 1.0;
        }
        (((self.entries.len() + 1) as f64) / ((frequency + 1) as f64)).ln_1p() / denom
    }

    fn weight_for(&self, key: &str) -> f64 {
        let freq = self
            .by_signal
            .get(&format!("word:{key}"))
            .map_or(0, HashSet::len);
        self.idf_factor(freq) * static_news_term_weight(key)
    }

    fn compute_cohesion(&self, titles: &[TextFeatures]) -> f64 {
        if titles.len() <= 1 {
            return 1.0;
        }
        let mut min_sim = 1.0_f64;
        for i in 0..titles.len() {
            for j in (i + 1)..titles.len() {
                let sim = semantic_similarity_with_weight(&titles[i], &titles[j], |k| {
                    self.weight_for(k)
                });
                min_sim = min_sim.min(sim);
            }
        }
        min_sim
    }

    pub fn upsert(&mut self, candidate: ClusterMatchCandidate) {
        let id = candidate.id.clone();
        if let Some(prev) = self.entries.remove(&id) {
            for key in prev.signals.keys() {
                if let Some(set) = self.by_signal.get_mut(key) {
                    set.remove(&id);
                    if set.is_empty() {
                        self.by_signal.remove(key);
                    }
                }
            }
            for u in &prev.urls {
                if let Some(set) = self.by_url.get_mut(u) {
                    set.remove(&id);
                    if set.is_empty() {
                        self.by_url.remove(u);
                    }
                }
            }
        }

        let titles: Vec<TextFeatures> = if candidate.representatives.is_empty() {
            vec![extract_features(
                &candidate.headline,
                &candidate.neutral_summary,
            )]
        } else {
            candidate
                .representatives
                .iter()
                .take(4)
                .map(|r| extract_features(&r.title, &r.excerpt))
                .collect()
        };

        let mut signals: HashMap<String, f64> = HashMap::new();
        let mut centroid: HashMap<String, f64> = HashMap::new();
        let mut urls: HashSet<String> = HashSet::new();
        let inv_n = 1.0 / titles.len().max(1) as f64;

        for text in &titles {
            for u in &text.urls {
                urls.insert(u.clone());
            }
            for (k, v) in source_signals(text, false) {
                let slot = signals.entry(k).or_insert(0.0);
                if v > *slot {
                    *slot = v;
                }
            }
            for (k, &v) in &text.weights {
                *centroid.entry(k.clone()).or_insert(0.0) += v * inv_n;
            }
        }
        for raw in &candidate.source_urls {
            if let Some(u) = canonicalize_url(raw) {
                urls.insert(u);
            }
        }

        for k in signals.keys() {
            self.by_signal.entry(k.clone()).or_default().insert(id.clone());
        }
        for u in &urls {
            self.by_url.entry(u.clone()).or_default().insert(id.clone());
        }
        let updated_ms = candidate.updated_at_ms;
        self.entries.insert(
            id,
            CandidateEntry {
                candidate,
                titles,
                urls,
                signals,
                centroid,
                updated_ms,
                cohesion: None,
            },
        );
    }

    pub fn append_source(&mut self, topic_id: &str, source: ClusterMatchSource) {
        let Some(existing) = self.entries.get(topic_id) else {
            return;
        };
        let mut candidate = existing.candidate.clone();
        let new_publisher = candidate.representatives.len() < 4
            && !candidate
                .representatives
                .iter()
                .any(|item| item.publisher.is_some() && item.publisher == source.publisher);
        let new_url = source
            .url
            .as_ref()
            .is_some_and(|u| !candidate.source_urls.contains(u));
        if !new_publisher && !new_url {
            return;
        }
        if let Some(st) = source.published_at_ms {
            candidate.updated_at_ms = Some(
                candidate
                    .updated_at_ms
                    .map_or(st, |prev| prev.max(st)),
            );
        }
        if let Some(ref u) = source.url {
            if !candidate.source_urls.contains(u) {
                candidate.source_urls.push(u.clone());
            }
        }
        if new_publisher {
            candidate.representatives.push(source);
        }
        self.upsert(candidate);
    }

    pub fn match_source(
        &mut self,
        source: &ClusterMatchSource,
        threshold: f64,
    ) -> Option<(String, f64)> {
        let query = extract_features(&source.title, &source.excerpt);
        let time = source.published_at_ms;
        let window_ms = self.window_hours * 3_600_000;
        let eligible = |updated_ms: Option<i64>| -> bool {
            match (time, updated_ms) {
                (Some(t), Some(u)) => (t - u).abs() <= window_ms,
                _ => true,
            }
        };

        let mut ref_urls = query.urls.clone();
        if let Some(primary) = source.url.as_deref().and_then(canonicalize_url) {
            ref_urls.insert(primary);
        }
        for u in &ref_urls {
            if let Some(ids) = self.by_url.get(u) {
                let mut sorted: Vec<&String> = ids.iter().collect();
                sorted.sort();
                for id in sorted {
                    if self.entries.get(id).is_some_and(|e| eligible(e.updated_ms)) {
                        return Some((id.clone(), 0.95));
                    }
                }
            }
        }

        let mut ranks: HashMap<String, f64> = HashMap::new();
        let mut specific_matches: Vec<String> = Vec::new();
        let mut specific_seen: HashSet<String> = HashSet::new();
        let mut rare_postings: Vec<(String, f64)> = Vec::new();
        let max_df = ((self.entries.len() as f64 * 0.25) as usize).max(120);

        for (key, value) in source_signals(&query, true) {
            let Some(ids) = self.by_signal.get(&key) else {
                continue;
            };
            if !key.starts_with("title:") && ids.len() > max_df {
                continue;
            }
            let base_key = key.strip_prefix("word:").unwrap_or(&key);
            let weight = value * self.idf_factor(ids.len()) * static_news_term_weight(base_key);
            for id in ids {
                *ranks.entry(id.clone()).or_insert(0.0) += weight;
            }
            if !key.starts_with("title:") && ids.len() <= 32 {
                for id in ids {
                    rare_postings.push((id.clone(), weight));
                }
            }
            if (key.starts_with("model:") || key.starts_with("title:")) && ids.len() == 1 {
                for id in ids {
                    if specific_seen.insert(id.clone()) {
                        specific_matches.push(id.clone());
                    }
                }
            }
        }

        let pick = |ids: &[String], this: &Self| -> Option<(String, f64)> {
            let mut best: Option<(String, f64)> = None;
            for id in ids {
                let Some(entry) = this.entries.get(id) else {
                    continue;
                };
                if !eligible(entry.updated_ms) {
                    continue;
                }
                let title_scores: Vec<f64> = entry
                    .titles
                    .iter()
                    .map(|t| semantic_similarity_with_weight(&query, t, |k| this.weight_for(k)))
                    .collect();
                let (best_idx, core) = title_scores
                    .iter()
                    .copied()
                    .enumerate()
                    .fold((0usize, 0.0_f64), |(bi, bv), (i, v)| {
                        if v > bv { (i, v) } else { (bi, bv) }
                    });
                if core < threshold * 0.82 {
                    continue;
                }
                let centroid_fit = compute_weighted_similarity(
                    &query.weights,
                    &entry.centroid,
                    |k| this.weight_for(k),
                );
                let dist_ms = match (time, entry.updated_ms) {
                    (Some(t), Some(u)) => (t - u).abs() as f64,
                    _ => 0.0,
                };
                let decay = time_span_decay_factor(dist_ms, window_ms as f64, 0.15);
                let mut score = core.max(core * 0.65 + centroid_fit * 0.35) * decay;
                if entry.titles.len() > 1 {
                    let support = title_scores
                        .iter()
                        .copied()
                        .enumerate()
                        .filter(|(i, _)| *i != best_idx)
                        .map(|(_, v)| v)
                        .fold(0.0_f64, f64::max);
                    let cohesion = entry
                        .cohesion
                        .unwrap_or_else(|| this.compute_cohesion(&entry.titles));
                    if cohesion < threshold * 0.35
                        && core < threshold + 0.08
                        && support < threshold * 0.75
                    {
                        continue;
                    }
                    if support < threshold * 0.5 {
                        score *= 0.9;
                    }
                }
                if score >= threshold {
                    let replace = match &best {
                        None => true,
                        Some((bid, bscore)) => {
                            score > *bscore || ((score - *bscore).abs() < 1e-12 && id < bid)
                        }
                    };
                    if replace {
                        best = Some((id.clone(), score));
                    }
                }
            }
            best
        };

        if let Some((sid, sscore)) = pick(&specific_matches, self) {
            if sscore >= threshold.max(0.34) {
                return Some((sid, sscore));
            }
        }

        let mut ranked_vec: Vec<(String, f64)> = ranks.into_iter().collect();
        ranked_vec.sort_by(|a, b| {
            b.1.partial_cmp(&a.1)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.0.cmp(&b.0))
        });
        rare_postings.sort_by(|a, b| {
            b.1.partial_cmp(&a.1)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.0.cmp(&b.0))
        });

        let mut pool = Vec::with_capacity(32);
        let mut seen = HashSet::new();
        for (id, _) in rare_postings.into_iter().chain(ranked_vec) {
            if seen.insert(id.clone()) {
                pool.push(id);
                if pool.len() >= 32 {
                    break;
                }
            }
        }
        pick(&pool, self)
    }
}
