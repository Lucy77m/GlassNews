//! Pure Rust 3:4 editorial PNG card renderer (`tiny-skia` + `ab_glyph`)
//! and safe PNG data-URL card saver.

use std::fs;
use std::path::{Path, PathBuf};

use ab_glyph::{Font, FontRef, PxScale, ScaleFont};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{Deserialize, Serialize};
use tiny_skia::{Color, FillRule, Paint, PathBuilder, Pixmap, Rect, Transform};

use crate::vault_export::sanitize_windows_filename;

/// Card dimensions (3:4 vertical editorial card: 1080 × 1440).
pub const CARD_WIDTH: u32 = 1080;
pub const CARD_HEIGHT: u32 = 1440;

/// Editorial 3:4 card content input.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorialCardInput {
    pub kicker: String,
    pub title: String,
    pub bullets: Vec<String>,
    pub footer: String,
    pub paper_theme: Option<String>,
}

/// Pre-rendered PNG card payload from frontend canvas export (`savePngCards`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PngCardInput {
    pub filename: String,
    pub data_url: String,
}

/// Outcome of saving PNG cards to disk.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavePngCardsResult {
    pub ok: bool,
    pub canceled: Option<bool>,
    pub directory: Option<String>,
    pub saved_count: usize,
    pub files: Vec<String>,
    pub error: Option<String>,
}

fn load_card_font_bytes() -> Option<Vec<u8>> {
    for path_str in [
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\simhei.ttf",
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ] {
        let p = Path::new(path_str);
        if p.is_file() {
            if let Ok(bytes) = fs::read(p) {
                return Some(bytes);
            }
        }
    }
    None
}

fn rgba_u8(hex: (u8, u8, u8)) -> Color {
    Color::from_rgba8(hex.0, hex.1, hex.2, 255)
}

type Rgb = (u8, u8, u8);

fn theme_rgb(theme: Option<&str>) -> (Rgb, Rgb, Rgb, Rgb) {
    // (bg, ink, muted, accent)
    match theme.unwrap_or("studio-white") {
        "ivory-carbon" => ((251, 247, 240), (30, 29, 26), (110, 102, 92), (180, 83, 9)),
        "newsprint-burgundy" => ((246, 241, 234), (35, 31, 29), (110, 98, 91), (139, 38, 53)),
        "stone-pine" => ((244, 245, 242), (29, 36, 33), (94, 107, 100), (36, 92, 70)),
        "charcoal-ink" => ((28, 29, 32), (236, 234, 228), (164, 160, 151), (217, 130, 69)),
        _ => ((255, 255, 255), (25, 25, 24), (107, 107, 104), (155, 44, 44)),
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_wrapped_text(
    pixmap: &mut Pixmap,
    font: &FontRef<'_>,
    text: &str,
    x_start: f32,
    mut y: f32,
    max_width: f32,
    font_size: f32,
    line_height: f32,
    color: (u8, u8, u8),
    max_lines: usize,
) -> f32 {
    let scale = PxScale::from(font_size);
    let scaled = font.as_scaled(scale);
    let mut lines: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut cur_w = 0.0_f32;

    for ch in text.chars() {
        if ch == '\n' {
            lines.push(std::mem::take(&mut current));
            cur_w = 0.0;
            if lines.len() >= max_lines {
                break;
            }
            continue;
        }
        let gid = font.glyph_id(ch);
        let adv = scaled.h_advance(gid);
        if cur_w + adv > max_width && !current.is_empty() {
            lines.push(std::mem::take(&mut current));
            cur_w = 0.0;
            if lines.len() >= max_lines {
                break;
            }
        }
        current.push(ch);
        cur_w += adv;
    }
    if !current.is_empty() && lines.len() < max_lines {
        lines.push(current);
    }

    let w = pixmap.width() as i32;
    let h = pixmap.height() as i32;
    let data = pixmap.data_mut();

    for line in &lines {
        let mut pen_x = x_start;
        let baseline = y + scaled.ascent();
        for ch in line.chars() {
            let gid = font.glyph_id(ch);
            let glyph = gid.with_scale_and_position(scale, ab_glyph::point(pen_x, baseline));
            if let Some(outlined) = font.outline_glyph(glyph) {
                let bounds = outlined.px_bounds();
                outlined.draw(|gx, gy, cov| {
                    let px = bounds.min.x as i32 + gx as i32;
                    let py = bounds.min.y as i32 + gy as i32;
                    if px >= 0 && px < w && py >= 0 && py < h {
                        let alpha = (cov.clamp(0.0, 1.0) * 255.0) as u32;
                        if alpha > 0 {
                            let idx = ((py * w + px) * 4) as usize;
                            let inv = 255 - alpha;
                            data[idx] = ((u32::from(color.0) * alpha + u32::from(data[idx]) * inv) / 255) as u8;
                            data[idx + 1] = ((u32::from(color.1) * alpha + u32::from(data[idx + 1]) * inv) / 255) as u8;
                            data[idx + 2] = ((u32::from(color.2) * alpha + u32::from(data[idx + 2]) * inv) / 255) as u8;
                            data[idx + 3] = 255;
                        }
                    }
                });
            }
            pen_x += scaled.h_advance(gid);
        }
        y += line_height;
    }
    y
}

/// Render a 1080×1440 (3:4) editorial PNG card purely in Rust.
pub fn render_editorial_card_png(input: &EditorialCardInput) -> Result<Vec<u8>, String> {
    let mut pixmap = Pixmap::new(CARD_WIDTH, CARD_HEIGHT)
        .ok_or_else(|| "failed to allocate 3:4 card pixmap".to_string())?;
    let (bg, ink, muted, accent) = theme_rgb(input.paper_theme.as_deref());
    pixmap.fill(rgba_u8(bg));

    // Top masthead accent bar
    if let Some(rect) = Rect::from_xywh(80.0, 76.0, 920.0, 10.0) {
        let mut paint = Paint::default();
        paint.set_color(rgba_u8(accent));
        let path = PathBuilder::from_rect(rect);
        pixmap.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);
    }
    // Bottom hairline rule
    if let Some(rect) = Rect::from_xywh(80.0, 1300.0, 920.0, 2.0) {
        let mut paint = Paint::default();
        paint.set_color(rgba_u8(muted));
        let path = PathBuilder::from_rect(rect);
        pixmap.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);
    }

    if let Some(font_bytes) = load_card_font_bytes() {
        if let Ok(font) = FontRef::try_from_slice(&font_bytes) {
            let mut y = 116.0_f32;
            y = draw_wrapped_text(&mut pixmap, &font, &input.kicker, 80.0, y, 920.0, 28.0, 38.0, accent, 2);
            y += 18.0;
            y = draw_wrapped_text(&mut pixmap, &font, &input.title, 80.0, y, 920.0, 56.0, 74.0, ink, 4);
            y += 32.0;
            for (idx, bullet) in input.bullets.iter().take(5).enumerate() {
                let line = format!("{}. {}", idx + 1, bullet.trim());
                y = draw_wrapped_text(&mut pixmap, &font, &line, 80.0, y, 920.0, 34.0, 50.0, ink, 3);
                y += 16.0;
                if y > 1220.0 {
                    break;
                }
            }
            let _ = draw_wrapped_text(&mut pixmap, &font, &input.footer, 80.0, 1326.0, 920.0, 24.0, 34.0, muted, 1);
        }
    }

    pixmap
        .encode_png()
        .map_err(|e| format!("failed to encode 3:4 PNG card: {e}"))
}

/// Safely save one or more `data:image/png;base64,...` cards into `target_dir`.
pub fn save_png_cards(target_dir: &Path, cards: &[PngCardInput]) -> SavePngCardsResult {
    if cards.is_empty() {
        return SavePngCardsResult {
            ok: false,
            canceled: None,
            directory: None,
            saved_count: 0,
            files: Vec::new(),
            error: Some("没有可保存的图片卡片".to_string()),
        };
    }
    if let Err(e) = fs::create_dir_all(target_dir) {
        return SavePngCardsResult {
            ok: false,
            canceled: None,
            directory: None,
            saved_count: 0,
            files: Vec::new(),
            error: Some(format!("无法创建目标目录: {e}")),
        };
    }
    let mut files = Vec::new();
    for (idx, card) in cards.iter().enumerate() {
        let Some(b64) = card
            .data_url
            .trim()
            .strip_prefix("data:image/png;base64,")
        else {
            continue;
        };
        let Ok(bytes) = BASE64.decode(b64) else {
            continue;
        };
        if !bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
            continue;
        }
        let stem = card
            .filename
            .trim()
            .trim_end_matches(".png")
            .trim_end_matches(".PNG");
        let safe_stem = sanitize_windows_filename(stem, &format!("card-{}", idx + 1));
        let path: PathBuf = target_dir.join(format!("{safe_stem}.png"));
        if fs::write(&path, &bytes).is_ok() {
            files.push(path.to_string_lossy().into_owned());
        }
    }
    SavePngCardsResult {
        ok: !files.is_empty(),
        canceled: Some(false),
        directory: Some(target_dir.to_string_lossy().into_owned()),
        saved_count: files.len(),
        files,
        error: None,
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn renders_valid_3x4_editorial_png_card() {
        let png = render_editorial_card_png(&EditorialCardInput {
            kicker: "GLASSNEWS · 深度选题卡".to_string(),
            title: "纯 Rust 印刷级新闻工作台".to_string(),
            bullets: vec![
                "零 Key 免费实时热点与跨语同题聚合".to_string(),
                "12 路公开只读热议与 Typst 印刷排版".to_string(),
            ],
            footer: "GlassNews Rust v2".to_string(),
            paper_theme: Some("newsprint-burgundy".to_string()),
        })
        .unwrap();
        assert!(png.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]));
        assert!(png.len() > 2000);
    }
}
