//! R24 Zero-AI deterministic cross-lingual alignment (`en <-> zh`),
//! backed by statically embedded offline bilingual entity & event-verb lexicons.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use serde::Deserialize;
use unicode_normalization::UnicodeNormalization;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScriptLanguage {
    Zh,
    En,
    Ja,
    Ko,
    Mixed,
    Unknown,
}

#[derive(Debug, Clone, Copy)]
pub struct XlingualInput<'a> {
    pub title: &'a str,
    pub excerpt: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum XlingualOutcome {
    Score(f64),
    Conflict,
    NotCrossLingual,
}

#[derive(Deserialize)]
struct EntityLexiconFile {
    entities: Vec<RawEntity>,
}

#[derive(Deserialize)]
struct RawEntity {
    qid: Option<String>,
    en: Vec<String>,
    zh: Vec<String>,
}

#[derive(Deserialize)]
struct VerbLexiconFile {
    families: Vec<RawVerbFamily>,
}

#[derive(Deserialize)]
struct RawVerbFamily {
    id: String,
    en: Vec<String>,
    zh: Vec<String>,
}

struct XlingualIndex {
    en_alias_index: HashMap<String, String>,
    zh_alias_by_first: HashMap<char, Vec<(String, String)>>,
    verb_by_en: HashMap<String, HashSet<String>>,
    zh_verb_list: Vec<(String, String)>,
    entity_count: usize,
    verb_family_count: usize,
}

const RAW_ENTITIES_JSON: &str = include_str!("../data/bilingual-entities.json");
const RAW_VERBS_JSON: &str = include_str!("../data/bilingual-event-verbs.json");

fn normalize_alias(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut prev_space = true;
    for ch in s.to_lowercase().chars() {
        if ch.is_alphanumeric() {
            out.push(ch);
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    out.trim().to_string()
}

fn compact_alias(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect()
}

fn is_han(c: char) -> bool {
    let u = c as u32;
    (0x4e00..=0x9fff).contains(&u)
}

/// High-frequency Traditional -> Simplified Chinese character folding.
#[must_use]
pub fn to_simplified(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            '黃' => '黄', '勳' => '勋', '鎊' => '镑', '費' => '费', '戶' => '户', '眾' => '众',
            '電' => '电', '視' => '视', '語' => '语', '網' => '网', '際' => '际', '開' => '开',
            '關' => '关', '發' => '发', '佈' => '布', '報' => '报', '導' => '导', '體' => '体',
            '現' => '现', '場' => '场', '產' => '产', '業' => '业', '國' => '国', '會' => '会',
            '動' => '动', '進' => '进', '這' => '这', '來' => '来', '對' => '对', '時' => '时',
            '間' => '间', '學' => '学', '覺' => '觉', '該' => '该', '為' => '为', '與' => '与',
            '區' => '区', '華' => '华', '東' => '东', '車' => '车', '軍' => '军', '團' => '团',
            '戰' => '战', '爭' => '争', '擊' => '击', '殺' => '杀', '傷' => '伤', '亡' => '亡',
            '億' => '亿', '萬' => '万', '貿' => '贸', '漲' => '涨', '跌' => '跌', '價' => '价',
            '買' => '买', '賣' => '卖', '購' => '购', '貨' => '货', '幣' => '币', '銀' => '银',
            '錢' => '钱', '財' => '财', '經' => '经', '濟' => '济', '總' => '总', '統' => '统',
            '辦' => '办', '務' => '务', '員' => '员', '規' => '规', '則' => '则', '證' => '证',
            '據' => '据', '點' => '点', '線' => '线', '絡' => '络', '質' => '质', '檢' => '检',
            '測' => '测', '試' => '试', '驗' => '验', '應' => '应', '還' => '还', '過' => '过',
            '讓' => '让', '給' => '给', '沒' => '没', '麼' => '么', '樣' => '样', '種' => '种',
            '類' => '类', '數' => '数', '計' => '计', '劃' => '划', '協' => '协', '議' => '议',
            '簽' => '签', '約' => '约', '條' => '条', '款' => '款', '權' => '权', '責' => '责',
            '任' => '任', '職' => '职', '選' => '选', '舉' => '举', '當' => '当', '罷' => '罢',
            '免' => '免', '領' => '领', '閣' => '阁', '談' => '谈', '訪' => '访', '問' => '问',
            '題' => '题', '迴' => '回', '確' => '确', '認' => '认', '稱' => '称', '說' => '说',
            '講' => '讲', '聽' => '听', '讀' => '读', '寫' => '写', '書' => '书', '畫' => '画',
            '劇' => '剧', '樂' => '乐', '藝' => '艺', '術' => '术', '設' => '设', '備' => '备',
            '機' => '机', '構' => '构', '織' => '织', '節' => '节', '爐' => '炉', '環' => '环',
            '衛' => '卫', '藥' => '药', '醫' => '医', '療' => '疗', '護' => '护', '兒' => '儿',
            '歲' => '岁', '頭' => '头', '個' => '个', '們' => '们', '別' => '别', '帶' => '带',
            '幫' => '帮',
            _ => c,
        })
        .collect()
}

fn xlingual_index() -> &'static XlingualIndex {
    static IDX: OnceLock<XlingualIndex> = OnceLock::new();
    IDX.get_or_init(|| {
        let entities = serde_json::from_str::<EntityLexiconFile>(RAW_ENTITIES_JSON)
            .map(|f| f.entities)
            .unwrap_or_default();
        let verbs = serde_json::from_str::<VerbLexiconFile>(RAW_VERBS_JSON)
            .map(|f| f.families)
            .unwrap_or_default();

        let mut en_owners: HashMap<String, HashSet<String>> = HashMap::new();
        let mut zh_owners: HashMap<String, HashSet<String>> = HashMap::new();
        let mut zh_entries: Vec<(String, String)> = Vec::new();

        for entity in &entities {
            let key = entity.qid.clone().unwrap_or_else(|| {
                let first = entity
                    .en
                    .first()
                    .or_else(|| entity.zh.first())
                    .map(String::as_str)
                    .unwrap_or("");
                format!("proj:{}", normalize_alias(first))
            });
            for alias in &entity.en {
                let n = normalize_alias(alias);
                if n.chars().count() >= 2 {
                    en_owners.entry(n).or_default().insert(key.clone());
                }
            }
            for alias in &entity.zh {
                let c = to_simplified(&compact_alias(alias));
                if c.chars().count() >= 2 && c.chars().any(is_han) {
                    zh_owners.entry(c.clone()).or_default().insert(key.clone());
                    zh_entries.push((c, key.clone()));
                }
            }
        }

        let mut en_alias_index = HashMap::new();
        for entity in &entities {
            let key = entity.qid.clone().unwrap_or_else(|| {
                let first = entity
                    .en
                    .first()
                    .or_else(|| entity.zh.first())
                    .map(String::as_str)
                    .unwrap_or("");
                format!("proj:{}", normalize_alias(first))
            });
            for alias in &entity.en {
                let n = normalize_alias(alias);
                if n.chars().count() >= 2
                    && en_owners.get(&n).is_some_and(|s| s.len() == 1)
                    && !en_alias_index.contains_key(&n)
                {
                    en_alias_index.insert(n, key.clone());
                }
            }
        }

        let mut zh_alias_by_first: HashMap<char, Vec<(String, String)>> = HashMap::new();
        for (compact, key) in zh_entries {
            if zh_owners.get(&compact).is_none_or(|s| s.len() != 1) {
                continue;
            }
            if let Some(first) = compact.chars().next() {
                let bucket = zh_alias_by_first.entry(first).or_default();
                if !bucket.iter().any(|(c, k)| c == &compact && k == &key) {
                    bucket.push((compact, key));
                }
            }
        }
        for bucket in zh_alias_by_first.values_mut() {
            bucket.sort_by_key(|(c, _)| std::cmp::Reverse(c.len()));
        }

        let mut verb_by_en: HashMap<String, HashSet<String>> = HashMap::new();
        let mut zh_verb_list: Vec<(String, String)> = Vec::new();
        for fam in &verbs {
            for en in &fam.en {
                verb_by_en
                    .entry(en.to_ascii_lowercase())
                    .or_default()
                    .insert(fam.id.clone());
            }
            for zh in &fam.zh {
                zh_verb_list.push((zh.clone(), fam.id.clone()));
            }
        }

        XlingualIndex {
            en_alias_index,
            zh_alias_by_first,
            verb_by_en,
            zh_verb_list,
            entity_count: entities.len(),
            verb_family_count: verbs.len(),
        }
    })
}

/// Number of loaded static bilingual entity records.
#[must_use]
pub fn xlingual_lexicon_size() -> usize {
    xlingual_index().entity_count
}

/// Number of loaded static bilingual event-verb families.
#[must_use]
pub fn xlingual_verb_family_count() -> usize {
    xlingual_index().verb_family_count
}

/// Headline-level dominant script detection.
#[must_use]
pub fn detect_dominant_language(text: &str) -> ScriptLanguage {
    if text.is_empty() {
        return ScriptLanguage::Unknown;
    }
    let mut han = 0u32;
    let mut latin = 0u32;
    let mut kana = 0u32;
    let mut hangul = 0u32;
    for ch in text.chars() {
        let code = ch as u32;
        if (0x4e00..=0x9fff).contains(&code) {
            han += 1;
        } else if (0x3040..=0x30ff).contains(&code) {
            kana += 1;
        } else if (0xac00..=0xd7af).contains(&code) {
            hangul += 1;
        } else if (0x41..=0x5a).contains(&code) || (0x61..=0x7a).contains(&code) {
            latin += 1;
        }
    }
    if kana >= 2 && f64::from(kana) >= f64::from(han) * 0.2 {
        return ScriptLanguage::Ja;
    }
    if hangul >= 2 {
        return ScriptLanguage::Ko;
    }
    if han >= 3 && f64::from(han) >= f64::from(latin) * 0.12 {
        return ScriptLanguage::Zh;
    }
    if han > 0 && latin > 0 {
        return ScriptLanguage::Mixed;
    }
    if latin > 0 {
        return ScriptLanguage::En;
    }
    ScriptLanguage::Unknown
}

const SPECIFIC_VERB_FAMILIES: &[&str] = &[
    "acquire", "sue", "resign", "appoint", "elect", "oust", "die", "award", "layoff", "bankruptcy",
    "ipo", "delist", "ban", "investigate", "earthquake", "rescue", "approve", "reject", "verdict",
    "arrest", "swap", "sign", "deal", "ceasefire", "airstrike", "shoot", "crash", "sink",
    "fire-disaster", "flood", "typhoon", "outage", "breach", "discontinue", "price-up",
    "price-down", "surge", "plunge", "record-high", "record-low", "champion", "eliminate",
    "advance", "gold", "record-sport", "rocket-launch", "orbit", "land-space", "dock", "grounded",
    "tariff", "fine", "shortage", "expose-corruption", "censor", "lawsuit-antitrust", "export-ban",
    "outbreak", "vaccine", "treatment", "rate-cut", "rate-hike", "recall", "fundraise", "impact",
    "crisis", "warn", "evacuate", "casualty", "damage",
];

const LATIN_STOP: &[&str] = &[
    "the", "and", "for", "with", "from", "that", "this", "new", "how", "why", "what", "who",
    "says", "said", "will", "can", "may", "not", "are", "was", "has", "had", "its", "their",
    "after", "before", "over", "into", "amid", "about", "video", "live", "news", "report",
    "update", "first", "two", "one", "three", "top", "best", "big", "app", "apps", "web", "uk",
    "us", "usa", "eu", "un", "covid", "more", "than", "when", "which", "could", "would", "should",
    "been", "were", "also", "just", "now", "out", "off", "via", "per", "set", "get",
];

#[must_use]
pub fn extract_salient_latin_tokens(text: &str) -> HashSet<String> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    let mut out = HashSet::new();
    let Some(re) = RE
        .get_or_init(|| Regex::new(r"[A-Za-z][A-Za-z0-9.+-]{2,}").ok())
        .as_ref()
    else {
        return out;
    };
    for m in re.find_iter(text) {
        let raw = m.as_str().trim_end_matches(['.', '+', '-']);
        if raw.len() < 3 {
            continue;
        }
        let lower = raw.to_ascii_lowercase();
        if LATIN_STOP.contains(&lower.as_str()) {
            continue;
        }
        if raw.bytes().any(|b| b.is_ascii_uppercase() || b.is_ascii_digit()) {
            out.insert(lower);
        }
    }
    out
}

#[must_use]
pub fn extract_entity_keys(text: &str) -> HashSet<String> {
    static WORD_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let idx = xlingual_index();
    let mut keys = HashSet::new();
    let compact = to_simplified(&compact_alias(text));
    for (byte_pos, ch) in compact.char_indices() {
        if let Some(bucket) = idx.zh_alias_by_first.get(&ch) {
            let tail = &compact[byte_pos..];
            for (alias, key) in bucket {
                if tail.starts_with(alias.as_str()) {
                    keys.insert(key.clone());
                }
            }
        }
    }
    if let Some(re) = WORD_RE
        .get_or_init(|| Regex::new(r"[a-z0-9][a-z0-9._-]{1,}").ok())
        .as_ref()
    {
        let lower = text.to_lowercase();
        let mut words: Vec<String> = Vec::new();
        for m in re.find_iter(&lower) {
            for part in m.as_str().split(['.', '_', '-']) {
                if !part.is_empty() {
                    words.push(part.to_string());
                }
            }
        }
        for n in 1..=3 {
            if words.len() < n {
                break;
            }
            for i in 0..=(words.len() - n) {
                let phrase = words[i..i + n].join(" ");
                if let Some(key) = idx.en_alias_index.get(&phrase) {
                    keys.insert(key.clone());
                }
            }
        }
    }
    keys
}

fn norm_scaled(value: f64, unit: Option<&str>) -> String {
    let scale = match unit.map(str::to_ascii_lowercase).as_deref() {
        Some("千" | "thousand" | "k") => 1e3,
        Some("万") => 1e4,
        Some("million" | "m") => 1e6,
        Some("亿") => 1e8,
        Some("billion" | "bn") => 1e9,
        _ => 1.0,
    };
    let v = (value * scale * 100.0).round() / 100.0;
    if (v - v.trunc()).abs() < 1e-9 {
        format!("{}", v as i64)
    } else {
        format!("{v}")
    }
}

fn currency_of(sym: Option<&str>, word: Option<&str>) -> Option<&'static str> {
    let raw = format!("{}{}", sym.unwrap_or(""), word.unwrap_or("")).to_lowercase();
    if raw.contains('$') || raw.contains("美元") || raw.contains("usd") || raw.contains("dollar") {
        Some("usd")
    } else if raw.contains('£')
        || raw.contains("英镑")
        || raw.contains("gbp")
        || raw.contains("pound")
    {
        Some("gbp")
    } else if raw.contains('€')
        || raw.contains("欧元")
        || raw.contains("eur")
        || raw.contains("euro")
    {
        Some("eur")
    } else if raw.contains('¥')
        || raw.contains("日元")
        || raw.contains("jpy")
        || raw.contains("yen")
    {
        Some("jpy")
    } else if raw.contains("人民币")
        || raw.contains('元')
        || raw.contains("cny")
        || raw.contains("rmb")
        || raw.contains("yuan")
    {
        Some("cny")
    } else {
        None
    }
}

#[must_use]
pub fn extract_number_anchors(text: &str) -> HashSet<String> {
    static RE_ZH_PCT: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_DATE1: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_DATE2: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_YEAR: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_PCT: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_CUR_SYM: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_CUR_WORD: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_NUM_SCALE: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_CNT: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_COMMA: OnceLock<Option<Regex>> = OnceLock::new();

    let mut out = HashSet::new();
    if let Some(re) = RE_ZH_PCT
        .get_or_init(|| Regex::new(r"百分之(\d+(?:\.\d+)?)").ok())
        .as_ref()
    {
        for caps in re.captures_iter(text) {
            if let Ok(v) = caps[1].parse::<f64>() {
                out.insert(format!("pct:{}", norm_scaled(v, None)));
            }
        }
    }

    let nfkc: String = text.nfkc().collect();
    let mut t = to_simplified(&nfkc);
    if let Some(re) = RE_COMMA
        .get_or_init(|| Regex::new(r"(\d),(\d{3})\b").ok())
        .as_ref()
    {
        // Loop twice to collapse `1,234,567` cleanly without lookahead.
        for _ in 0..3 {
            let next = re.replace_all(&t, "$1$2").into_owned();
            if next == t {
                break;
            }
            t = next;
        }
    }
    for (cell, pat) in [
        (&RE_DATE1, r"\b(?:19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}\b"),
        (&RE_DATE2, r"\d{1,2}月\d{1,2}日"),
        (&RE_YEAR, r"\b(?:19|20)\d{2}\b"),
    ] {
        if let Some(re) = cell.get_or_init(|| Regex::new(pat).ok()).as_ref() {
            t = re.replace_all(&t, " ").into_owned();
        }
    }

    if let Some(re) = RE_PCT
        .get_or_init(|| Regex::new(r"(?i)(\d+(?:\.\d+)?)\s*(?:%|percent)").ok())
        .as_ref()
    {
        for caps in re.captures_iter(&t) {
            if let Ok(v) = caps[1].parse::<f64>() {
                out.insert(format!("pct:{}", norm_scaled(v, None)));
            }
        }
    }
    if let Some(re) = RE_CUR_SYM
        .get_or_init(|| {
            Regex::new(r"(?i)([$£€¥])\s*(\d+(?:\.\d+)?)\s*(万|亿|千|thousand|million|billion|bn|m|k)?").ok()
        })
        .as_ref()
    {
        for caps in re.captures_iter(&t) {
            if let (Some(cur), Ok(v)) = (currency_of(Some(&caps[1]), None), caps[2].parse::<f64>()) {
                out.insert(format!(
                    "cur:{cur}:{}",
                    norm_scaled(v, caps.get(3).map(|m| m.as_str()))
                ));
            }
        }
    }
    if let Some(re) = RE_CUR_WORD
        .get_or_init(|| {
            Regex::new(r"(?i)(\d+(?:\.\d+)?)\s*(万|亿|千|thousand|million|billion|bn|m|k)?\s*(美元|英镑|欧元|日元|人民币|元|dollars?|pounds?|euros?|yen|yuan|usd|gbp|eur|jpy|cny)").ok()
        })
        .as_ref()
    {
        for caps in re.captures_iter(&t) {
            if let (Some(cur), Ok(v)) = (currency_of(None, Some(&caps[3])), caps[1].parse::<f64>()) {
                out.insert(format!(
                    "cur:{cur}:{}",
                    norm_scaled(v, caps.get(2).map(|m| m.as_str()))
                ));
            }
        }
    }
    if let Some(re) = RE_NUM_SCALE
        .get_or_init(|| Regex::new(r"(?i)(\d+(?:\.\d+)?)\s*(万|亿|thousand|million|billion|bn|k\b)").ok())
        .as_ref()
    {
        for caps in re.captures_iter(&t) {
            if let Ok(v) = caps[1].parse::<f64>() {
                out.insert(format!("num:{}", norm_scaled(v, Some(&caps[2]))));
            }
        }
    }
    if let Some(re) = RE_CNT
        .get_or_init(|| {
            Regex::new(r"(?i)(\d+(?:\.\d+)?)[\s-]*(核|cores?|轮|round|rounds|人|people|名|次|times|倍|gb|mah|岁|years?|条|款|家|部|座|枚|台|辆|架|艘|吨|公里|km|米)").ok()
        })
        .as_ref()
    {
        for caps in re.captures_iter(&t) {
            let unit = match caps[2].to_lowercase().as_str() {
                "核" | "core" | "cores" => Some("core"),
                "轮" | "round" | "rounds" => Some("round"),
                "人" | "people" | "名" => Some("people"),
                "次" | "times" | "倍" => Some("times"),
                "gb" => Some("gb"),
                "mah" => Some("mah"),
                "岁" | "year" | "years" => Some("years"),
                "条" | "款" => Some("item"),
                "家" => Some("firm"),
                "部" | "座" | "枚" | "台" | "辆" | "架" | "艘" => Some("unit"),
                "吨" => Some("ton"),
                "公里" | "km" => Some("km"),
                "米" => Some("m"),
                _ => None,
            };
            if let (Some(u), Ok(v)) = (unit, caps[1].parse::<f64>()) {
                out.insert(format!("cnt:{u}:{}", norm_scaled(v, None)));
            }
        }
    }
    out
}

#[must_use]
pub fn extract_date_anchors(text: &str) -> HashSet<String> {
    static RE_ISO: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_ZH: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_EN: OnceLock<Option<Regex>> = OnceLock::new();
    let mut out = HashSet::new();
    if let Some(re) = RE_ISO
        .get_or_init(|| Regex::new(r"\b(?:19|20)\d{2}[-/.](\d{1,2})[-/.](\d{1,2})\b").ok())
        .as_ref()
    {
        for caps in re.captures_iter(text) {
            if let (Ok(m), Ok(d)) = (caps[1].parse::<u32>(), caps[2].parse::<u32>()) {
                out.insert(format!("md:{m:02}-{d:02}"));
            }
        }
    }
    if let Some(re) = RE_ZH
        .get_or_init(|| Regex::new(r"(\d{1,2})月(\d{1,2})日").ok())
        .as_ref()
    {
        for caps in re.captures_iter(text) {
            if let (Ok(m), Ok(d)) = (caps[1].parse::<u32>(), caps[2].parse::<u32>()) {
                out.insert(format!("md:{m:02}-{d:02}"));
            }
        }
    }
    if let Some(re) = RE_EN
        .get_or_init(|| {
            Regex::new(r"(?i)\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b").ok()
        })
        .as_ref()
    {
        for caps in re.captures_iter(text) {
            let month = match caps[1].to_ascii_lowercase().as_str() {
                "jan" => 1, "feb" => 2, "mar" => 3, "apr" => 4, "may" => 5, "jun" => 6,
                "jul" => 7, "aug" => 8, "sep" => 9, "oct" => 10, "nov" => 11, "dec" => 12,
                _ => 0,
            };
            if let Ok(d) = caps[2].parse::<u32>() {
                if month > 0 {
                    out.insert(format!("md:{month:02}-{d:02}"));
                }
            }
        }
    }
    out
}

#[must_use]
pub fn extract_models(text: &str) -> HashSet<String> {
    static RE1: OnceLock<Option<Regex>> = OnceLock::new();
    static RE2: OnceLock<Option<Regex>> = OnceLock::new();
    let mut out = HashSet::new();
    if let Some(re) = RE1
        .get_or_init(|| {
            Regex::new(r"(?i)\b(gpt|iphone|ipad|pixel|claude|gemini|deepseek|llama|qwen|grok|glm|galaxy|note|rtx|gtx|rx|ryzen|snapdragon|exynos|dimensity|mate|pura|redmi|macbook|surface|thinkpad|switch|playstation|xbox|cybertruck)\s*[- ]?\s*(\d+(?:\.\d+){0,2}[a-z]?)").ok()
        })
        .as_ref()
    {
        for caps in re.captures_iter(text) {
            out.insert(format!(
                "{}-{}",
                caps[1].to_ascii_lowercase(),
                caps[2].to_ascii_lowercase()
            ));
        }
    }
    if let Some(re) = RE2
        .get_or_init(|| Regex::new(r"(?i)\b(?:galaxy|note)\s+(s|a|m|z|fold|flip)\s*(\d+)").ok())
        .as_ref()
    {
        for caps in re.captures_iter(text) {
            out.insert(format!(
                "galaxy-{}{}",
                caps[1].to_ascii_lowercase(),
                &caps[2]
            ));
        }
    }
    out
}

#[must_use]
pub fn extract_years(text: &str) -> HashSet<String> {
    static RE: OnceLock<Option<Regex>> = OnceLock::new();
    let mut out = HashSet::new();
    if let Some(re) = RE
        .get_or_init(|| Regex::new(r"\b(19\d{2}|20\d{2})\b").ok())
        .as_ref()
    {
        for caps in re.captures_iter(text) {
            out.insert(caps[1].to_string());
        }
    }
    out
}

#[must_use]
pub fn extract_verb_families(text: &str) -> HashSet<String> {
    static WORD_RE: OnceLock<Option<Regex>> = OnceLock::new();
    let idx = xlingual_index();
    let mut out = HashSet::new();
    if let Some(re) = WORD_RE
        .get_or_init(|| Regex::new(r"[a-z][a-z'-]{1,}").ok())
        .as_ref()
    {
        let lower = text.to_lowercase();
        let words: Vec<&str> = re.find_iter(&lower).map(|m| m.as_str()).collect();
        for i in 0..words.len() {
            for size in 1..=3 {
                if i + size > words.len() {
                    break;
                }
                let phrase = words[i..i + size].join(" ");
                if let Some(ids) = idx.verb_by_en.get(&phrase) {
                    for id in ids {
                        out.insert(id.clone());
                    }
                }
            }
        }
    }
    for (word, id) in &idx.zh_verb_list {
        if text.contains(word.as_str()) {
            out.insert(id.clone());
        }
    }
    out
}

fn incompatible(a: &HashSet<String>, b: &HashSet<String>) -> bool {
    !a.is_empty() && !b.is_empty() && a.is_disjoint(b)
}

fn unit_key_of(value: &str) -> &str {
    match value.rfind(':') {
        Some(idx) => &value[..=idx],
        None => value,
    }
}

fn conflicts_by_unit(a: &HashSet<String>, b: &HashSet<String>) -> bool {
    let units: HashSet<&str> = a.iter().map(|v| unit_key_of(v)).collect();
    for unit in units {
        let ga: HashSet<String> = a
            .iter()
            .filter(|v| unit_key_of(v) == unit)
            .cloned()
            .collect();
        let gb: HashSet<String> = b
            .iter()
            .filter(|v| unit_key_of(v) == unit)
            .cloned()
            .collect();
        if incompatible(&ga, &gb) {
            return true;
        }
    }
    false
}

fn conflict_number_anchors(a: &HashSet<String>, b: &HashSet<String>) -> bool {
    let has_currency = a.iter().any(|v| v.starts_with("cur:"))
        || b.iter().any(|v| v.starts_with("cur:"));
    if !has_currency {
        return conflicts_by_unit(a, b);
    }
    let wa: HashSet<String> = a
        .iter()
        .filter(|v| !v.starts_with("num:"))
        .cloned()
        .collect();
    let wb: HashSet<String> = b
        .iter()
        .filter(|v| !v.starts_with("num:"))
        .cloned()
        .collect();
    conflicts_by_unit(&wa, &wb)
}

/// Compare two headlines across `en <-> zh`.
#[must_use]
pub fn compare_languages(left: XlingualInput<'_>, right: XlingualInput<'_>) -> XlingualOutcome {
    static RUMOR_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static DENY_RE: OnceLock<Option<Regex>> = OnceLock::new();

    let l_lang = detect_dominant_language(left.title);
    let r_lang = detect_dominant_language(right.title);
    let is_zh_en = matches!(
        (l_lang, r_lang),
        (ScriptLanguage::Zh, ScriptLanguage::En) | (ScriptLanguage::En, ScriptLanguage::Zh)
    );
    if !is_zh_en {
        return XlingualOutcome::NotCrossLingual;
    }

    let lt = to_simplified(format!("{} {}", left.title, left.excerpt).trim());
    let rt = to_simplified(format!("{} {}", right.title, right.excerpt).trim());

    let ln = extract_number_anchors(&lt);
    let rn = extract_number_anchors(&rt);
    if conflict_number_anchors(
        &extract_number_anchors(left.title),
        &extract_number_anchors(right.title),
    ) || incompatible(&extract_years(left.title), &extract_years(right.title))
        || incompatible(&extract_models(left.title), &extract_models(right.title))
        || incompatible(&extract_models(&lt), &extract_models(&rt))
        || incompatible(&extract_years(&lt), &extract_years(&rt))
        || conflict_number_anchors(&ln, &rn)
        || incompatible(
            &extract_date_anchors(left.title),
            &extract_date_anchors(right.title),
        )
    {
        return XlingualOutcome::Conflict;
    }

    let le = extract_entity_keys(&lt);
    let re = extract_entity_keys(&rt);
    let ent_shared: Vec<&String> = le.iter().filter(|k| re.contains(*k)).collect();
    let mut headline_keys = extract_entity_keys(left.title);
    headline_keys.extend(extract_entity_keys(right.title));
    let weighted_sum = |keys: &[&String]| -> usize {
        keys.iter()
            .map(|k| if headline_keys.contains(*k) { 2 } else { 1 })
            .sum()
    };
    let union_keys: Vec<&String> = le.union(&re).collect();
    let jaccard = weighted_sum(&ent_shared) as f64 / weighted_sum(&union_keys).max(1) as f64;

    let l_lat = extract_salient_latin_tokens(&lt);
    let r_lat = extract_salient_latin_tokens(&rt);
    let lat_shared = l_lat.intersection(&r_lat).count();
    let num_shared = ln.intersection(&rn).count();
    let date_shared = extract_date_anchors(&lt)
        .intersection(&extract_date_anchors(&rt))
        .count();
    let l_verbs = extract_verb_families(&lt);
    let r_verbs = extract_verb_families(&rt);
    let verb_shared: Vec<&String> = l_verbs.intersection(&r_verbs).collect();
    let spec_verb_shared = verb_shared
        .iter()
        .filter(|v| SPECIFIC_VERB_FAMILIES.contains(&v.as_str()))
        .count();
    let gen_verb_shared = verb_shared.len().saturating_sub(spec_verb_shared);

    if lat_shared == 0 && ent_shared.is_empty() {
        return XlingualOutcome::Score(0.0);
    }

    let mut score = 0.0;
    score += (lat_shared as f64 * 0.09).min(0.36);
    score += (ent_shared.len() as f64 * 0.08).min(0.24) * jaccard;
    score += (num_shared as f64 * 0.25).min(0.5);
    if date_shared > 0 {
        score += 0.3;
    }
    score += (spec_verb_shared as f64 * 0.2).min(0.4);
    score += (gen_verb_shared as f64 * 0.08).min(0.16);

    let has_strong_anchor = num_shared > 0 || date_shared > 0 || spec_verb_shared > 0;
    if !has_strong_anchor && gen_verb_shared == 0 {
        return XlingualOutcome::Score(0.0);
    }
    if !has_strong_anchor {
        score *= 0.5;
    }
    if ent_shared.len() <= 1 && !has_strong_anchor {
        score *= if ent_shared.len() == 1 && lat_shared <= 1 {
            0.5
        } else {
            0.72
        };
    }

    let rumor_re = RUMOR_RE
        .get_or_init(|| {
            Regex::new(r"(?i)传闻|网传|据传|传言|盛传|风声|未经证实|未经核实|消息人士|爆料|泄露|泄漏|\bleak(?:ed|s|ing)?\b|rumou?r|reportedly|unconfirmed|speculation|allegedly").ok()
        })
        .as_ref();
    let deny_re = DENY_RE
        .get_or_init(|| {
            Regex::new(r"(?i)辟谣|否认|驳斥|不实|谣言|澄清|并未|不会|\b(?:not|never)\b|debunk|refute|denies|denied|deny|false claim|fake news").ok()
        })
        .as_ref();
    if let (Some(rr), Some(dr)) = (rumor_re, deny_re) {
        if rr.is_match(&lt) != rr.is_match(&rt) || dr.is_match(&lt) != dr.is_match(&rt) {
            score *= 0.85;
        }
    }

    XlingualOutcome::Score(((score * 1000.0).round() / 1000.0).min(0.85))
}

/// Convenience helper returning `Option<f64>` (`None` for same-language pairs).
#[must_use]
pub fn xlingual_similarity(left: XlingualInput<'_>, right: XlingualInput<'_>) -> Option<f64> {
    match compare_languages(left, right) {
        XlingualOutcome::Score(s) => Some(s),
        XlingualOutcome::Conflict => Some(0.0),
        XlingualOutcome::NotCrossLingual => None,
    }
}
