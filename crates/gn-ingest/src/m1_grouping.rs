//! M1 lightweight deterministic 8-category classification (including the
//! dedicated `ai` circle and `sports`) and normalized-title topic grouping.
//!
//! Full R16–R26 cross-lingual/SimHash clustering lives in `gn-intel` (M2).

use std::collections::{BTreeMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::model::{NormalizedFeedItem, SourceCategory};
use crate::sources::helpers::sha256_hex;

/// AI-circle metadata computed purely deterministically (Zero-AI First).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AiCircleMetadata {
    pub is_ai_related: bool,
    pub ai_tags: Vec<String>,
}

/// M1 grouped topic output ready for persistence into `topics` & `topic_sources`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GroupedTopic {
    pub id: String,
    pub headline: String,
    pub neutral_summary: String,
    pub category: SourceCategory,
    pub is_ai_related: bool,
    pub heat_index: f64,
    pub source_ids: Vec<String>,
}

fn opt_re(slot: &'static OnceLock<Option<Regex>>, pattern: &'static str) -> Option<&'static Regex> {
    slot.get_or_init(|| Regex::new(pattern).ok()).as_ref()
}

fn tag_rules() -> &'static [(&'static str, &'static OnceLock<Option<Regex>>, &'static str)] {
    static R_OPENAI: OnceLock<Option<Regex>> = OnceLock::new();
    static R_ANTHROPIC: OnceLock<Option<Regex>> = OnceLock::new();
    static R_GOOGLE: OnceLock<Option<Regex>> = OnceLock::new();
    static R_XAI: OnceLock<Option<Regex>> = OnceLock::new();
    static R_DEEPSEEK: OnceLock<Option<Regex>> = OnceLock::new();
    static R_KIMI: OnceLock<Option<Regex>> = OnceLock::new();
    static R_CN_LABS: OnceLock<Option<Regex>> = OnceLock::new();
    static R_COMPUTE: OnceLock<Option<Regex>> = OnceLock::new();

    const RULES: &[(&str, &OnceLock<Option<Regex>>, &str)] = &[
        (
            "openai",
            &R_OPENAI,
            r"(?i)\b(?:openai|chatgpt|gpt(?:-[0-9a-z.]+)?|o1|o3|o4|sora|whisper|dall-?e|sam altman)\b|(?:奥特曼|奥尔特曼)",
        ),
        (
            "anthropic",
            &R_ANTHROPIC,
            r"(?i)\b(?:anthropic|claude(?:\s*[0-9.]+)?|dario amodei)\b",
        ),
        (
            "google",
            &R_GOOGLE,
            r"(?i)\b(?:deepmind|google\s+ai|gemini(?:\s*[0-9.]+)?|gemma(?:\s*[0-9.]+)?|alphafold|alphaproof|alphazero|synthid|veo|demis hassabis)\b|(?:谷歌\s*ai|深度思维)",
        ),
        (
            "xai",
            &R_XAI,
            r"(?i)\b(?:xai|x\.ai|grok(?:\s*[0-9.]+)?|colossus)\b",
        ),
        (
            "deepseek",
            &R_DEEPSEEK,
            r"(?i)\bdeepseek(?:-[a-z0-9.]+)?\b|(?:深度求索|梁文锋)",
        ),
        (
            "kimi",
            &R_KIMI,
            r"(?i)\b(?:kimi|moonshot(?:\s*ai)?)\b|(?:月之暗面|杨植麟)",
        ),
        (
            "cn-labs",
            &R_CN_LABS,
            r"(?i)\b(?:qwen|glm|chatglm|zhipu|doubao|hunyuan|ernie|minimax|baichuan|stepfun|internlm|yi)\b|(?:通义千问|千问|智谱|豆包|混元|文心一言|文心大模型|百川智能|阶跃星辰|零一万物|国产大模型|昆仑万维|天工大模型|可灵|即梦)",
        ),
        (
            "compute",
            &R_COMPUTE,
            r"(?i)\b(?:nvidia|blackwell|rubin|hbm|b200|gb200|h100|h200|cuda|tpu|npu|ai\s+chip|ai\s+chips|ai\s+server|inference\s+cluster)\b|(?:英伟达|算力芯片|ai\s*芯片|ai\s*服务器|昇腾|算力集群|推理芯片|大模型算力)",
        ),
    ];
    RULES
}

/// Deterministic Zero-AI detector for AI-circle membership and entity tags.
#[must_use]
pub fn detect_ai_circle_metadata(text: &str, default_category: SourceCategory) -> AiCircleMetadata {
    static GENERAL_AI: OnceLock<Option<Regex>> = OnceLock::new();
    static SCIENCE: OnceLock<Option<Regex>> = OnceLock::new();
    static VOICES: OnceLock<Option<Regex>> = OnceLock::new();

    let mut tags = Vec::new();
    for (tag, slot, pat) in tag_rules() {
        if opt_re(slot, pat).is_some_and(|re| re.is_match(text)) {
            tags.push((*tag).to_string());
        }
    }

    let has_general = opt_re(
        &GENERAL_AI,
        r"(?i)\b(?:ai|aigc|agi|llm|llms|vlm|mllm|multimodal|generative\s+ai|foundation\s+model|frontier\s+model|reasoning\s+model|open-?weight|ai\s+agent|agentic|transformer|diffusion|hugging\s*face|huggingface|midjourney|perplexity|cursor|devin|mistral|cohere|vllm|ollama|llama)\b|(?:人工智能|大模型|生成式\s*ai|智能体|具身智能|多模态|推理模型|算力|开源模型|机器学习|深度学习|神经网络|语料|提示词|微调|强化学习|机器人大模型)",
    )
    .is_some_and(|re| re.is_match(text));

    let is_ai_related = default_category == SourceCategory::Ai || !tags.is_empty() || has_general;
    if !is_ai_related {
        return AiCircleMetadata {
            is_ai_related: false,
            ai_tags: Vec::new(),
        };
    }

    if opt_re(
        &SCIENCE,
        r"(?i)\b(?:math|mathematician|mathematics|conjecture|theorem|proof|scientific|science|protein|biology|chemistry|physics|nobel|arxiv|benchmark|riemann)\b|(?:数学家|数学猜想|数学证明|定理|黎曼|几何|物理|化学|生物|蛋白质|科研|论文|基准测试|诺贝尔|前沿科学)",
    )
    .is_some_and(|re| re.is_match(text))
    {
        tags.push("science".to_string());
    }
    if opt_re(
        &VOICES,
        r"(?i)\b(?:warn|warning|warns|predict|prediction|remarks|interview|regulation|safety|alignment|copyright|ethics|jobs|replace|replaced|hinton|lecun|fei-?fei\s+li|ilya|sutskever|altman|jensen\s+huang|bill\s+gates|musk)\b|(?:警告|预言|表态|观点|言论|发文|采访|访谈|演讲|呼吁|监管|安全风险|伦理|版权|取代|失业|辛顿|杨立昆|李飞飞|黄仁勋|奥特曼|奥尔特曼|马斯克|比尔·盖茨)",
    )
    .is_some_and(|re| re.is_match(text))
    {
        tags.push("voices".to_string());
    }

    AiCircleMetadata {
        is_ai_related: true,
        ai_tags: tags,
    }
}

/// Deterministic category classifier aligned with `src/core/clustering/category-and-heat.ts`.
#[must_use]
pub fn infer_topic_category(text: &str, fallback_category: SourceCategory) -> SourceCategory {
    static SUPER_BOWL: OnceLock<Option<Regex>> = OnceLock::new();
    static SPACE_TECH: OnceLock<Option<Regex>> = OnceLock::new();
    static EARNINGS: OnceLock<Option<Regex>> = OnceLock::new();
    static EARNINGS_EX: OnceLock<Option<Regex>> = OnceLock::new();
    static CAT_AI: OnceLock<Option<Regex>> = OnceLock::new();
    static CAT_TECH: OnceLock<Option<Regex>> = OnceLock::new();
    static CAT_FINANCE: OnceLock<Option<Regex>> = OnceLock::new();
    static CAT_SOCIETY: OnceLock<Option<Regex>> = OnceLock::new();
    static CAT_SPORTS: OnceLock<Option<Regex>> = OnceLock::new();
    static CAT_CULTURE: OnceLock<Option<Regex>> = OnceLock::new();

    if opt_re(&SUPER_BOWL, r"(?i)超级碗|\bsuper bowl\b").is_some_and(|re| re.is_match(text)) {
        return SourceCategory::Sports;
    }
    if text.contains("奥斯卡") {
        return SourceCategory::Culture;
    }
    if opt_re(&SPACE_TECH, r"(?i)航天局|太空望远镜|阿耳忒弥斯|\bosiris-rex\b")
        .is_some_and(|re| re.is_match(text))
    {
        return SourceCategory::Tech;
    }
    if opt_re(&EARNINGS, r"(?i)财报|\b(?:quarterly earnings|quarter results)\b")
        .is_some_and(|re| re.is_match(text))
        && !opt_re(&EARNINGS_EX, r"(?i)体育|电影|票房|\b(?:nba|nfl|box office)\b")
            .is_some_and(|re| re.is_match(text))
    {
        return SourceCategory::Finance;
    }

    let rules: &[(SourceCategory, &OnceLock<Option<Regex>>, &str, usize)] = &[
        (
            SourceCategory::Ai,
            &CAT_AI,
            r"(?i)\b(?:ai|aigc|agi|llm|llms|gpt|claude|deepseek|openai|anthropic|gemini|grok|kimi|qwen|xai|deepmind|huggingface|hugging face|alphafold|alphaproof|sora|llama|ollama|vllm|mistral|midjourney|agentic|ai agent|ai agents)\b|(?:人工智能|大模型|深度求索|月之暗面|通义千问|智谱|智能体|具身智能|推理模型|生成式ai|aigc)",
            2,
        ),
        (
            SourceCategory::Tech,
            &CAT_TECH,
            r"(?i)\b(?:nvidia|gpu|semiconductor|chip|chips|quantum|robotics|autonomy|autonomous|software|developer|programming|rust|python|typescript|linux|github|open-source|open source|ios|android|cloud|cybersecurity|breach)\b|(?:英伟达|开源|芯片|半导体|算力|编程|代码|开发者|软件|鸿蒙|苹果|华为|小米|科技|数码|量子|机器人|自动驾驶|储能|电池|新能源车)",
            2,
        ),
        (
            SourceCategory::Finance,
            &CAT_FINANCE,
            r"(?i)\b(?:fed|federal reserve|tariff|tariffs|inflation|cpi|gdp|wall street|nasdaq|stocks|stock|shares|earnings|revenue|profit|market|markets|economy|economic|ipo|merger|acquisition|bank|banks|treasury|rate cut|rate hike|oil|tankers|crude|gold|bitcoin|crypto|recession|supply chain)\b|(?:a股|港股|美股|股市|股价|财报|营收|利润|市值|融资|并购|基金|债券|汇率|人民币|美元|黄金|原油|美联储|央行|降息|加息|利率|关税|通胀|期货|涨停|跌停|电报|财经|金融|经济|供应链|出货)",
            2,
        ),
        (
            SourceCategory::Society,
            &CAT_SOCIETY,
            r"(?i)\b(?:election|senate|congress|parliament|government|court|lawsuit|antitrust|policy|regulation|climate|outbreak|disease|health|education|university|strike|earthquake|blast|police|privacy|ceasefire|treaty|nato)\b|(?:政策|法规|条例|国务院|部委|医保|社保|养老|教育|高校|高考|就业|裁员|房价|楼市|交通|地铁|高铁|天气|台风|地震|案件|警方|法院|通报|整治|治理|合规|隐私|民生|医院|食品安全)",
            2,
        ),
        (
            SourceCategory::Sports,
            &CAT_SPORTS,
            r"(?i)\b(?:nba|nfl|mlb|nhl|fifa|uefa|premier league|champions league|wtt|f1|ufc|olympics|tennis|football|soccer|basketball)\b|乒乓球|羽毛球|篮球|足球|网球|英超|欧冠|世乒赛|奥运会|夺冠|决赛|季后赛|锦标赛|国足|孙颖莎|王楚钦|世界杯",
            4,
        ),
        (
            SourceCategory::Culture,
            &CAT_CULTURE,
            r"(?i)\b(?:pitchfork|tmz|ye|kanye|hip[ -]?hop|rap|rapper|grammy|oscar|hollywood|celebrity|billboard|anime|manga|movie|film|box office|tv|series|actor|actress|music|album|concert|game|gaming|nintendo|switch|playstation|steam|book|novel|streaming|netflix|youtube|creator|podcast|festival)\b|(?:电影|票房|电视剧|综艺|演唱会|音乐|歌手|明星|演员|游戏|电竞|说唱|嘻哈|乐队|专辑|番剧|漫展|二次元|动漫|小说|摄影|创作者|版权|短剧|文旅)",
            2,
        ),
    ];

    let mut scores = [0_usize; 7];
    let idx = |c: SourceCategory| -> usize {
        match c {
            SourceCategory::Hot => 0,
            SourceCategory::Ai => 1,
            SourceCategory::Tech => 2,
            SourceCategory::Finance => 3,
            SourceCategory::Society => 4,
            SourceCategory::Sports => 5,
            SourceCategory::Culture => 6,
        }
    };

    for (cat, slot, pat, weight) in rules {
        if let Some(re) = opt_re(slot, pat) {
            let count = re.find_iter(text).count();
            if count > 0 {
                scores[idx(*cat)] += count * weight;
            }
        }
    }

    if fallback_category != SourceCategory::Hot {
        scores[idx(fallback_category)] += 3;
    }

    let mut best_cat = fallback_category;
    let mut best_score = 0_usize;
    for cat in [
        SourceCategory::Ai,
        SourceCategory::Tech,
        SourceCategory::Finance,
        SourceCategory::Society,
        SourceCategory::Sports,
        SourceCategory::Culture,
    ] {
        let s = scores[idx(cat)];
        if s > best_score {
            best_score = s;
            best_cat = cat;
        }
    }

    if fallback_category != SourceCategory::Hot
        && fallback_category != SourceCategory::Ai
        && best_cat == SourceCategory::Ai
        && scores[idx(SourceCategory::Ai)] <= scores[idx(fallback_category)] + 2
    {
        return fallback_category;
    }

    if best_score >= 2 {
        return best_cat;
    }

    let ai_meta = detect_ai_circle_metadata(text, fallback_category);
    if fallback_category == SourceCategory::Ai
        || (ai_meta.is_ai_related && scores[idx(SourceCategory::Ai)] >= 4)
    {
        return SourceCategory::Ai;
    }

    fallback_category
}

/// Normalize a headline for M1 lightweight exact-title deduplication/grouping.
#[must_use]
pub fn normalize_title_key(title: &str) -> String {
    let mut out = String::with_capacity(title.len());
    for ch in title.chars() {
        if ch.is_alphanumeric() || is_cjk(ch) {
            for lower in ch.to_lowercase() {
                out.push(lower);
            }
        }
    }
    out
}

fn is_cjk(ch: char) -> bool {
    matches!(
        ch as u32,
        0x4E00..=0x9FFF | 0x3400..=0x4DBF | 0x3040..=0x30FF | 0xAC00..=0xD7AF
    )
}

/// Compute a bounded `[10, 100]` M1 topic heat index.
#[must_use]
pub fn compute_m1_heat(items: &[&NormalizedFeedItem], now_ms: i64) -> f64 {
    if items.is_empty() {
        return 10.0;
    }
    let distinct_platforms: HashSet<&str> = items.iter().map(|i| i.platform.as_str()).collect();
    let rank_bonus = items
        .iter()
        .map(|item| {
            let rank = item.rank_current.unwrap_or(999);
            let base = if rank <= 3 {
                26.0
            } else if rank <= 10 {
                18.0
            } else if rank <= 25 {
                10.0
            } else {
                4.0
            };
            let decay = match item.published_at_ms {
                Some(pub_ms) => {
                    let hours = (now_ms - pub_ms) as f64 / 3_600_000.0;
                    if hours <= 6.0 {
                        1.0
                    } else if hours <= 18.0 {
                        0.85
                    } else if hours <= 36.0 {
                        0.65
                    } else {
                        0.40
                    }
                }
                None => 1.0,
            };
            base * decay
        })
        .fold(0.0_f64, f64::max);

    let max_engagement = items
        .iter()
        .map(|i| i.engagement_score)
        .fold(0.0_f64, f64::max);
    let engagement_bonus = if max_engagement > 0.0 {
        ((max_engagement + 10.0).log10() * 3.0).round().min(20.0)
    } else {
        0.0
    };
    let multi_platform_bonus = (distinct_platforms.len().saturating_sub(1) as f64) * 14.0;
    let count_bonus = ((items.len() * 4) as f64).min(18.0);
    (12.0 + rank_bonus + multi_platform_bonus + count_bonus + engagement_bonus).clamp(10.0, 100.0)
}

/// M1 lightweight deterministic grouping: merges items sharing the same
/// normalized title key (length >= 6 chars) and keeps distinct items as
/// single-source pass-through topics.
#[must_use]
pub fn group_items_m1(items: &[NormalizedFeedItem], now_ms: i64) -> Vec<GroupedTopic> {
    let mut buckets: BTreeMap<String, Vec<&NormalizedFeedItem>> = BTreeMap::new();
    for item in items {
        let norm = normalize_title_key(&item.title);
        let key = if norm.chars().count() >= 6 {
            norm
        } else {
            item.content_hash.clone()
        };
        buckets.entry(key).or_default().push(item);
    }

    let mut topics = Vec::with_capacity(buckets.len());
    for (key, members) in buckets {
        let Some(lead) = members
            .iter()
            .copied()
            .min_by_key(|item| (item.rank_current.unwrap_or(i64::MAX), item.platform.as_str()))
        else {
            continue;
        };
        let topic_id = format!("topic-{}", &sha256_hex(key.as_bytes())[..16]);
        let is_ai_related = members.iter().any(|m| m.is_ai_related);
        let heat_index = compute_m1_heat(&members, now_ms);
        let summary = if lead.excerpt.is_empty() || lead.excerpt == lead.title {
            members
                .iter()
                .find(|m| !m.excerpt.is_empty() && m.excerpt != m.title)
                .map(|m| m.excerpt.clone())
                .unwrap_or_else(|| lead.excerpt.clone())
        } else {
            lead.excerpt.clone()
        };
        let source_ids = members.iter().map(|m| m.id.clone()).collect();

        topics.push(GroupedTopic {
            id: topic_id,
            headline: lead.title.clone(),
            neutral_summary: summary,
            category: lead.category,
            is_ai_related,
            heat_index,
            source_ids,
        });
    }

    topics.sort_by(|a, b| {
        b.heat_index
            .total_cmp(&a.heat_index)
            .then_with(|| a.id.cmp(&b.id))
    });
    topics
}

#[cfg(test)]
mod tests {
    use gn_domain::TimeTrust;

    use super::*;

    fn sample_item(
        id: &str,
        platform: &str,
        title: &str,
        default_cat: SourceCategory,
        rank: i64,
    ) -> NormalizedFeedItem {
        let cat = infer_topic_category(title, default_cat);
        let ai = detect_ai_circle_metadata(title, default_cat);
        NormalizedFeedItem {
            id: id.to_string(),
            content_hash: sha256_hex(id.as_bytes()),
            platform: platform.to_string(),
            source_label: platform.to_string(),
            region: "cn".to_string(),
            network_tier: "cn-direct".to_string(),
            external_id: None,
            title: title.to_string(),
            excerpt: title.to_string(),
            url: format!("https://example.com/{id}"),
            author_handle: None,
            time_trust: TimeTrust::SourcePublished,
            published_at_ms: Some(1_765_000_000_000),
            captured_at_ms: 1_765_000_100_000,
            rank_current: Some(rank),
            heat_raw: None,
            engagement_score: 500.0,
            category: cat,
            is_ai_related: ai.is_ai_related || cat == SourceCategory::Ai,
            ai_tags: ai.ai_tags,
            raw_payload_json: "{}".to_string(),
        }
    }

    #[test]
    fn classifies_ai_sports_finance_and_preserves_ai_circle_tags() {
        assert_eq!(
            infer_topic_category("DeepSeek 发布新一代推理大模型", SourceCategory::Hot),
            SourceCategory::Ai
        );
        let meta = detect_ai_circle_metadata("DeepSeek 与英伟达算力集群最新进展", SourceCategory::Tech);
        assert!(meta.is_ai_related);
        assert!(meta.ai_tags.contains(&"deepseek".to_string()));
        assert!(meta.ai_tags.contains(&"compute".to_string()));

        assert_eq!(
            infer_topic_category("欧冠半决赛皇马逆转晋级", SourceCategory::Hot),
            SourceCategory::Sports
        );
        assert_eq!(
            infer_topic_category("美联储宣布降息25个基点，美股大涨", SourceCategory::Hot),
            SourceCategory::Finance
        );
    }

    #[test]
    fn merges_identical_normalized_titles_across_sources() {
        let a = sample_item(
            "s1",
            "cls",
            "【快讯】国产大模型开源权重发布！",
            SourceCategory::Finance,
            2,
        );
        let b = sample_item(
            "s2",
            "kr36",
            "快讯 国产大模型开源权重发布",
            SourceCategory::Tech,
            4,
        );
        let c = sample_item(
            "s3",
            "dongqiudi",
            "英超榜首大战今晚打响",
            SourceCategory::Sports,
            1,
        );
        let grouped = group_items_m1(&[a, b, c], 1_765_000_200_000);
        assert_eq!(grouped.len(), 2);
        let merged = grouped.iter().find(|t| t.source_ids.len() == 2);
        assert!(merged.is_some());
        if let Some(m) = merged {
            assert!(m.is_ai_related);
        }
    }
}
