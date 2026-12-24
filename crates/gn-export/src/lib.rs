#![forbid(unsafe_code)]
//! GlassNews Rust v2 — Publishing, Typst PDF, editorial HTML, 3:4 PNG cards,
//! academic citations, Markdown Vault, and loopback SiYuan export (`gn-export`).

pub mod broadsheet_html;
pub mod citations;
pub mod png_card;
pub mod siyuan;
pub mod typst_pdf;
pub mod vault_export;
pub mod wechat_html;

pub use broadsheet_html::{
    render_broadsheet_html, BroadsheetArticleInput, BroadsheetExportKind, BroadsheetHtmlRequest,
    BroadsheetHtmlResult, BroadsheetSectionEntry,
};
pub use citations::{
    build_bilibili_storyboard, build_xiaohongshu_copy, export_citations, CitationFormat,
    CitationSource,
};
pub use png_card::{
    render_editorial_card_png, save_png_cards, EditorialCardInput, PngCardInput, SavePngCardsResult,
};
pub use siyuan::{
    build_siyuan_doc_path, export_dossier_to_siyuan, list_siyuan_notebooks,
    test_siyuan_connection, validate_siyuan_base_url, SiyuanExportResult, SiyuanNotebook,
    SiyuanTestResult, DEFAULT_SIYUAN_BASE_URL,
};
pub use typst_pdf::{
    compile_article_pdf, compile_broadsheet_pdf, compile_typst_to_pdf, PdfArticleBlock,
    PdfArticleInput, PdfExportResult,
};
pub use vault_export::{
    export_markdown_to_vault, extract_frontmatter_glassnews_id, resolve_safe_vault_path,
    sanitize_vault_subdir, sanitize_windows_filename, save_text_file_atomic, VaultExportConfig,
    VaultExportRequest, VaultExportResult,
};
pub use wechat_html::{markdown_to_wechat_html, sanitize_wechat_html};
