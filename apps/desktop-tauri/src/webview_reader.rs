#![forbid(unsafe_code)]
//! Isolated 65% column Child WebView2 controller for "原貌网页" (original web page).
//!
//! Security & optical guardrails:
//! - Dedicated 16-byte `profileIdentifier` (`"gn-reader-origin"`), strictly
//!   isolated from the main window WebView2 and never read by background ingest.
//! - Not listed in `capabilities/default.json` (zero Tauri IPC exposure to remote pages).
//! - Mounted on demand from async commands (never in `setup`).
//! - Immediately hidden when any modal / `Ctrl+K` / drawer opens so Win32 child
//!   HWNDs never occlude frontend overlays.

use tauri::{LogicalPosition, LogicalSize, Manager, WebviewUrl};
use tauri_specta::Event;

use crate::dto::{ReaderWebBoundsDto, ReaderWebStateDto};
use crate::events::ReaderWebStateEvent;
use crate::state::AppState;

/// Label of the isolated reader-origin child webview.
pub const READER_WEBVIEW_LABEL: &str = "reader-origin";

/// Fixed 16-byte isolation identifier for the reader-origin profile.
pub const READER_PROFILE_IDENTIFIER: [u8; 16] = *b"gn-reader-origin";

/// Default fallback URL when `set_reader_webview_visible(true)` is invoked directly
/// before any article URL has been selected (preserves W0 PoC contract).
const DEFAULT_READER_URL: &str = "https://example.com/";

const MUTE_MEDIA_JS: &str = r#"(() => {
  try {
    const apply = (muted) => {
      document.querySelectorAll('audio, video').forEach((el) => {
        try { el.muted = muted; } catch (_) {}
      });
    };
    window.__gnReaderMuted = true;
    apply(true);
    if (!window.__gnMuteObserver && document.documentElement) {
      const obs = new MutationObserver(() => {
        if (window.__gnReaderMuted) apply(true);
      });
      obs.observe(document.documentElement, { childList: true, subtree: true });
      window.__gnMuteObserver = obs;
    }
  } catch (_) {}
})();"#;

const UNMUTE_MEDIA_JS: &str = r#"(() => {
  try {
    window.__gnReaderMuted = false;
    document.querySelectorAll('audio, video').forEach((el) => {
      try { el.muted = false; } catch (_) {}
    });
  } catch (_) {}
})();"#;

fn parse_allowed_http_url(raw: &str) -> Result<tauri::Url, String> {
    let parsed = raw
        .trim()
        .parse::<tauri::Url>()
        .map_err(|err| format!("invalid URL: {err}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("only http:// and https:// URLs are allowed in reader webview".to_string());
    }
    Ok(parsed)
}

fn default_65_bounds(app: &tauri::AppHandle) -> Result<ReaderWebBoundsDto, String> {
    let main = app
        .get_window("main")
        .ok_or_else(|| "main window missing".to_string())?;
    let scale = main.scale_factor().map_err(|err| err.to_string())?;
    let physical = main.inner_size().map_err(|err| err.to_string())?;
    let logical = physical.to_logical::<f64>(scale);
    let width = (logical.width * 0.65).max(320.0);
    let x = (logical.width - width).max(0.0);
    Ok(ReaderWebBoundsDto {
        x,
        y: 0.0,
        width,
        height: logical.height.max(240.0),
    })
}

fn sanitize_bounds(bounds: ReaderWebBoundsDto) -> ReaderWebBoundsDto {
    ReaderWebBoundsDto {
        x: bounds.x.max(0.0),
        y: bounds.y.max(0.0),
        width: bounds.width.max(120.0),
        height: bounds.height.max(120.0),
    }
}

fn emit_reader_state(app: &tauri::AppHandle, dto: ReaderWebStateDto) {
    let _ = ReaderWebStateEvent { state: dto }.emit(app);
}

fn ensure_reader_webview(
    app: &tauri::AppHandle,
    initial_url: tauri::Url,
    bounds: ReaderWebBoundsDto,
) -> Result<(), String> {
    if app.get_webview(READER_WEBVIEW_LABEL).is_some() {
        return Ok(());
    }
    let parent_window = app
        .get_window("main")
        .ok_or_else(|| "main window missing".to_string())?;
    let bounds = sanitize_bounds(bounds);
    let webview = parent_window
        .add_child(
            tauri::webview::WebviewBuilder::new(
                READER_WEBVIEW_LABEL,
                WebviewUrl::External(initial_url),
            )
            .profile_identifier(READER_PROFILE_IDENTIFIER)
            .auto_resize(),
            LogicalPosition::new(bounds.x, bounds.y),
            LogicalSize::new(bounds.width, bounds.height),
        )
        .map_err(|err| err.to_string())?;
    webview.hide().map_err(|err| err.to_string())?;
    Ok(())
}

/// Open or navigate the isolated 65% Child WebView2 to a public HTTP(S) URL.
#[tauri::command]
pub async fn set_reader_webview_url(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    url: String,
    bounds: Option<ReaderWebBoundsDto>,
) -> Result<ReaderWebStateDto, String> {
    let parsed = parse_allowed_http_url(&url)?;
    let resolved_bounds = match bounds {
        Some(b) => sanitize_bounds(b),
        None => default_65_bounds(&app)?,
    };

    let already_mounted = app.get_webview(READER_WEBVIEW_LABEL).is_some();
    ensure_reader_webview(&app, parsed.clone(), resolved_bounds)?;

    let webview = app
        .get_webview(READER_WEBVIEW_LABEL)
        .ok_or_else(|| "reader-origin child webview is not mounted".to_string())?;

    webview
        .set_position(LogicalPosition::new(resolved_bounds.x, resolved_bounds.y))
        .map_err(|err| err.to_string())?;
    webview
        .set_size(LogicalSize::new(
            resolved_bounds.width,
            resolved_bounds.height,
        ))
        .map_err(|err| err.to_string())?;

    if already_mounted {
        webview
            .navigate(parsed.clone())
            .map_err(|err| err.to_string())?;
    }
    webview.show().map_err(|err| err.to_string())?;

    let dto = {
        let mut rt = state.reader_lock();
        rt.mounted = true;
        rt.visible = true;
        rt.url = parsed.to_string();
        rt.title = parsed
            .host_str()
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| parsed.to_string());
        rt.loading = false;
        rt.error = None;
        if rt.muted {
            let _ = webview.eval(MUTE_MEDIA_JS);
        }
        rt.to_dto()
    };
    emit_reader_state(&app, dto.clone());
    Ok(dto)
}

/// Show or hide the isolated Child WebView2 (overlay/modal Z-order avoidance).
#[tauri::command]
pub async fn set_reader_webview_visible(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    visible: bool,
) -> Result<bool, String> {
    if visible {
        let initial_url = {
            let rt = state.reader_lock();
            if rt.url.is_empty() {
                DEFAULT_READER_URL.to_string()
            } else {
                rt.url.clone()
            }
        };
        let parsed = parse_allowed_http_url(&initial_url)?;
        let bounds = default_65_bounds(&app)?;
        ensure_reader_webview(&app, parsed.clone(), bounds)?;
        let webview = app
            .get_webview(READER_WEBVIEW_LABEL)
            .ok_or_else(|| "reader-origin child webview is not mounted".to_string())?;
        webview.show().map_err(|err| err.to_string())?;
        let dto = {
            let mut rt = state.reader_lock();
            rt.mounted = true;
            rt.visible = true;
            if rt.url.is_empty() {
                rt.url = parsed.to_string();
            }
            rt.to_dto()
        };
        emit_reader_state(&app, dto);
    } else if let Some(webview) = app.get_webview(READER_WEBVIEW_LABEL) {
        webview.hide().map_err(|err| err.to_string())?;
        let dto = {
            let mut rt = state.reader_lock();
            rt.visible = false;
            rt.to_dto()
        };
        emit_reader_state(&app, dto);
    }
    Ok(visible)
}

/// Update logical bounds of the isolated Child WebView2 to match the 65% reader pane.
#[tauri::command]
pub async fn set_reader_webview_bounds(
    app: tauri::AppHandle,
    bounds: ReaderWebBoundsDto,
) -> Result<bool, String> {
    let Some(webview) = app.get_webview(READER_WEBVIEW_LABEL) else {
        return Ok(false);
    };
    let bounds = sanitize_bounds(bounds);
    webview
        .set_position(LogicalPosition::new(bounds.x, bounds.y))
        .map_err(|err| err.to_string())?;
    webview
        .set_size(LogicalSize::new(bounds.width, bounds.height))
        .map_err(|err| err.to_string())?;
    Ok(true)
}

/// Mute or unmute HTML5 media elements inside the isolated Child WebView2.
#[tauri::command]
pub async fn set_reader_webview_muted(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    muted: bool,
) -> Result<bool, String> {
    if let Some(webview) = app.get_webview(READER_WEBVIEW_LABEL) {
        let script = if muted { MUTE_MEDIA_JS } else { UNMUTE_MEDIA_JS };
        let _ = webview.eval(script);
    }
    let dto = {
        let mut rt = state.reader_lock();
        rt.muted = muted;
        rt.to_dto()
    };
    emit_reader_state(&app, dto);
    Ok(muted)
}

/// Hide and detach the isolated Child WebView2 when leaving web reader mode.
#[tauri::command]
pub async fn close_reader_webview(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<bool, String> {
    if let Some(webview) = app.get_webview(READER_WEBVIEW_LABEL) {
        let _ = webview.hide();
        let _ = webview.close();
    }
    let dto = {
        let mut rt = state.reader_lock();
        rt.mounted = false;
        rt.visible = false;
        rt.loading = false;
        rt.to_dto()
    };
    emit_reader_state(&app, dto);
    Ok(true)
}

/// Clear all isolated browsing data (cookies/storage) for the reader profile and close it.
#[tauri::command]
pub async fn clear_reader_webview_session(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<bool, String> {
    if let Some(webview) = app.get_webview(READER_WEBVIEW_LABEL) {
        let _ = webview.clear_all_browsing_data();
        let _ = webview.hide();
        let _ = webview.close();
    }
    let dto = {
        let mut rt = state.reader_lock();
        rt.mounted = false;
        rt.visible = false;
        rt.url.clear();
        rt.title.clear();
        rt.loading = false;
        rt.to_dto()
    };
    emit_reader_state(&app, dto);
    Ok(true)
}

/// Navigate back in the isolated Child WebView2.
#[tauri::command]
pub async fn reader_webview_go_back(app: tauri::AppHandle) -> Result<bool, String> {
    if let Some(webview) = app.get_webview(READER_WEBVIEW_LABEL) {
        let _ = webview.eval("try { window.history.back(); } catch (_) {}");
        return Ok(true);
    }
    Ok(false)
}

/// Navigate forward in the isolated Child WebView2.
#[tauri::command]
pub async fn reader_webview_go_forward(app: tauri::AppHandle) -> Result<bool, String> {
    if let Some(webview) = app.get_webview(READER_WEBVIEW_LABEL) {
        let _ = webview.eval("try { window.history.forward(); } catch (_) {}");
        return Ok(true);
    }
    Ok(false)
}

/// Smoothly scroll the isolated Child WebView2 to the top.
#[tauri::command]
pub async fn reader_webview_scroll_to_top(
    app: tauri::AppHandle,
    smooth: Option<bool>,
) -> Result<bool, String> {
    if let Some(webview) = app.get_webview(READER_WEBVIEW_LABEL) {
        let behavior = if smooth.unwrap_or(true) { "smooth" } else { "auto" };
        let _ = webview.eval(format!(
            "try {{ window.scrollTo({{ top: 0, behavior: '{behavior}' }}); }} catch (_) {{}}"
        ));
        return Ok(true);
    }
    Ok(false)
}

/// Find text in the isolated Child WebView2 (`Ctrl+F`).
#[tauri::command]
pub async fn reader_webview_find_in_page(
    app: tauri::AppHandle,
    query: String,
    forward: Option<bool>,
) -> Result<u32, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(0);
    }
    let Some(webview) = app.get_webview(READER_WEBVIEW_LABEL) else {
        return Ok(0);
    };
    let encoded = serde_json::to_string(trimmed).map_err(|e| e.to_string())?;
    let backwards = if forward.unwrap_or(true) { "false" } else { "true" };
    let script = format!(
        "(() => {{ try {{ if (typeof window.find === 'function') window.find({encoded}, false, {backwards}, true, false, false, false); }} catch (_) {{}} }})();"
    );
    let _ = webview.eval(script);
    Ok(1)
}

/// Stop active find highlight inside the isolated Child WebView2.
#[tauri::command]
pub async fn reader_webview_stop_find(app: tauri::AppHandle) -> Result<bool, String> {
    if let Some(webview) = app.get_webview(READER_WEBVIEW_LABEL) {
        let _ = webview.eval("try { window.getSelection && window.getSelection().removeAllRanges(); } catch (_) {}");
        return Ok(true);
    }
    Ok(false)
}

const BILINGUAL_RESTORE_JS: &str = r#"(() => {
  try {
    window.__gnBilingualGen = (window.__gnBilingualGen || 0) + 1;
    window.__gnBilingualActive = false;
    document.querySelectorAll('[data-gn-bilingual-node="1"]').forEach((el) => el.remove());
    document.querySelectorAll('[data-gn-bilingual-done="1"]').forEach((el) => {
      el.removeAttribute('data-gn-bilingual-done');
    });
  } catch (_) {}
})();"#;

/// Toggle pure `textContent` bilingual scrolling overlay inside the isolated Child WebView2.
///
/// Security guardrail: translations are inserted ONLY via `document.createElement` + `el.textContent`
/// (zero `innerHTML`, zero script execution, generation-tagged cancellation).
#[tauri::command]
pub async fn reader_webview_bilingual_toggle(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    active: bool,
    target_lang: Option<String>,
) -> Result<ReaderWebStateDto, String> {
    let Some(webview) = app.get_webview(READER_WEBVIEW_LABEL) else {
        let rt = state.reader_lock();
        return Ok(rt.to_dto());
    };
    if !active {
        let _ = webview.eval(BILINGUAL_RESTORE_JS);
        let rt = state.reader_lock();
        return Ok(rt.to_dto());
    }

    let url = { state.reader_lock().url.clone() };
    let lang = gn_ingest::TargetLang::parse(target_lang.as_deref().unwrap_or("zh-CN"))
        .unwrap_or(gn_ingest::TargetLang::Zh);

    // Fetch clean extracted paragraphs for the current URL and translate the first 16 blocks
    // via zero-key free translation, then inject matching translations via pure `textContent`.
    let mut pairs: Vec<(String, String)> = Vec::new();
    if !url.is_empty() {
        let hash = gn_ingest::hash_article_url(&url);
        let cached = {
            let db = state.db_lock();
            gn_db::repo::article_cache::get_article_cache(db.conn(), &hash)
                .ok()
                .flatten()
        };
        let paragraphs: Vec<String> = if let Some(entry) = cached {
            entry
                .plain_text
                .split("\n\n")
                .map(str::trim)
                .filter(|p| p.chars().count() >= 18)
                .take(16)
                .map(ToOwned::to_owned)
                .collect()
        } else {
            Vec::new()
        };
        for p in paragraphs {
            if let Ok(tr) = state.translator.translate_one(&p, lang, &[]).await {
                if !tr.translated_text.trim().is_empty() && tr.translated_text.trim() != p {
                    let prefix: String = p.chars().take(48).collect();
                    pairs.push((prefix, tr.translated_text));
                }
            }
        }
    }

    let pairs_json = serde_json::to_string(&pairs).unwrap_or_else(|_| "[]".to_string());
    let script = format!(
        r#"(() => {{
  try {{
    const gen = (window.__gnBilingualGen || 0) + 1;
    window.__gnBilingualGen = gen;
    window.__gnBilingualActive = true;
    const pairs = {pairs_json};
    const candidates = Array.from(document.querySelectorAll('article p, main p, p, h1, h2, h3, blockquote'));
    for (const [prefix, translated] of pairs) {{
      if (window.__gnBilingualGen !== gen || !window.__gnBilingualActive) return;
      const target = candidates.find((el) => {{
        if (el.getAttribute('data-gn-bilingual-done') === '1') return false;
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        return txt.length >= 16 && txt.includes(prefix.slice(0, 24));
      }});
      if (!target) continue;
      target.setAttribute('data-gn-bilingual-done', '1');
      const node = document.createElement('div');
      node.setAttribute('data-gn-bilingual-node', '1');
      node.style.cssText = 'margin:4px 0 10px;padding:6px 10px;border-left:2px solid #9B2C2C;background:rgba(155,44,44,0.05);font-size:0.94em;line-height:1.65;color:inherit;';
      node.textContent = translated;
      target.insertAdjacentElement('afterend', node);
    }}
  }} catch (_) {{}}
}})();"#,
    );
    let _ = webview.eval(script);
    let rt = state.reader_lock();
    Ok(rt.to_dto())
}

/// Remove all injected bilingual `textContent` nodes from the isolated Child WebView2.
#[tauri::command]
pub async fn reader_webview_bilingual_restore(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<ReaderWebStateDto, String> {
    if let Some(webview) = app.get_webview(READER_WEBVIEW_LABEL) {
        let _ = webview.eval(BILINGUAL_RESTORE_JS);
    }
    let rt = state.reader_lock();
    Ok(rt.to_dto())
}
