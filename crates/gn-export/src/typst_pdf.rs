//! Pure Rust Typst editorial PDF renderer (`typst` + `typst-pdf`).
//!
//! Zero hidden browser process, zero JavaScript execution surface.
//! Loads Windows CJK & Latin system fonts (`msyh.ttc`, `simsun.ttc`, `segoeui.ttf`, `arial.ttf`)
//! so Chinese, Japanese, Korean, and English broadsheets & articles typeset crisply.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use typst::diag::{FileError, FileResult};
use typst::foundations::{Bytes, Datetime, Duration as TypstDuration};
use typst::syntax::{FileId, RootedPath, Source, VirtualPath, VirtualRoot};
use typst::text::{Font, FontBook};
use typst::utils::LazyHash;
use typst::{Library, LibraryExt, World};
use typst_layout::PagedDocument;
use typst_pdf::PdfOptions;

/// Article block input for Typst PDF compilation.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfArticleBlock {
    #[serde(rename = "type")]
    pub block_type: String,
    pub level: Option<u8>,
    pub text: Option<String>,
    pub ordered: Option<bool>,
    pub items: Option<Vec<String>>,
    pub alt: Option<String>,
}

/// Input for single-article or dossier PDF export.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfArticleInput {
    pub title: String,
    pub subtitle: Option<String>,
    pub source_url: Option<String>,
    pub paper_theme: Option<String>,
    pub blocks: Vec<PdfArticleBlock>,
}

/// PDF export outcome.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfExportResult {
    pub ok: bool,
    pub file_path: Option<String>,
    pub bytes: usize,
    pub error: Option<String>,
}

struct FontCache {
    book: LazyHash<FontBook>,
    fonts: Vec<Font>,
    primary_family: String,
}

fn load_system_fonts() -> &'static FontCache {
    static CACHE: OnceLock<FontCache> = OnceLock::new();
    CACHE.get_or_init(|| {
        let mut book = FontBook::new();
        let mut fonts = Vec::new();
        let mut primary_family = String::new();

        let candidates: &[&str] = &[
            r"C:\Windows\Fonts\msyh.ttc",
            r"C:\Windows\Fonts\msyhbd.ttc",
            r"C:\Windows\Fonts\simsun.ttc",
            r"C:\Windows\Fonts\simhei.ttf",
            r"C:\Windows\Fonts\segoeui.ttf",
            r"C:\Windows\Fonts\segoeuib.ttf",
            r"C:\Windows\Fonts\arial.ttf",
            r"C:\Windows\Fonts\arialbd.ttf",
            r"C:\Windows\Fonts\georgia.ttf",
            r"C:\Windows\Fonts\consola.ttf",
            // Fallbacks for Linux/CI runners
            "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
            "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        ];

        for path_str in candidates {
            let path = Path::new(path_str);
            if !path.is_file() {
                continue;
            }
            if let Ok(raw) = fs::read(path) {
                let bytes = Bytes::new(raw);
                for font in Font::iter(bytes) {
                    if primary_family.is_empty() {
                        primary_family = font.info().family.clone();
                    }
                    book.push(font.info().clone());
                    fonts.push(font);
                }
            }
        }

        // Last-resort scan of C:\Windows\Fonts for any readable TTF/OTF if candidates were missing.
        if fonts.is_empty() {
            let win_fonts = PathBuf::from(r"C:\Windows\Fonts");
            if let Ok(entries) = fs::read_dir(win_fonts) {
                for entry in entries.flatten().take(40) {
                    let p = entry.path();
                    let ext = p
                        .extension()
                        .and_then(|s| s.to_str())
                        .map(str::to_ascii_lowercase)
                        .unwrap_or_default();
                    if matches!(ext.as_str(), "ttf" | "otf" | "ttc") {
                        if let Ok(raw) = fs::read(&p) {
                            let bytes = Bytes::new(raw);
                            for font in Font::iter(bytes) {
                                if primary_family.is_empty() {
                                    primary_family = font.info().family.clone();
                                }
                                book.push(font.info().clone());
                                fonts.push(font);
                            }
                            if fonts.len() >= 6 {
                                break;
                            }
                        }
                    }
                }
            }
        }

        if primary_family.is_empty() {
            primary_family = "Microsoft YaHei".to_string();
        }

        FontCache {
            book: LazyHash::new(book),
            fonts,
            primary_family,
        }
    })
}

struct GlassNewsTypstWorld {
    library: LazyHash<Library>,
    main_id: FileId,
    main_source: Source,
    files: Mutex<HashMap<FileId, Bytes>>,
}

impl GlassNewsTypstWorld {
    fn new(markup: String) -> Result<Self, String> {
        let vpath = VirtualPath::new("main.typ").map_err(|e| format!("invalid typst path: {e}"))?;
        let main_id = FileId::new(RootedPath::new(VirtualRoot::Project, vpath));
        let main_source = Source::new(main_id, markup);
        Ok(Self {
            library: LazyHash::new(Library::default()),
            main_id,
            main_source,
            files: Mutex::new(HashMap::new()),
        })
    }
}

impl World for GlassNewsTypstWorld {
    fn library(&self) -> &LazyHash<Library> {
        &self.library
    }

    fn book(&self) -> &LazyHash<FontBook> {
        &load_system_fonts().book
    }

    fn main(&self) -> FileId {
        self.main_id
    }

    fn source(&self, id: FileId) -> FileResult<Source> {
        if id == self.main_id {
            Ok(self.main_source.clone())
        } else {
            Err(FileError::NotFound(PathBuf::from("unknown.typ")))
        }
    }

    fn file(&self, id: FileId) -> FileResult<Bytes> {
        if let Ok(guard) = self.files.lock() {
            if let Some(b) = guard.get(&id) {
                return Ok(b.clone());
            }
        }
        Err(FileError::NotFound(PathBuf::from("unknown")))
    }

    fn font(&self, index: usize) -> Option<Font> {
        load_system_fonts().fonts.get(index).cloned()
    }

    fn today(&self, _offset: Option<TypstDuration>) -> Option<Datetime> {
        let now = time::OffsetDateTime::now_utc();
        Datetime::from_ymd(now.year(), now.month() as u8, now.day())
    }
}

/// Escape arbitrary text so it is 100% literal inside Typst markup (zero code injection).
#[must_use]
pub fn escape_typst_text(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 16);
    for ch in raw.chars() {
        match ch {
            '\\' | '#' | '*' | '_' | '`' | '$' | '<' | '>' | '@' | '[' | ']' | '~' | '/' => {
                out.push('\\');
                out.push(ch);
            }
            '\0' => {}
            _ => out.push(ch),
        }
    }
    out
}

fn theme_palette(theme: Option<&str>) -> (&'static str, &'static str, &'static str) {
    // (paper_bg, ink_color, accent_color) — strictly mineral light / warm charcoal ink, never #000000
    match theme.unwrap_or("studio-white") {
        "ivory-carbon" => ("#FBF7F0", "#1E1D1A", "#B45309"),
        "newsprint-burgundy" => ("#F6F1EA", "#231F1D", "#8B2635"),
        "stone-pine" => ("#F4F5F2", "#1D2421", "#245C46"),
        "charcoal-ink" => ("#1C1D20", "#ECEAE4", "#D98245"),
        _ => ("#FFFFFF", "#191918", "#9B2C2C"),
    }
}

/// Compile a raw Typst markup document into PDF bytes.
pub fn compile_typst_to_pdf(markup: String) -> Result<Vec<u8>, String> {
    let world = GlassNewsTypstWorld::new(markup)?;
    let warned = typst::compile::<PagedDocument>(&world);
    let document = warned.output.map_err(|errors| {
        errors
            .into_iter()
            .map(|e| e.message.to_string())
            .collect::<Vec<_>>()
            .join("; ")
    })?;
    typst_pdf::pdf(&document, &PdfOptions::default()).map_err(|errors| {
        errors
            .into_iter()
            .map(|e| e.message.to_string())
            .collect::<Vec<_>>()
            .join("; ")
    })
}

/// Render an editorial article / dossier to a Typst-typeset PDF byte vector.
pub fn compile_article_pdf(input: &PdfArticleInput) -> Result<Vec<u8>, String> {
    let fonts = load_system_fonts();
    let (bg, ink, accent) = theme_palette(input.paper_theme.as_deref());
    let family = fonts.primary_family.replace('"', "");

    let mut markup = String::with_capacity(4096);
    markup.push_str(&format!(
        "#set page(paper: \"a4\", margin: (x: 22mm, y: 22mm), fill: rgb(\"{bg}\"), footer: align(right, text(size: 8.5pt, fill: rgb(\"{ink}\").lighten(45%))[GlassNews Editorial Print · #context counter(page).display(\"1 / 1\", both: true)]))\n"
    ));
    markup.push_str(&format!(
        "#set text(font: (\"{family}\", \"Microsoft YaHei\", \"SimSun\", \"Segoe UI\", \"Arial\"), size: 10.5pt, fill: rgb(\"{ink}\"), lang: \"zh\")\n"
    ));
    markup.push_str("#set par(leading: 0.85em, justify: true)\n");
    markup.push_str(&format!(
        "#line(length: 100%, stroke: 1.6pt + rgb(\"{accent}\"))\n#v(6pt)\n"
    ));
    markup.push_str(&format!(
        "#text(size: 19pt, weight: \"bold\", fill: rgb(\"{ink}\"))[{}]\n#v(4pt)\n",
        escape_typst_text(input.title.trim())
    ));
    if let Some(sub) = input.subtitle.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        markup.push_str(&format!(
            "#text(size: 10pt, fill: rgb(\"{ink}\").lighten(35%))[{}]\n#v(4pt)\n",
            escape_typst_text(sub)
        ));
    }
    if let Some(url) = input.source_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        markup.push_str(&format!(
            "#text(size: 8.5pt, fill: rgb(\"{accent}\"))[来源：{}]\n#v(6pt)\n",
            escape_typst_text(url)
        ));
    }
    markup.push_str(&format!(
        "#line(length: 100%, stroke: 0.5pt + rgb(\"{ink}\").lighten(72%))\n#v(10pt)\n"
    ));

    for block in &input.blocks {
        match block.block_type.as_str() {
            "heading" => {
                if let Some(t) = block.text.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    let size = if block.level.unwrap_or(2) <= 2 { "13.5pt" } else { "11.5pt" };
                    markup.push_str(&format!(
                        "#v(8pt)\n#text(size: {size}, weight: \"bold\", fill: rgb(\"{ink}\"))[{}]\n#v(4pt)\n",
                        escape_typst_text(t)
                    ));
                }
            }
            "blockquote" => {
                if let Some(t) = block.text.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    markup.push_str(&format!(
                        "#v(4pt)\n#block(inset: (left: 10pt, top: 4pt, bottom: 4pt), stroke: (left: 2pt + rgb(\"{accent}\")))[#text(style: \"italic\", fill: rgb(\"{ink}\").lighten(20%))[{}]]\n#v(6pt)\n",
                        escape_typst_text(t)
                    ));
                }
            }
            "list" => {
                if let Some(items) = block.items.as_ref() {
                    let ordered = block.ordered.unwrap_or(false);
                    for (idx, item) in items.iter().enumerate() {
                        let clean = item.trim();
                        if clean.is_empty() {
                            continue;
                        }
                        if ordered {
                            markup.push_str(&format!(
                                "{}. {}\n",
                                idx + 1,
                                escape_typst_text(clean)
                            ));
                        } else {
                            markup.push_str(&format!("- {}\n", escape_typst_text(clean)));
                        }
                    }
                    markup.push_str("#v(6pt)\n");
                }
            }
            "code" => {
                if let Some(t) = block.text.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    markup.push_str(&format!(
                        "#v(4pt)\n#block(width: 100%, inset: 8pt, radius: 3pt, fill: rgb(\"{ink}\").lighten(92%))[#text(size: 9pt)[{}]]\n#v(6pt)\n",
                        escape_typst_text(t)
                    ));
                }
            }
            "image" => {
                if let Some(alt) = block.alt.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    markup.push_str(&format!(
                        "#text(size: 9pt, fill: rgb(\"{ink}\").lighten(40%))[[配图：{}]]\n#v(6pt)\n",
                        escape_typst_text(alt)
                    ));
                }
            }
            _ => {
                if let Some(t) = block.text.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    markup.push_str(&format!("{}\n\n", escape_typst_text(t)));
                }
            }
        }
    }

    compile_typst_to_pdf(markup)
}

/// Compile a multi-entry broadsheet digest (daily / weekly) to PDF bytes.
pub fn compile_broadsheet_pdf(
    headline: &str,
    subtitle: &str,
    entries: &[(String, String, String)],
    paper_theme: Option<&str>,
) -> Result<Vec<u8>, String> {
    let mut blocks = Vec::new();
    for (title, meta, summary) in entries {
        blocks.push(PdfArticleBlock {
            block_type: "heading".to_string(),
            level: Some(2),
            text: Some(title.clone()),
            ordered: None,
            items: None,
            alt: None,
        });
        if !meta.trim().is_empty() {
            blocks.push(PdfArticleBlock {
                block_type: "blockquote".to_string(),
                level: None,
                text: Some(meta.clone()),
                ordered: None,
                items: None,
                alt: None,
            });
        }
        if !summary.trim().is_empty() {
            blocks.push(PdfArticleBlock {
                block_type: "paragraph".to_string(),
                level: None,
                text: Some(summary.clone()),
                ordered: None,
                items: None,
                alt: None,
            });
        }
    }
    compile_article_pdf(&PdfArticleInput {
        title: headline.to_string(),
        subtitle: Some(subtitle.to_string()),
        source_url: None,
        paper_theme: paper_theme.map(ToOwned::to_owned),
        blocks,
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn compiles_real_typst_pdf_with_cjk_and_special_chars() {
        let pdf = compile_article_pdf(&PdfArticleInput {
            title: "GlassNews 印刷级排版测试 #1 [Typst]".to_string(),
            subtitle: Some("2026-12-25 · 编辑大报纸面".to_string()),
            source_url: Some("https://example.com/article?a=1&b=2".to_string()),
            paper_theme: Some("ivory-carbon".to_string()),
            blocks: vec![
                PdfArticleBlock {
                    block_type: "heading".to_string(),
                    level: Some(2),
                    text: Some("一、核心摘要".to_string()),
                    ordered: None,
                    items: None,
                    alt: None,
                },
                PdfArticleBlock {
                    block_type: "paragraph".to_string(),
                    level: None,
                    text: Some("纯 Rust Typst 排版引擎支持中文与英文混排，特殊符号 # * _ $ <script> 均自动转义。".to_string()),
                    ordered: None,
                    items: None,
                    alt: None,
                },
                PdfArticleBlock {
                    block_type: "blockquote".to_string(),
                    level: None,
                    text: Some("“编辑大报应克制留白、零脚本、零外部依赖。”".to_string()),
                    ordered: None,
                    items: None,
                    alt: None,
                },
                PdfArticleBlock {
                    block_type: "list".to_string(),
                    level: None,
                    text: None,
                    ordered: Some(false),
                    items: Some(vec!["条目一".to_string(), "条目二".to_string()]),
                    alt: None,
                },
            ],
        })
        .expect("Typst PDF compilation must succeed");

        assert!(pdf.starts_with(b"%PDF-"), "output must be valid PDF header");
        assert!(pdf.len() > 1000, "compiled PDF must be non-trivial");
    }
}
