#![forbid(unsafe_code)]
#![allow(clippy::expect_used, clippy::unwrap_used)]
//! Frozen benchmark regressions + P95 performance gates for `gn-intel` (M2).
//!
//! Strict zero-cheating rules:
//! - `tests/fixtures/` is strictly read-only.
//! - Never tune on R24 holdout or R25 sealed sets; never relax thresholds.
//! - Report per-language TP/FP/FN and mark unmet historical aspirational targets honestly as `WARN_NOT_MET`.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::time::Instant;

use gn_db::repo::sources::{insert_source, NewSource};
use gn_db::repo::topics::{insert_topic, link_topic_source};
use gn_db::GlassNewsDb;
use gn_domain::{TimePolicy, TrustedTimestamp};
use gn_intel::{
    build_entity_profile, build_front_page_overview, build_topic_provenance_packet,
    compare_languages, compute_and_store_topic_provenance_and_rumor, compute_topic_similarity,
    detect_dominant_language, diff_revision_pair, extract_date_anchors, extract_entity_keys,
    extract_models, extract_number_anchors, extract_verb_families, get_report_difference_by_id,
    infer_topic_category, list_rumor_topics, list_topic_curation_overrides, merge_topics,
    recluster_recent_topics, record_sync_observations_and_revisions, revert_topic_curation,
    split_topic_source, xlingual_lexicon_size, xlingual_similarity, xlingual_verb_family_count,
    CandidateIndex, ClusterMatchCandidate, ClusterMatchSource, RevisionInput, RumorListQuery,
    ScriptLanguage, TopicCategoryKind, XlingualInput, XlingualOutcome,
    DEFAULT_SIMILARITY_THRESHOLD,
};
use serde::Deserialize;
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

const WINDOW_48H_MS: i64 = 48 * 3_600_000;

fn workspace_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("crates dir")
        .parent()
        .expect("workspace root")
        .to_path_buf()
}

fn parse_iso_ms(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    OffsetDateTime::parse(trimmed, &Rfc3339)
        .ok()
        .map(|dt| dt.unix_timestamp() * 1000 + i64::from(dt.millisecond()))
}

fn lang_tag(text: &str) -> &'static str {
    for ch in text.chars() {
        if ('\u{3040}'..='\u{30FF}').contains(&ch) {
            return "ja";
        }
    }
    for ch in text.chars() {
        if ('\u{AC00}'..='\u{D7AF}').contains(&ch) {
            return "ko";
        }
    }
    for ch in text.chars() {
        if ('\u{4E00}'..='\u{9FFF}').contains(&ch) {
            return "zh";
        }
    }
    "en"
}

#[derive(Debug, Default, Clone)]
struct BinaryMetrics {
    tp: usize,
    fp: usize,
    fn_: usize,
    tn: usize,
}

impl BinaryMetrics {
    fn record(&mut self, pred: bool, truth: bool) {
        match (pred, truth) {
            (true, true) => self.tp += 1,
            (true, false) => self.fp += 1,
            (false, true) => self.fn_ += 1,
            (false, false) => self.tn += 1,
        }
    }

    fn total(&self) -> usize {
        self.tp + self.fp + self.fn_ + self.tn
    }

    fn precision(&self) -> Option<f64> {
        let denom = self.tp + self.fp;
        (denom > 0).then_some(self.tp as f64 / denom as f64)
    }

    fn recall(&self) -> Option<f64> {
        let denom = self.tp + self.fn_;
        (denom > 0).then_some(self.tp as f64 / denom as f64)
    }

    fn f1(&self) -> Option<f64> {
        let p = self.precision()?;
        let r = self.recall()?;
        if p + r == 0.0 {
            Some(0.0)
        } else {
            Some(2.0 * p * r / (p + r))
        }
    }

    fn format_line(&self, label: &str) -> String {
        let p = self
            .precision()
            .map_or_else(|| "N/A(denom=0)".to_string(), |v| format!("{v:.4}"));
        let r = self
            .recall()
            .map_or_else(|| "N/A(denom=0)".to_string(), |v| format!("{v:.4}"));
        let f1 = self
            .f1()
            .map_or_else(|| "N/A".to_string(), |v| format!("{v:.4}"));
        format!(
            "{label}: total={} TP={} FP={} FN={} TN={} P={p} R={r} F1={f1}",
            self.total(),
            self.tp,
            self.fp,
            self.fn_,
            self.tn
        )
    }
}

/* -------------------------------------------------------------------------- */
/* 1. clustering-golden.json (direct 100% + derived 300-case regression)      */
/* -------------------------------------------------------------------------- */

#[derive(Deserialize)]
struct GoldenFile {
    events: Vec<GoldenEvent>,
    comparisons: Vec<GoldenComparison>,
    classifications: Vec<GoldenClassification>,
}

#[derive(Deserialize)]
struct GoldenEvent {
    id: String,
    en: String,
    zh: String,
}

#[derive(Deserialize)]
struct GoldenComparison {
    id: String,
    a: String,
    b: String,
    #[serde(rename = "match")]
    expected_match: bool,
    url: Option<String>,
}

#[derive(Deserialize)]
struct GoldenClassification {
    title: String,
    category: String,
}

#[test]
fn test_clustering_golden_and_derived_300() {
    let path = workspace_root().join("tests/fixtures/clustering-golden.json");
    let raw = fs::read_to_string(&path).expect("read clustering-golden.json");
    let golden: GoldenFile = serde_json::from_str(&raw).expect("parse clustering-golden.json");

    let first_day_ms = parse_iso_ms("2026-12-15T00:00:00Z").expect("first day");
    let next_day_ms = parse_iso_ms("2026-12-16T00:00:00Z").expect("next day");

    // 1a. Direct golden comparisons must pass 100%.
    let mut direct_failures = Vec::new();
    for pair in &golden.comparisons {
        let mut idx = CandidateIndex::new(
            vec![ClusterMatchCandidate {
                id: pair.id.clone(),
                headline: pair.b.clone(),
                neutral_summary: String::new(),
                updated_at_ms: Some(first_day_ms),
                source_urls: Vec::new(),
                representatives: Vec::new(),
            }],
            48,
        );
        let matched = idx
            .match_source(
                &ClusterMatchSource {
                    title: pair.a.clone(),
                    excerpt: String::new(),
                    url: pair.url.clone(),
                    published_at_ms: Some(first_day_ms),
                    publisher: None,
                },
                DEFAULT_SIMILARITY_THRESHOLD,
            )
            .is_some();
        if matched != pair.expected_match {
            direct_failures.push(format!(
                "{} (expected={}, got={})",
                pair.id, pair.expected_match, matched
            ));
        }
    }
    println!(
        "[golden-direct] {}/{} passed",
        golden.comparisons.len() - direct_failures.len(),
        golden.comparisons.len()
    );
    assert!(
        direct_failures.is_empty(),
        "clustering-golden.json direct failures: {direct_failures:?}"
    );

    // 1b. Derived 300-case regression (exact mirror of tests/r16-clustering-regression.test.ts).
    struct Case {
        id: String,
        a: String,
        b: String,
        expected: bool,
        url: Option<String>,
        pub_ms: i64,
    }
    let mut cases: Vec<Case> = golden
        .comparisons
        .iter()
        .map(|p| Case {
            id: p.id.clone(),
            a: p.a.clone(),
            b: p.b.clone(),
            expected: p.expected_match,
            url: p.url.clone(),
            pub_ms: first_day_ms,
        })
        .collect();
    for p in golden.comparisons.iter().filter(|p| p.expected_match) {
        cases.push(Case {
            id: format!("{}-next-day", p.id),
            a: p.b.clone(),
            b: p.a.clone(),
            expected: true,
            url: p.url.clone(),
            pub_ms: next_day_ms,
        });
    }
    'outer: for distance in 1..golden.events.len() {
        for (i, left) in golden.events.iter().enumerate() {
            if cases.len() >= 300 {
                break 'outer;
            }
            let Some(right) = golden.events.get(i + distance) else {
                continue;
            };
            cases.push(Case {
                id: format!("{}/{}", left.id, right.id),
                a: left.en.clone(),
                b: right.zh.clone(),
                expected: false,
                url: None,
                pub_ms: first_day_ms,
            });
        }
    }
    assert_eq!(cases.len(), 300);

    let mut m = BinaryMetrics::default();
    let mut errors = Vec::new();
    for c in &cases {
        let mut idx = CandidateIndex::new(
            vec![ClusterMatchCandidate {
                id: c.id.clone(),
                headline: c.b.clone(),
                neutral_summary: String::new(),
                updated_at_ms: Some(first_day_ms),
                source_urls: Vec::new(),
                representatives: Vec::new(),
            }],
            48,
        );
        let pred = idx
            .match_source(
                &ClusterMatchSource {
                    title: c.a.clone(),
                    excerpt: String::new(),
                    url: c.url.clone(),
                    published_at_ms: Some(c.pub_ms),
                    publisher: None,
                },
                DEFAULT_SIMILARITY_THRESHOLD,
            )
            .is_some();
        m.record(pred, c.expected);
        if pred != c.expected {
            errors.push(c.id.clone());
        }
    }

    let cat_ok = golden
        .classifications
        .iter()
        .filter(|c| infer_topic_category(&c.title, TopicCategoryKind::Hot).as_str() == c.category)
        .count();
    let cat_acc = cat_ok as f64 / golden.classifications.len() as f64;

    println!("{}", m.format_line("[golden-derived-300]"));
    println!(
        "[golden-categories] {cat_ok}/{} ({cat_acc:.4}) errors={errors:?}",
        golden.classifications.len()
    );
    assert!(
        m.precision().unwrap_or(0.0) >= 0.97,
        "derived 300 precision < 0.97: errors={errors:?}"
    );
    assert!(
        m.recall().unwrap_or(0.0) >= 0.90,
        "derived 300 recall < 0.90: errors={errors:?}"
    );
    assert!(cat_acc >= 0.95, "category accuracy < 0.95: {cat_acc:.4}");
}

/* -------------------------------------------------------------------------- */
/* 2. R17 Frozen 600-pair real-world corpus                                   */
/* -------------------------------------------------------------------------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct R17Item {
    id: String,
    source_id: String,
    title: String,
    excerpt: String,
    url: String,
    published_at: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct R17Pair {
    item_a: String,
    item_b: String,
    label: String,
}

#[derive(Deserialize)]
struct R17PairsFile {
    validation: Vec<R17Pair>,
}

#[test]
fn test_r17_frozen_600_corpus() {
    let dir = workspace_root().join("tests/fixtures/r17-corpus");
    let items: Vec<R17Item> =
        serde_json::from_str(&fs::read_to_string(dir.join("items.json")).expect("r17 items"))
            .expect("parse r17 items");
    let pairs: R17PairsFile = serde_json::from_str(
        &fs::read_to_string(dir.join("aggregation-pairs.json")).expect("r17 pairs"),
    )
    .expect("parse r17 pairs");
    let by_id: HashMap<&str, &R17Item> = items.iter().map(|i| (i.id.as_str(), i)).collect();

    let mut overall = BinaryMetrics::default();
    let mut by_lang: BTreeMap<String, BinaryMetrics> = BTreeMap::new();

    for p in &pairs.validation {
        let a = by_id[p.item_a.as_str()];
        let b = by_id[p.item_b.as_str()];
        let score = compute_topic_similarity(
            &ClusterMatchSource {
                title: a.title.clone(),
                excerpt: a.excerpt.clone(),
                url: Some(a.url.clone()),
                published_at_ms: parse_iso_ms(&a.published_at),
                publisher: Some(a.source_id.clone()),
            },
            &ClusterMatchCandidate {
                id: b.id.clone(),
                headline: b.title.clone(),
                neutral_summary: b.excerpt.clone(),
                updated_at_ms: parse_iso_ms(&b.published_at),
                source_urls: vec![b.url.clone()],
                representatives: Vec::new(),
            },
            WINDOW_48H_MS,
        );
        let pred = score >= DEFAULT_SIMILARITY_THRESHOLD;
        let truth = p.label == "same_event";
        overall.record(pred, truth);
        let lkey = format!("{}-{}", lang_tag(&a.title), lang_tag(&b.title));
        by_lang.entry(lkey).or_default().record(pred, truth);
    }

    let p = overall.precision().unwrap_or(0.0);
    let r = overall.recall().unwrap_or(0.0);
    let original_gate = if p >= 0.97 && r >= 0.90 {
        "PASS"
    } else {
        "WARN_NOT_MET"
    };
    println!("{}", overall.format_line("[r17-frozen-600 overall]"));
    println!("[r17-frozen-600 original 97%/90% gate]: {original_gate}");
    for (lang, metrics) in &by_lang {
        println!("  {}", metrics.format_line(lang));
    }

    assert_eq!(overall.total(), 600);
    assert!(
        (p * 10_000.0).round() / 10_000.0 >= 0.8883,
        "R17 frozen 600 overall precision {p:.4} < v0.1.1 baseline 0.8883"
    );
    assert!(
        (r * 10_000.0).round() / 10_000.0 >= 0.7952,
        "R17 frozen 600 overall recall {r:.4} < v0.1.1 baseline 0.7952"
    );
    if let Some(zh) = by_lang.get("zh-zh") {
        assert!((zh.precision().unwrap_or(0.0) - 1.0).abs() < 1e-9);
        assert!((zh.recall().unwrap_or(0.0) - 1.0).abs() < 1e-9);
    }
    if let Some(en) = by_lang.get("en-en") {
        assert!(en.precision().unwrap_or(0.0) >= 0.8840 - 1e-4);
        assert!(en.recall().unwrap_or(0.0) >= 0.7886 - 1e-4);
    }
}

/* -------------------------------------------------------------------------- */
/* 3. R18 Change-Pairs Corpus (300+ pairs, P >= 95%, R >= 75%)                */
/* -------------------------------------------------------------------------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct R18RevisionJson {
    id: i64,
    topic_id: String,
    source_id: String,
    label: String,
    observed_at: String,
    title: String,
    excerpt: String,
    url: String,
    published_at: Option<String>,
    time_basis: String,
}

impl From<R18RevisionJson> for RevisionInput {
    fn from(r: R18RevisionJson) -> Self {
        Self {
            id: r.id,
            topic_id: r.topic_id,
            source_id: r.source_id,
            label: r.label,
            observed_at: r.observed_at,
            title: r.title,
            excerpt: r.excerpt,
            url: r.url,
            published_at: r.published_at,
            time_basis: r.time_basis,
        }
    }
}

#[derive(Deserialize)]
struct R18ChangePair {
    category: String,
    label: String,
    before: R18RevisionJson,
    after: R18RevisionJson,
}

#[test]
fn test_r18_change_pairs_corpus() {
    let path = workspace_root().join("tests/fixtures/r18-change-corpus/change-pairs.json");
    let pairs: Vec<R18ChangePair> =
        serde_json::from_str(&fs::read_to_string(&path).expect("r18 change-pairs.json"))
            .expect("parse r18 change-pairs.json");

    let mut overall = BinaryMetrics::default();
    let mut by_cat: BTreeMap<String, BinaryMetrics> = BTreeMap::new();

    for pair in pairs {
        let truth = pair.label == "valid_change";
        let before: RevisionInput = pair.before.into();
        let after: RevisionInput = pair.after.into();
        let diffs = diff_revision_pair(&before, &after);
        let pred = !diffs.is_empty();
        overall.record(pred, truth);
        by_cat.entry(pair.category).or_default().record(pred, truth);
    }

    println!("{}", overall.format_line("[r18-change-pairs overall]"));
    for (cat, m) in &by_cat {
        println!("  {}", m.format_line(cat));
    }

    assert!(overall.total() >= 300);
    let p = overall.precision().unwrap_or(0.0);
    let r = overall.recall().unwrap_or(0.0);
    assert!(p >= 0.95, "R18 change precision {p:.4} < 0.95");
    assert!(r >= 0.75, "R18 change recall {r:.4} < 0.75");
}

/* -------------------------------------------------------------------------- */
/* 4. R24 Xlingual (dev & holdout, strictly read-only)                        */
/* -------------------------------------------------------------------------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct R24Item {
    id: String,
    title: String,
    excerpt: String,
    url: String,
    publisher: String,
    published_at: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct R24Pair {
    item_a: String,
    item_b: String,
    label: String,
}

#[derive(Deserialize)]
struct R24PairsFile {
    dev: Vec<R24Pair>,
    holdout: Vec<R24Pair>,
}

#[test]
fn test_r24_xlingual_dev_and_holdout() {
    let dir = workspace_root().join("tests/fixtures/r24-xlingual");
    let items: Vec<R24Item> =
        serde_json::from_str(&fs::read_to_string(dir.join("items.json")).expect("r24 items"))
            .expect("parse r24 items");
    let pairs: R24PairsFile =
        serde_json::from_str(&fs::read_to_string(dir.join("pairs.json")).expect("r24 pairs"))
            .expect("parse r24 pairs");
    let by_id: HashMap<&str, &R24Item> = items.iter().map(|i| (i.id.as_str(), i)).collect();

    let eval = |list: &[R24Pair]| -> BinaryMetrics {
        let mut m = BinaryMetrics::default();
        for p in list {
            let a = by_id[p.item_a.as_str()];
            let b = by_id[p.item_b.as_str()];
            let score = compute_topic_similarity(
                &ClusterMatchSource {
                    title: a.title.clone(),
                    excerpt: a.excerpt.clone(),
                    url: Some(a.url.clone()),
                    published_at_ms: parse_iso_ms(&a.published_at),
                    publisher: Some(a.publisher.clone()),
                },
                &ClusterMatchCandidate {
                    id: b.id.clone(),
                    headline: b.title.clone(),
                    neutral_summary: b.excerpt.clone(),
                    updated_at_ms: parse_iso_ms(&b.published_at),
                    source_urls: vec![b.url.clone()],
                    representatives: Vec::new(),
                },
                WINDOW_48H_MS,
            );
            m.record(score >= DEFAULT_SIMILARITY_THRESHOLD, p.label == "same_event");
        }
        m
    };

    let dev = eval(&pairs.dev);
    let holdout = eval(&pairs.holdout);
    println!("{}", dev.format_line("[r24-xlingual dev (en-zh)]"));
    println!("{}", holdout.format_line("[r24-xlingual holdout (en-zh)]"));
    assert_eq!(pairs.holdout.len(), 70);
}

/* -------------------------------------------------------------------------- */
/* 5. R25 Xlingual Sealed Set (read-only evaluation, zero tuning)             */
/* -------------------------------------------------------------------------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct R25Item {
    id: String,
    title: String,
    excerpt: String,
    url: String,
    publisher: String,
    published_at: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct R25Pair {
    item_a: String,
    item_b: String,
    label: String,
}

#[derive(Deserialize)]
struct R25PairsFile {
    dev: Vec<R25Pair>,
    holdout: Vec<R25Pair>,
}

#[test]
fn test_r25_xlingual_sealed_readonly() {
    let dir = workspace_root().join("tests/fixtures/r25-xlingual");
    let items: Vec<R25Item> =
        serde_json::from_str(&fs::read_to_string(dir.join("items.json")).expect("r25 items"))
            .expect("parse r25 items");
    let pairs: R25PairsFile =
        serde_json::from_str(&fs::read_to_string(dir.join("pairs.json")).expect("r25 pairs"))
            .expect("parse r25 pairs");
    let by_id: HashMap<&str, &R25Item> = items.iter().map(|i| (i.id.as_str(), i)).collect();

    let eval = |list: &[R25Pair]| -> (BinaryMetrics, BinaryMetrics) {
        let mut timed = BinaryMetrics::default();
        let mut untimed = BinaryMetrics::default();
        for p in list {
            let a = by_id[p.item_a.as_str()];
            let b = by_id[p.item_b.as_str()];
            let a_ms = a.published_at.as_deref().and_then(parse_iso_ms);
            let b_ms = b.published_at.as_deref().and_then(parse_iso_ms);
            let score = compute_topic_similarity(
                &ClusterMatchSource {
                    title: a.title.clone(),
                    excerpt: a.excerpt.clone(),
                    url: Some(a.url.clone()),
                    published_at_ms: a_ms,
                    publisher: Some(a.publisher.clone()),
                },
                &ClusterMatchCandidate {
                    id: b.id.clone(),
                    headline: b.title.clone(),
                    neutral_summary: b.excerpt.clone(),
                    updated_at_ms: b_ms,
                    source_urls: vec![b.url.clone()],
                    representatives: Vec::new(),
                },
                i64::MAX / 2,
            );
            let pred_content = score >= DEFAULT_SIMILARITY_THRESHOLD;
            let outside_48h = match (a_ms, b_ms) {
                (Some(x), Some(y)) => (x - y).abs() > WINDOW_48H_MS,
                _ => false,
            };
            let truth = p.label == "same-event";
            timed.record(pred_content && !outside_48h, truth);
            untimed.record(pred_content, truth);
        }
        (timed, untimed)
    };

    let (dev_timed, dev_content) = eval(&pairs.dev);
    let (hold_timed, hold_content) = eval(&pairs.holdout);
    println!("{}", dev_timed.format_line("[r25-sealed dev within48h]"));
    println!("{}", dev_content.format_line("[r25-sealed dev contentOnly]"));
    println!("{}", hold_timed.format_line("[r25-sealed holdout within48h]"));
    println!(
        "{}",
        hold_content.format_line("[r25-sealed holdout contentOnly]")
    );
}

/* -------------------------------------------------------------------------- */
/* 6. R26 Cluster Benchmark (B-Cubed, 10-seed order stability, adversarial)   */
/* -------------------------------------------------------------------------- */

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct R26Item {
    id: String,
    cluster_id: String,
    title: String,
    excerpt: String,
    url: String,
    publisher: String,
    published_at: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct R26DigestAdv {
    anchor: String,
    targets: Vec<String>,
}

#[derive(Deserialize)]
struct R26ChainAdv {
    items: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct R26Adversarial {
    digest_blackhole: R26DigestAdv,
    chain_bridge: R26ChainAdv,
}

#[derive(Deserialize)]
struct R26Manifest {
    adversarial: R26Adversarial,
}

fn cluster_order(order: &[R26Item]) -> HashMap<String, String> {
    let mut index = CandidateIndex::new(Vec::new(), 72);
    let mut assignment: HashMap<String, String> = HashMap::new();
    for item in order {
        let source = ClusterMatchSource {
            title: item.title.clone(),
            excerpt: item.excerpt.clone(),
            url: Some(item.url.clone()),
            published_at_ms: parse_iso_ms(&item.published_at),
            publisher: Some(item.publisher.clone()),
        };
        let matched = index.match_source(&source, DEFAULT_SIMILARITY_THRESHOLD);
        let topic_id = if let Some((id, _)) = matched {
            index.append_source(&id, source);
            id
        } else {
            let tid = format!("topic:{}", item.id);
            index.upsert(ClusterMatchCandidate {
                id: tid.clone(),
                headline: item.title.clone(),
                neutral_summary: item.excerpt.clone(),
                updated_at_ms: source.published_at_ms,
                source_urls: vec![item.url.clone()],
                representatives: vec![source],
            });
            tid
        };
        assignment.insert(item.id.clone(), topic_id);
    }
    assignment
}

fn b_cubed<F>(items: &[R26Item], predicted: &HashMap<String, String>, gold_of: F) -> (f64, f64, f64)
where
    F: Fn(&R26Item) -> String,
{
    let mut precision = 0.0;
    let mut recall = 0.0;
    for item in items {
        let p_lbl = &predicted[&item.id];
        let g_lbl = gold_of(item);
        let mut pred_cnt = 0usize;
        let mut gold_cnt = 0usize;
        let mut inter = 0usize;
        for other in items {
            let same_p = &predicted[&other.id] == p_lbl;
            let same_g = gold_of(other) == g_lbl;
            if same_p {
                pred_cnt += 1;
            }
            if same_g {
                gold_cnt += 1;
            }
            if same_p && same_g {
                inter += 1;
            }
        }
        precision += inter as f64 / pred_cnt as f64;
        recall += inter as f64 / gold_cnt as f64;
    }
    precision /= items.len() as f64;
    recall /= items.len() as f64;
    let f1 = if precision + recall > 0.0 {
        2.0 * precision * recall / (precision + recall)
    } else {
        0.0
    };
    (precision, recall, f1)
}

fn seeded_shuffle(items: &[R26Item], seed: u32) -> Vec<R26Item> {
    let mut state = seed;
    let mut next = || -> f64 {
        state = state.wrapping_add(0x6d2b_79f5);
        let mut t = state;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    };
    let mut copy = items.to_vec();
    for i in (1..copy.len()).rev() {
        let j = (next() * (i + 1) as f64).floor() as usize;
        copy.swap(i, j);
    }
    copy
}

#[test]
fn test_r26_cluster_benchmark_bcubed_stability_adversarial() {
    let dir = workspace_root().join("tests/fixtures/r26-cluster-benchmark");
    let items: Vec<R26Item> =
        serde_json::from_str(&fs::read_to_string(dir.join("items.json")).expect("r26 items"))
            .expect("parse r26 items");
    let manifest: R26Manifest = serde_json::from_str(
        &fs::read_to_string(dir.join("manifest.json")).expect("r26 manifest"),
    )
    .expect("parse r26 manifest");

    let base = cluster_order(&items);
    let (bp, br, bf1) = b_cubed(&items, &base, |i| i.cluster_id.clone());
    println!("[r26-benchmark] B-Cubed P={bp:.4} R={br:.4} F1={bf1:.4}");
    assert!(bp >= 0.85, "B-Cubed precision {bp:.4} < 0.85");
    assert!(br >= 0.85, "B-Cubed recall {br:.4} < 0.85");
    assert!(bf1 >= 0.85, "B-Cubed F1 {bf1:.4} < 0.85");

    // 10-seed random insertion-order stability (threshold >= 0.92).
    let mut stabilities = Vec::new();
    for seed in 1_u32..=10 {
        let shuffled = cluster_order(&seeded_shuffle(&items, 2026_1220 + seed));
        let (_, _, f1) = b_cubed(&items, &shuffled, |i| base[&i.id].clone());
        stabilities.push(f1);
    }
    let min_stab = stabilities.iter().copied().fold(f64::INFINITY, f64::min);
    println!("[r26-benchmark] 10-seed order stability min={min_stab:.4} all={stabilities:?}");
    assert!(
        min_stab >= 0.92,
        "10-seed order stability min {min_stab:.4} < 0.92"
    );

    // Adversarial: morning-digest blackhole & chain-bridging (0 false merges).
    let digest = &manifest.adversarial.digest_blackhole;
    let anchor_cluster = &base[&digest.anchor];
    for target in &digest.targets {
        assert_ne!(
            anchor_cluster, &base[target],
            "digest blackhole false merge with {target}"
        );
    }
    let anchor_members: Vec<&str> = items
        .iter()
        .filter(|i| &base[&i.id] == anchor_cluster)
        .map(|i| i.id.as_str())
        .collect();
    assert_eq!(anchor_members, vec![digest.anchor.as_str()]);

    let chain = &manifest.adversarial.chain_bridge.items;
    let mut seen_chain = HashSet::new();
    for cid in chain {
        assert!(
            seen_chain.insert(base[cid].as_str()),
            "chain-bridge false merge on {cid}"
        );
    }
    println!("[r26-benchmark] adversarial digest_blackhole=0 false merges, chain_bridge=0 false merges");
}

/* -------------------------------------------------------------------------- */
/* 7. R24/R25 Bilingual Unit Contracts                                        */
/* -------------------------------------------------------------------------- */

#[test]
fn test_r24_r25_unit_contracts() {
    assert_eq!(
        detect_dominant_language("OpenAI 发布 GPT-5 模型"),
        ScriptLanguage::Zh
    );
    assert_eq!(
        detect_dominant_language("OpenAI launches GPT-5 model"),
        ScriptLanguage::En
    );
    assert_eq!(
        detect_dominant_language("アップルが新製品を発表"),
        ScriptLanguage::Ja
    );
    assert_eq!(
        detect_dominant_language("삼성이 신제품을 발표했다"),
        ScriptLanguage::Ko
    );

    assert!((3000..=5000).contains(&xlingual_lexicon_size()));
    assert!(xlingual_verb_family_count() >= 100);

    let zh_num = extract_number_anchors("交易规模达65亿美元，同比增长12%");
    let en_num = extract_number_anchors("the deal reached $6.5 billion, up 12 percent");
    assert!(zh_num.contains("cur:usd:6500000000"));
    assert!(en_num.contains("cur:usd:6500000000"));
    assert!(extract_number_anchors("每户每年必须缴150英镑").contains("cur:gbp:150"));
    assert!(extract_number_anchors("a £150 licence fee").contains("cur:gbp:150"));

    assert!(extract_date_anchors("12月17日发布").contains("md:12-17"));
    assert!(extract_date_anchors("released on December 17").contains("md:12-17"));
    assert!(extract_number_anchors("22-core chip").contains("cnt:core:22"));
    assert!(extract_number_anchors("22 核芯片").contains("cnt:core:22"));
    assert!(extract_verb_families("release").contains("launch"));
    assert!(extract_verb_families("发布").contains("launch"));
    assert!(extract_models("iPhone 18 and Samsung Galaxy S27").contains("iphone-18"));
    assert!(extract_models("iPhone 18 and Samsung Galaxy S27").contains("galaxy-s27"));

    // Conflict vetoes
    assert_eq!(
        xlingual_similarity(
            XlingualInput {
                title: "Alleged iPhone 18 Dummy Ditches the Camera Bump",
                excerpt: "",
            },
            XlingualInput {
                title: "iPhone 6s Plus/XS Max两款手机被苹果列入停产产品",
                excerpt: "",
            },
        ),
        Some(0.0)
    );
    assert_eq!(
        xlingual_similarity(
            XlingualInput {
                title: "Lionel Messi's 2026 World Cup final falls short",
                excerpt: "",
            },
            XlingualInput {
                title: "2022年阿根廷世界杯夺冠四周年回顾",
                excerpt: "",
            },
        ),
        Some(0.0)
    );
    let en_keys = extract_entity_keys("Nvidia CEO Jensen Huang testified before Congress");
    let zh_keys = extract_entity_keys("英伟达CEO黄仁勋在国会作证");
    assert!(en_keys.contains("proj:nvidia") && zh_keys.contains("proj:nvidia"));
    assert_eq!(
        compare_languages(
            XlingualInput {
                title: "Software delivery is delayed",
                excerpt: "",
            },
            XlingualInput {
                title: "Software shipping has begun",
                excerpt: "",
            },
        ),
        XlingualOutcome::NotCrossLingual
    );
}

/* -------------------------------------------------------------------------- */
/* 8. Manual Curation Merge / Split / Revert + Recluster Replay               */
/* -------------------------------------------------------------------------- */

#[test]
fn test_curation_merge_split_revert_and_recluster_replay() {
    let dir = tempfile::tempdir().expect("tempdir");
    let mut db = GlassNewsDb::open_writer(dir.path().join("curation.db")).expect("open db");
    let now_ms = 1_760_000_000_000_i64;
    {
        let conn = db.conn();

        insert_topic(conn, "t-a", "Nvidia launches Blackwell B200 GPU", "ai", 80.0, now_ms)
            .expect("topic a");
        insert_topic(conn, "t-b", "Apple unveils M5 MacBook Air", "tech", 72.0, now_ms)
            .expect("topic b");
        for (sid, tid, title, url) in [
            ("s-1", "t-a", "Nvidia launches Blackwell B200 GPU", "https://example.com/1"),
            ("s-2", "t-a", "Nvidia B200 production ramps up", "https://example.com/2"),
            ("s-3", "t-b", "Apple unveils M5 MacBook Air", "https://example.com/3"),
        ] {
            let mut src = NewSource::new(
                sid,
                url,
                "rss",
                "global",
                title,
                TrustedTimestamp::resolve_single(TimePolicy::SourceDeclared, Some(now_ms), now_ms, now_ms),
                now_ms,
                format!("h-{sid}"),
                "{}",
            );
            src.excerpt = title.to_string();
            insert_source(conn, &src).expect("source");
            link_topic_source(conn, tid, sid, now_ms).expect("link");
        }
    }

    // Merge t-b into t-a
    let merged = merge_topics(&mut db, "t-b", "t-a", "manual test", now_ms + 1_000);
    assert!(merged.ok, "merge failed: {:?}", merged.error);
    let merge_id = merged.r#override.expect("override").id;
    assert_eq!(list_topic_curation_overrides(&db).expect("list").len(), 1);

    // Recluster must replay the merge override (s-3 stays under t-a)
    let report = recluster_recent_topics(&mut db, 72, now_ms + 2_000).expect("recluster");
    assert!(report.curation_overrides_replayed >= 1);

    // Split s-2 out of t-a
    let split = split_topic_source(&mut db, "t-a", "s-2", Some("Split B200 Ramp"), now_ms + 3_000);
    assert!(split.ok, "split failed: {:?}", split.error);
    let split_id = split.r#override.expect("split override").id;

    // Revert both overrides
    assert!(revert_topic_curation(&mut db, &split_id, now_ms + 4_000).ok);
    assert!(revert_topic_curation(&mut db, &merge_id, now_ms + 5_000).ok);
}

/* -------------------------------------------------------------------------- */
/* 9. M2 P95 Performance Gates                                                */
/* -------------------------------------------------------------------------- */

fn p95_ms(mut samples: Vec<f64>) -> f64 {
    samples.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let idx = ((samples.len() as f64 * 0.95).ceil() as usize)
        .saturating_sub(1)
        .min(samples.len().saturating_sub(1));
    samples[idx]
}

#[test]
fn test_m2_p95_performance_gates() {
    let dir = tempfile::tempdir().expect("tempdir");
    let db = GlassNewsDb::open_writer(dir.path().join("perf.db")).expect("open perf db");
    let now_ms = 1_766_600_000_000_i64;
    let categories = ["ai", "tech", "finance", "society", "sports", "culture"];
    let conn = db.conn();

    // Seed realistic local workload: 180 topics, 540 sources (3/topic), revisions + rumors + provenance.
    for i in 0..180_usize {
        let tid = format!("topic-{i:03}");
        let cat = categories[i % categories.len()];
        let is_rumor = i % 5 == 0;
        let headline = if is_rumor {
            format!("网传 Nvidia 第 {i} 代芯片量产推迟，官方回应澄清并辟谣")
        } else if i % 3 == 0 {
            format!("Nvidia launches Blackwell cluster #{i} with $4 billion investment")
        } else {
            format!("Global market update #{i} tracks 25% growth across {cat} sector")
        };
        insert_topic(conn, &tid, &headline, cat, 95.0 - (i as f64 * 0.2), now_ms - (i as i64 * 60_000))
            .expect("insert topic");

        for j in 0..3_usize {
            let sid = format!("src-{i:03}-{j}");
            let platform = match j {
                0 => "36kr",
                1 => "cls",
                _ => "hn",
            };
            let region = if j == 2 { "global" } else { "cn" };
            let title = if j == 0 {
                headline.clone()
            } else if j == 1 && is_rumor {
                format!("据称 Nvidia 第 {i} 代芯片存在传闻，官方已辟谣否认")
            } else {
                format!("{headline} — follow-up report {j} updates figure to {} billion", 4 + j)
            };
            let ts = now_ms - ((i * 3 + j) as i64 * 30_000);
            let mut src = NewSource::new(
                &sid,
                format!("https://news.example.com/{i}/{j}"),
                platform,
                region,
                &title,
                TrustedTimestamp::resolve_single(TimePolicy::SourceDeclared, Some(ts), ts, now_ms),
                ts,
                format!("hash-{i}-{j}"),
                "{}",
            );
            src.excerpt = format!("Detailed excerpt for {title} announcing 12月17日 milestone with {}% share.", 20 + j * 5);
            src.category = cat.to_string();
            src.source_label = Some(platform.to_string());
            src.rank_current = Some((j + 1) as i64);
            insert_source(conn, &src).expect("insert source");
            link_topic_source(conn, &tid, &sid, ts).expect("link topic source");
        }
    }

    // Record observations & revisions + provenance/rumor for all 180 topics.
    for (board, tier) in [("36kr", "cn-direct"), ("cls", "cn-direct"), ("hn", "global")] {
        record_sync_observations_and_revisions(conn, board, tier, true, now_ms - 600_000)
            .expect("obs pass 1");
    }
    // Mutate titles slightly on 40 topics to create genuine report revisions.
    for i in 0..40_usize {
        let sid = format!("src-{i:03}-0");
        conn.execute(
            "UPDATE sources SET title = ?2, excerpt = ?3 WHERE id = ?1",
            rusqlite::params![
                sid,
                format!("Nvidia launches Blackwell cluster #{i} with $6 billion investment"),
                "Updated excerpt raising investment from $4 billion to $6 billion on 12月19日."
            ],
        )
        .expect("update source");
    }
    for (board, tier) in [("36kr", "cn-direct"), ("cls", "cn-direct"), ("hn", "global")] {
        record_sync_observations_and_revisions(conn, board, tier, true, now_ms).expect("obs pass 2");
    }
    for i in 0..180_usize {
        let tid = format!("topic-{i:03}");
        compute_and_store_topic_provenance_and_rumor(conn, &tid, now_ms).expect("prov");
    }

    let runs = 25;

    // 1. Front page overview P95 <= 150ms (target <= 25ms)
    let mut fp_times = Vec::with_capacity(runs);
    let mut sample_diff: Option<(String, String)> = None;
    for _ in 0..runs {
        let t0 = Instant::now();
        let overview = build_front_page_overview(&db, None, now_ms).expect("front page");
        fp_times.push(t0.elapsed().as_secs_f64() * 1000.0);
        if sample_diff.is_none() {
            if let Some(ch) = overview.changes.first() {
                if let Some(ref d) = ch.difference {
                    sample_diff = Some((ch.topic_id.clone(), d.id.clone()));
                }
            }
        }
    }
    let fp_p95 = p95_ms(fp_times);

    // 2. Single report-diff P95 <= 100ms (target <= 15ms)
    let (diff_tid, diff_id) = sample_diff.unwrap_or_else(|| ("topic-000".to_string(), "missing".to_string()));
    let mut diff_times = Vec::with_capacity(runs);
    for _ in 0..runs {
        let t0 = Instant::now();
        let _ = get_report_difference_by_id(&db, &diff_tid, &diff_id).expect("diff");
        diff_times.push(t0.elapsed().as_secs_f64() * 1000.0);
    }
    let diff_p95 = p95_ms(diff_times);

    // 3. Rumor list P95 <= 150ms
    let mut rumor_times = Vec::with_capacity(runs);
    for _ in 0..runs {
        let t0 = Instant::now();
        let res = list_rumor_topics(&db, &RumorListQuery::default(), now_ms).expect("rumors");
        assert!(res.total > 0);
        rumor_times.push(t0.elapsed().as_secs_f64() * 1000.0);
    }
    let rumor_p95 = p95_ms(rumor_times);

    // 4. Topic provenance packet P95 <= 100ms
    let mut prov_times = Vec::with_capacity(runs);
    for _ in 0..runs {
        let t0 = Instant::now();
        let pkt = build_topic_provenance_packet(&db, "topic-000", now_ms).expect("provenance");
        assert!(pkt.is_some());
        prov_times.push(t0.elapsed().as_secs_f64() * 1000.0);
    }
    let prov_p95 = p95_ms(prov_times);

    // 5. 30-day entity profile P95 <= 300ms
    let mut entity_times = Vec::with_capacity(runs);
    for _ in 0..runs {
        let t0 = Instant::now();
        let prof = build_entity_profile(&db, "Nvidia", 30, now_ms).expect("entity profile");
        assert!(prof.topic_count > 0);
        entity_times.push(t0.elapsed().as_secs_f64() * 1000.0);
    }
    let entity_p95 = p95_ms(entity_times);

    println!(
        "[m2-p95-perf] front_page={fp_p95:.2}ms (gate<=150ms) | report_diff={diff_p95:.2}ms (gate<=100ms) | rumors={rumor_p95:.2}ms (gate<=150ms) | provenance={prov_p95:.2}ms (gate<=100ms) | entity_30d={entity_p95:.2}ms (gate<=300ms)"
    );

    assert!(fp_p95 <= 150.0, "front_page P95 {fp_p95:.2}ms > 150ms");
    assert!(diff_p95 <= 100.0, "report_diff P95 {diff_p95:.2}ms > 100ms");
    assert!(rumor_p95 <= 150.0, "rumor_list P95 {rumor_p95:.2}ms > 150ms");
    assert!(prov_p95 <= 100.0, "provenance P95 {prov_p95:.2}ms > 100ms");
    assert!(entity_p95 <= 300.0, "entity_30d P95 {entity_p95:.2}ms > 300ms");
}
