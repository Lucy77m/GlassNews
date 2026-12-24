//! Deterministic ontology matchers and text normalization for `gn-intel`.

use std::collections::HashSet;
use std::sync::OnceLock;

use regex::Regex;
use unicode_normalization::UnicodeNormalization;

use crate::ontology_data::{
    BilingualConceptDef, BILINGUAL_ENTITY_GROUPS, BILINGUAL_FACET_GROUPS, EN_STOP_WORDS_LIST,
    ZH_STOP_BIGRAMS_LIST,
};

#[derive(Debug)]
pub struct CompiledConceptMatcher {
    pub id: &'static str,
    pub pattern: Regex,
}

fn compile_concept_matchers(groups: &[BilingualConceptDef]) -> Vec<CompiledConceptMatcher> {
    let mut out = Vec::with_capacity(groups.len());
    for group in groups {
        let mut parts = Vec::new();
        let mut seen = HashSet::new();
        for &alias in group.en_aliases {
            let key = alias.to_ascii_lowercase();
            if alias.is_empty() || !seen.insert(key) {
                continue;
            }
            parts.push(format!(r"(?-u:\b){}(?-u:\b)", regex::escape(alias)));
        }
        for &alias in group
            .zh_aliases
            .iter()
            .chain(group.ja_aliases.iter())
            .chain(group.ko_aliases.iter())
        {
            let key = alias.to_lowercase();
            if alias.is_empty() || !seen.insert(key) {
                continue;
            }
            parts.push(regex::escape(alias));
        }
        if parts.is_empty() {
            continue;
        }
        let expr = format!("(?i){}", parts.join("|"));
        if let Ok(pattern) = Regex::new(&expr) {
            out.push(CompiledConceptMatcher {
                id: group.id,
                pattern,
            });
        }
    }
    out
}

pub fn en_stop_words() -> &'static HashSet<&'static str> {
    static SET: OnceLock<HashSet<&'static str>> = OnceLock::new();
    SET.get_or_init(|| EN_STOP_WORDS_LIST.iter().copied().collect())
}

pub fn zh_stop_bigrams() -> &'static HashSet<&'static str> {
    static SET: OnceLock<HashSet<&'static str>> = OnceLock::new();
    SET.get_or_init(|| ZH_STOP_BIGRAMS_LIST.iter().copied().collect())
}

pub fn entity_matchers() -> &'static [CompiledConceptMatcher] {
    static MATCHERS: OnceLock<Vec<CompiledConceptMatcher>> = OnceLock::new();
    MATCHERS.get_or_init(|| compile_concept_matchers(BILINGUAL_ENTITY_GROUPS))
}

pub fn facet_matchers() -> &'static [CompiledConceptMatcher] {
    static MATCHERS: OnceLock<Vec<CompiledConceptMatcher>> = OnceLock::new();
    MATCHERS.get_or_init(|| compile_concept_matchers(BILINGUAL_FACET_GROUPS))
}

/// Strip wire boilerplate prefixes such as `财联社12月1日电`, `【快讯】`, `Breaking:`.
#[must_use]
pub fn strip_wire_boilerplate(text: &str) -> String {
    static WIRE_PREFIX: OnceLock<Option<Regex>> = OnceLock::new();
    let Some(re) = WIRE_PREFIX
        .get_or_init(|| {
            Regex::new(
                r"(?i)^(?:(?:财联社\s*\d{1,2}月\d{1,2}日电|格隆汇\s*\d{1,2}月\d{1,2}日|金十数据\s*\d{1,2}月\d{1,2}日讯|【(?:快讯|电报|突发|独家|重磅|热搜)】)\s*[，,：:｜|]?\s*|(?:快讯|电报|美媒|外媒|日媒|韩媒|英媒|港媒|台媒|breaking|live|update|exclusive|watch)\s*[：:｜|–—-]\s*)",
            )
            .ok()
        })
        .as_ref()
    else {
        return text.trim().to_string();
    };
    let mut clean = text.trim();
    while let Some(m) = re.find(clean) {
        if m.end() == 0 {
            break;
        }
        clean = clean[m.end()..].trim_start();
    }
    clean.to_string()
}

/// Normalize text for clustering: NFKD, strip combining marks, unify dashes/quotes,
/// expand uppercase country/org acronyms before lowercasing.
#[must_use]
pub fn normalize_clustering_text(text: &str) -> String {
    static RE_US_DOT: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_USA: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_WHO: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_UK: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_EU: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_UN: OnceLock<Option<Regex>> = OnceLock::new();
    static RE_MARKS: OnceLock<Option<Regex>> = OnceLock::new();

    let nfkd: String = text.nfkd().collect();
    let stripped = strip_wire_boilerplate(&nfkd);

    let without_marks = match RE_MARKS
        .get_or_init(|| Regex::new(r"\p{M}").ok())
        .as_ref()
    {
        Some(re) => re.replace_all(&stripped, "").into_owned(),
        None => stripped,
    };

    let mut s = String::with_capacity(without_marks.len());
    for ch in without_marks.chars() {
        match ch {
            '‐' | '‑' | '‒' | '–' | '—' | '―' | '−' | '﹘' | '﹣' | '－' => s.push('-'),
            '‘' | '’' | '“' | '”' => {}
            _ => s.push(ch),
        }
    }

    let apply = |input: String, cell: &OnceLock<Option<Regex>>, pat: &str, rep: &str| -> String {
        match cell.get_or_init(|| Regex::new(pat).ok()).as_ref() {
            Some(re) => re.replace_all(&input, rep).into_owned(),
            None => input,
        }
    };

    s = apply(s, &RE_US_DOT, r"\bU\.S\.(?:A\.)?", " united states ");
    s = apply(s, &RE_USA, r"\bUSA?\b", " united states ");
    s = apply(s, &RE_WHO, r"\bWHO\b", " world health organization ");
    s = apply(s, &RE_UK, r"\bUK\b", " united kingdom ");
    s = apply(s, &RE_EU, r"\bEU\b", " european union ");
    s = apply(s, &RE_UN, r"\bUN\b", " united nations ");

    s.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

/// Resolve cross-lingual aliases for an entity query using `BILINGUAL_ENTITY_GROUPS`.
#[must_use]
pub fn resolve_entity_aliases(entity: &str) -> Vec<String> {
    let needle = entity.trim().to_lowercase();
    if needle.is_empty() {
        return Vec::new();
    }
    let mut out = vec![entity.trim().to_string()];
    let mut seen = HashSet::new();
    seen.insert(needle.clone());
    for group in BILINGUAL_ENTITY_GROUPS {
        let mut all_aliases = Vec::with_capacity(
            1 + group.en_aliases.len()
                + group.zh_aliases.len()
                + group.ja_aliases.len()
                + group.ko_aliases.len(),
        );
        all_aliases.push(group.id);
        all_aliases.extend_from_slice(group.en_aliases);
        all_aliases.extend_from_slice(group.zh_aliases);
        all_aliases.extend_from_slice(group.ja_aliases);
        all_aliases.extend_from_slice(group.ko_aliases);
        let matched = all_aliases.iter().any(|a| {
            let low = a.to_lowercase();
            low == needle || low.contains(&needle)
        });
        if matched {
            for a in all_aliases {
                let trimmed = a.trim();
                if !trimmed.is_empty() && seen.insert(trimmed.to_lowercase()) {
                    out.push(trimmed.to_string());
                }
            }
        }
    }
    out
}
