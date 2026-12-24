#![forbid(unsafe_code)]
//! Article reader (`dom_smoothie`), zero-key free translation, and image proxy commands.

use std::collections::HashMap;

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine as _;
use gn_db::repo::article_cache::{get_article_cache, put_article_cache, ArticleCacheEntry};
use gn_db::repo::image_proxy::{
    get_image_proxy_mapping, put_image_proxy_mapping, ImageProxyMapping,
};
use gn_db::repo::search::{upsert_search_doc, SearchDoc};
use gn_db::repo::sources::get_source_by_url;
use gn_db::repo::translation::{get_translation, put_translation, TranslationCacheEntry};
use gn_domain::{SanitizedArticleBlock, TimeTrust};
use gn_ingest::sources::helpers::now_unix_ms;
use gn_ingest::{
    fetch_and_extract_article, hash_article_url, translation_text_hash, GlossaryTerm, TargetLang,
};
use gn_net::{fetch_and_cache, FetchLimits, RouteMode};

use crate::dto::{
    ArticleBlockDto, ArticleDocumentDto, ImageProxyResultDto, ReadArticleInputDto,
    TranslateBatchInputDto, TranslateBatchResultDto, TranslateUnitResultDto,
};
use crate::state::{format_iso_utc, AppState};

fn map_content_source(raw: Option<&str>) -> Option<String> {
    match raw {
        Some("dom_smoothie" | "readability" | "extractor") => Some("readability".to_string()),
        Some("fast_path") => Some("fast_path".to_string()),
        Some("json_ld") => Some("json_ld".to_string()),
        Some("rich_card") => Some("rich_card".to_string()),
        Some(_) => Some("fallback".to_string()),
        None => None,
    }
}

fn map_blocks_to_dto(
    blocks: Vec<SanitizedArticleBlock>,
    token_to_url: &HashMap<String, String>,
    db: &gn_db::GlassNewsDb,
) -> Vec<ArticleBlockDto> {
    blocks
        .into_iter()
        .map(|block| match block {
            SanitizedArticleBlock::Heading { level, text } => ArticleBlockDto::Heading {
                level: if level <= 2 { 2 } else { 3 },
                text,
            },
            SanitizedArticleBlock::Paragraph { text } => ArticleBlockDto::Paragraph { text },
            SanitizedArticleBlock::Blockquote { text, .. } => ArticleBlockDto::Blockquote { text },
            SanitizedArticleBlock::List { ordered, items } => {
                ArticleBlockDto::List { ordered, items }
            }
            SanitizedArticleBlock::Code { text, .. } => ArticleBlockDto::Code { text },
            SanitizedArticleBlock::Image {
                proxy_token,
                alt,
                caption,
            } => {
                let proxy_url = format!("http://gnimg.localhost/{proxy_token}");
                let original_url = token_to_url
                    .get(&proxy_token)
                    .cloned()
                    .or_else(|| {
                        get_image_proxy_mapping(db.conn(), &proxy_token)
                            .ok()
                            .flatten()
                            .map(|m| m.url)
                    })
                    .unwrap_or_else(|| proxy_url.clone());
                let resolved_alt = if !alt.is_empty() { Some(alt) } else { caption };
                ArticleBlockDto::Image {
                    proxy_url,
                    alt: resolved_alt,
                    original_url,
                }
            }
        })
        .collect()
}

/// Fetch (or load cached) sanitized article blocks for the 65/35 reader pane.
#[tauri::command]
pub async fn read_article(
    state: tauri::State<'_, AppState>,
    input: ReadArticleInputDto,
) -> Result<ArticleDocumentDto, String> {
    let url = input.url.trim().to_string();
    let url_hash = hash_article_url(&url);
    let cache_only = input.cache_only.unwrap_or(false);
    let force_refresh = !cache_only && input.force_refresh.unwrap_or(false);

    // 1. Check SQLite `article_cache` unless force_refresh.
    if !force_refresh {
        let cached = {
            let db = state.db_lock();
            get_article_cache(db.conn(), &url_hash)
                .map_err(|err| format!("{}: {err}", err.code()))?
        };
        if let Some(entry) = cached {
            let blocks: Vec<SanitizedArticleBlock> =
                serde_json::from_str(&entry.blocks_json).unwrap_or_default();
            let dto_blocks = if cache_only {
                blocks
                    .into_iter()
                    .filter(|b| !matches!(b, SanitizedArticleBlock::Image { .. }))
                    .collect()
            } else {
                blocks
            };
            let db = state.db_lock();
            let empty_map = HashMap::new();
            let mapped = map_blocks_to_dto(dto_blocks, &empty_map, &db);
            let published_at = match (entry.time_trust, entry.published_at_ms) {
                (TimeTrust::SourcePublished | TimeTrust::SourceUpdated, Some(ms)) => {
                    Some(format_iso_utc(ms))
                }
                _ => None,
            };
            return Ok(ArticleDocumentDto {
                url_hash: entry.url_hash,
                url: entry.url,
                status: entry.status,
                content_source: map_content_source(entry.content_source.as_deref()),
                title: entry.title,
                byline: entry.byline,
                site_name: entry.site_name,
                published_at,
                blocks: mapped,
                plain_text: entry.plain_text,
                fallback_excerpt: entry.excerpt.or(input.fallback_excerpt),
                error: entry.error_message,
                fetched_at: format_iso_utc(entry.fetched_at_ms),
            });
        }
    }

    if cache_only {
        return Ok(ArticleDocumentDto {
            url_hash,
            url,
            status: "failed".to_string(),
            content_source: Some("fallback".to_string()),
            title: input.title.unwrap_or_default(),
            byline: None,
            site_name: None,
            published_at: None,
            blocks: Vec::new(),
            plain_text: input.fallback_excerpt.clone().unwrap_or_default(),
            fallback_excerpt: input.fallback_excerpt,
            error: Some("article not cached locally".to_string()),
            fetched_at: format_iso_utc(now_unix_ms()),
        });
    }

    // 2. Look up matching source metadata for time provenance & fallback title/excerpt.
    let source_meta = {
        let db = state.db_lock();
        get_source_by_url(db.conn(), &url).ok().flatten()
    };
    let fallback_title = input
        .title
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| source_meta.as_ref().map(|s| s.title.as_str()))
        .unwrap_or(&url)
        .to_string();
    let fallback_excerpt = input
        .fallback_excerpt
        .clone()
        .or_else(|| source_meta.as_ref().map(|s| s.excerpt.clone()));

    let (time_trust, published_at_ms) = source_meta
        .as_ref()
        .map_or((TimeTrust::Unknown, None), |src| {
            (src.time_trust, src.published_at_ms)
        });

    // 3. Live SSRF-checked fetch + `dom_smoothie` extraction + `gnimg` token registration.
    let extracted = match fetch_and_extract_article(
        &state.net,
        &url,
        &fallback_title,
        fallback_excerpt.as_deref(),
        RouteMode::Direct,
    )
    .await
    {
        Ok(article) => article,
        Err(err) => {
            return Ok(ArticleDocumentDto {
                url_hash,
                url,
                status: "failed".to_string(),
                content_source: Some("fallback".to_string()),
                title: fallback_title,
                byline: None,
                site_name: None,
                published_at: match (time_trust, published_at_ms) {
                    (TimeTrust::SourcePublished | TimeTrust::SourceUpdated, Some(ms)) => {
                        Some(format_iso_utc(ms))
                    }
                    _ => None,
                },
                blocks: Vec::new(),
                plain_text: fallback_excerpt.clone().unwrap_or_default(),
                fallback_excerpt,
                error: Some(format!("{}: {err}", err.error_kind())),
                fetched_at: format_iso_utc(now_unix_ms()),
            });
        }
    };

    let now_ms = now_unix_ms();
    let blocks_json = serde_json::to_string(&extracted.blocks).unwrap_or_else(|_| "[]".to_string());
    let token_to_url: HashMap<String, String> = extracted
        .images
        .iter()
        .map(|img| (img.token.clone(), img.original_url.clone()))
        .collect();

    let dto_blocks = {
        let mut db = state.db_lock();
        let _ = db.with_immediate_transaction(|tx| {
            let cache_entry = ArticleCacheEntry {
                url_hash: extracted.url_hash.clone(),
                url: extracted.canonical_url.clone(),
                title: extracted.title.clone(),
                byline: extracted.byline.clone(),
                site_name: extracted.site_name.clone(),
                time_trust,
                published_at_ms,
                blocks_json,
                plain_text: extracted.plain_text.clone(),
                excerpt: extracted.excerpt.clone(),
                status: extracted.status.clone(),
                error_message: None,
                content_source: Some(extracted.content_source.clone()),
                fetched_at_ms: now_ms,
            };
            put_article_cache(tx, &cache_entry)?;

            for img in &extracted.images {
                let mapping = ImageProxyMapping {
                    token: img.token.clone(),
                    url: img.original_url.clone(),
                    mime: None,
                    byte_size: None,
                    created_at_ms: now_ms,
                    last_access_ms: now_ms,
                };
                put_image_proxy_mapping(tx, &mapping)?;
            }

            if extracted.status == "ok" && !extracted.plain_text.trim().is_empty() {
                let search_doc = SearchDoc {
                    doc_id: format!("article:{}", extracted.url_hash),
                    kind: "article".to_string(),
                    entity_id: extracted.url_hash.clone(),
                    title: extracted.title.clone(),
                    body: extracted.plain_text.chars().take(4000).collect(),
                    tags: extracted.site_name.clone().unwrap_or_default(),
                    translation_text: String::new(),
                    platform: source_meta.as_ref().map(|s| s.platform.clone()),
                    source_label: source_meta
                        .as_ref()
                        .and_then(|s| s.source_label.clone())
                        .or_else(|| extracted.site_name.clone()),
                    url: Some(extracted.canonical_url.clone()),
                    published_at_ms,
                    updated_at_ms: now_ms,
                };
                upsert_search_doc(tx, &search_doc)?;
            }
            Ok(())
        });
        map_blocks_to_dto(extracted.blocks, &token_to_url, &db)
    };

    let published_at = match (time_trust, published_at_ms) {
        (TimeTrust::SourcePublished | TimeTrust::SourceUpdated, Some(ms)) => {
            Some(format_iso_utc(ms))
        }
        _ => None,
    };

    Ok(ArticleDocumentDto {
        url_hash: extracted.url_hash,
        url: extracted.canonical_url,
        status: extracted.status,
        content_source: map_content_source(Some(&extracted.content_source)),
        title: extracted.title,
        byline: extracted.byline,
        site_name: extracted.site_name,
        published_at,
        blocks: dto_blocks,
        plain_text: extracted.plain_text,
        fallback_excerpt: extracted.excerpt.or(fallback_excerpt),
        error: None,
        fetched_at: format_iso_utc(now_ms),
    })
}

/// Zero-key multi-route free direct translation backed by SQLite `translation_cache`.
#[tauri::command]
pub async fn translate_batch(
    state: tauri::State<'_, AppState>,
    request: TranslateBatchInputDto,
) -> Result<TranslateBatchResultDto, String> {
    if request.engine != "free-direct" {
        return Ok(TranslateBatchResultDto {
            ok: false,
            engine_label: None,
            engine_tier: None,
            items: Vec::new(),
            error_code: Some("desktop_only".to_string()),
            message: Some(
                "Rust M1 当前仅启用免 Key 免费直译；BYOK 与 DeepL 翻译将在 M4 接入".to_string(),
            ),
        });
    }

    let Some(target_lang) = TargetLang::parse(&request.target_lang) else {
        return Ok(TranslateBatchResultDto {
            ok: false,
            engine_label: None,
            engine_tier: None,
            items: Vec::new(),
            error_code: Some("invalid_request".to_string()),
            message: Some(format!("unsupported target language: {}", request.target_lang)),
        });
    };

    let glossary: Vec<GlossaryTerm> = request
        .glossary
        .iter()
        .filter_map(|g| {
            let source = g.source.trim();
            let target = g.target.as_deref().unwrap_or(source).trim();
            if source.is_empty() || target.is_empty() {
                None
            } else {
                Some(GlossaryTerm {
                    source: source.to_string(),
                    target: target.to_string(),
                })
            }
        })
        .collect();

    // Seed translator in-memory cache from SQLite `translation_cache`.
    let preloaded: Vec<(String, String, String)> = {
        let db = state.db_lock();
        let mut hits = Vec::new();
        for unit in &request.units {
            let hash = translation_text_hash(&unit.text);
            for engine in ["edge-translatetext", "bing-cn-web", "google-gtx"] {
                if let Ok(Some(row)) =
                    get_translation(db.conn(), engine, target_lang.as_str(), &hash)
                {
                    hits.push((engine.to_string(), hash, row.translated_text));
                    break;
                }
            }
        }
        hits
    };
    for (engine, hash, text) in preloaded {
        state
            .translator
            .seed_cache(&engine, target_lang, &hash, text)
            .await;
    }

    let mut items = Vec::with_capacity(request.units.len());
    let mut new_entries: Vec<TranslationCacheEntry> = Vec::new();
    let mut last_engine = "free-direct".to_string();
    let now_ms = now_unix_ms();

    for unit in &request.units {
        match state
            .translator
            .translate_one(&unit.text, target_lang, &glossary)
            .await
        {
            Ok(translated) => {
                if translated.engine != "noop" {
                    last_engine = translated.engine.clone();
                }
                if !translated.from_cache && translated.engine != "noop" {
                    new_entries.push(TranslationCacheEntry {
                        engine: translated.engine.clone(),
                        target_lang: target_lang.as_str().to_string(),
                        text_hash: translated.text_hash.clone(),
                        source_lang: None,
                        translated_text: translated.translated_text.clone(),
                        created_at_ms: now_ms,
                        last_used_at_ms: now_ms,
                    });
                }
                items.push(TranslateUnitResultDto {
                    unit_id: unit.unit_id.clone(),
                    translated_text: translated.translated_text,
                    detected_lang: None,
                });
            }
            Err(err) => {
                let code = match err.error_kind() {
                    "rate_limited" => "rate_limited",
                    _ => "network_error",
                };
                return Ok(TranslateBatchResultDto {
                    ok: false,
                    engine_label: None,
                    engine_tier: Some("free".to_string()),
                    items: Vec::new(),
                    error_code: Some(code.to_string()),
                    message: Some(err.to_string()),
                });
            }
        }
    }

    if !new_entries.is_empty() {
        let mut db = state.db_lock();
        let _ = db.with_immediate_transaction(|tx| {
            for entry in &new_entries {
                let _ = put_translation(tx, entry);
            }
            Ok(())
        });
    }

    let engine_label = match last_engine.as_str() {
        "edge-translatetext" => "免费直译 · Edge",
        "bing-cn-web" => "免费直译 · Bing",
        "google-gtx" => "免费直译 · Google",
        _ => "免费直译",
    }
    .to_string();

    Ok(TranslateBatchResultDto {
        ok: true,
        engine_label: Some(engine_label),
        engine_tier: Some("free".to_string()),
        items,
        error_code: None,
        message: None,
    })
}

/// SSRF-verified image fetch returning a data URL (for `backend.proxyImage` callers).
#[tauri::command]
pub async fn proxy_image_data_url(
    state: tauri::State<'_, AppState>,
    url: String,
) -> Result<ImageProxyResultDto, String> {
    let client = state.net.direct_client().clone();
    match fetch_and_cache(&client, url.trim(), &FetchLimits::image(), &state.image_cache).await {
        Ok(img) => {
            let encoded = BASE64_STANDARD.encode(&img.bytes);
            let data_url = format!("data:{};base64,{encoded}", img.mime);
            Ok(ImageProxyResultDto {
                ok: true,
                data_url: Some(data_url),
                content_type: Some(img.mime),
                error: None,
            })
        }
        Err(err) => Ok(ImageProxyResultDto {
            ok: false,
            data_url: None,
            content_type: None,
            error: Some(err.to_string()),
        }),
    }
}
