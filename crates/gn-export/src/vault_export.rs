//! Local Markdown Vault exporter (Obsidian / Logseq / arbitrary folder).
//!
//! Security & integrity invariants:
//! - Guards Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`9`, `LPT1`–`9`).
//! - Prevents path traversal (`..`, drive prefixes, absolute subdirs).
//! - Verifies YAML frontmatter `glassnews_id` ownership before overwriting (`update-owned` vs `suffix`).
//! - Atomic write (`tmp` + `rename`).

use std::fs;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

const WINDOWS_RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Vault configuration matching `electron/vault-export-service.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultExportConfig {
    pub directory: String,
    pub layout: String, // "subfolders" | "flat"
    pub articles_dir: String,
    pub briefings_dir: String,
    pub topics_dir: String,
    pub dossiers_dir: Option<String>,
    pub conflict_policy: String, // "update-owned" | "suffix"
}

impl Default for VaultExportConfig {
    fn default() -> Self {
        Self {
            directory: String::new(),
            layout: "subfolders".to_string(),
            articles_dir: "Articles".to_string(),
            briefings_dir: "Briefings".to_string(),
            topics_dir: "Topics".to_string(),
            dossiers_dir: Some("Dossiers".to_string()),
            conflict_policy: "update-owned".to_string(),
        }
    }
}

/// Vault export request matching `src/contracts/r8.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultExportRequest {
    pub kind: String,
    pub glassnews_id: String,
    pub title: String,
    pub markdown: String,
    pub suggested_filename: Option<String>,
}

/// Vault export result matching `src/contracts/r8.ts`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultExportResult {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub canceled: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relative_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Sanitize a filename stem safely for Windows & POSIX filesystems.
#[must_use]
pub fn sanitize_windows_filename(raw: &str, fallback: &str) -> String {
    let trimmed = raw.trim();
    let without_ext = trimmed
        .strip_suffix(".md")
        .or_else(|| trimmed.strip_suffix(".MD"))
        .unwrap_or(trimmed);
    let mut cleaned = String::with_capacity(without_ext.len());
    for ch in without_ext.chars() {
        if (ch as u32) < 0x20 || ch as u32 == 0x7f {
            continue;
        }
        if matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
            cleaned.push(' ');
        } else {
            cleaned.push(ch);
        }
    }
    let collapsed: String = cleaned
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_end_matches(['.', ' '])
        .chars()
        .take(80)
        .collect();
    let mut final_name = collapsed.trim().trim_end_matches(['.', ' ']).to_string();
    if final_name.is_empty() || final_name == "." || final_name == ".." {
        final_name = fallback.to_string();
    }
    let upper_base = final_name
        .split('.')
        .next()
        .unwrap_or("")
        .to_ascii_uppercase();
    if WINDOWS_RESERVED.contains(&upper_base.as_str()) {
        final_name = format!("_{final_name}");
    }
    final_name
}

/// Sanitize a relative subfolder inside the vault; returns `None` on path traversal attempts.
#[must_use]
pub fn sanitize_vault_subdir(raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Some(PathBuf::new());
    }
    if Path::new(trimmed).is_absolute()
        || (trimmed.len() >= 2 && trimmed.as_bytes()[1] == b':' && trimmed.as_bytes()[0].is_ascii_alphabetic())
    {
        return None;
    }
    let mut out = PathBuf::new();
    for seg in trimmed.split(['/', '\\']).filter(|s| !s.is_empty()) {
        if seg == "." || seg == ".." {
            return None;
        }
        let cleaned = sanitize_windows_filename(seg, "");
        if cleaned.is_empty() {
            return None;
        }
        out.push(cleaned);
    }
    Some(out)
}

/// Resolve a safe `.md` target inside `vault_dir` that can never escape `vault_dir`.
pub fn resolve_safe_vault_path(
    vault_dir: &str,
    subdir: &str,
    filename_base: &str,
) -> Result<(PathBuf, String), String> {
    let trimmed_vault = vault_dir.trim();
    let vault_path = Path::new(trimmed_vault);
    if trimmed_vault.is_empty() || !vault_path.is_absolute() {
        return Err("请先在设置中选择有效的本地笔记库目录".to_string());
    }
    let safe_sub = sanitize_vault_subdir(subdir)
        .ok_or_else(|| "笔记库子目录路径非法，已阻止路径穿越".to_string())?;
    let safe_base = sanitize_windows_filename(filename_base, "glassnews-note");
    let file_name = format!("{safe_base}.md");
    let full_path = if safe_sub.as_os_str().is_empty() {
        vault_path.join(&file_name)
    } else {
        vault_path.join(&safe_sub).join(&file_name)
    };
    let rel = full_path
        .strip_prefix(vault_path)
        .map_err(|_| "目标文件路径越界，已阻止写入".to_string())?;
    if rel
        .components()
        .any(|c| matches!(c, Component::ParentDir | Component::RootDir | Component::Prefix(_)))
    {
        return Err("目标文件路径越界，已阻止写入".to_string());
    }
    let rel_str = rel.to_string_lossy().replace('\\', "/");
    Ok((full_path, rel_str))
}

/// Extract `glassnews_id` from leading YAML frontmatter (`--- ... ---`).
#[must_use]
pub fn extract_frontmatter_glassnews_id(markdown: &str) -> Option<String> {
    let head: String = markdown.chars().take(4096).collect();
    let rest = head.strip_prefix("---\r\n").or_else(|| head.strip_prefix("---\n"))?;
    let end = rest.find("\n---")?;
    let fm = &rest[..end];
    for line in fm.lines() {
        if let Some((k, v)) = line.split_once(':') {
            if k.trim() == "glassnews_id" {
                let raw = v.trim();
                if raw.is_empty() {
                    return None;
                }
                let unquoted = raw
                    .strip_prefix('"')
                    .and_then(|s| s.strip_suffix('"'))
                    .or_else(|| raw.strip_prefix('\'').and_then(|s| s.strip_suffix('\'')))
                    .unwrap_or(raw);
                return Some(unquoted.to_string());
            }
        }
    }
    None
}

/// Atomically write UTF-8 text to `path` using a sibling temp file + rename.
pub fn save_text_file_atomic(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("无法创建目录: {e}"))?;
        }
    }
    let tmp = path.with_extension("tmp.gn");
    fs::write(&tmp, content.as_bytes()).map_err(|e| format!("写入临时文件失败: {e}"))?;
    if let Err(err) = fs::rename(&tmp, path) {
        // On Windows, if destination exists, remove+rename fallback.
        if path.exists() {
            let _ = fs::remove_file(path);
            if fs::rename(&tmp, path).is_ok() {
                return Ok(());
            }
        }
        let _ = fs::remove_file(&tmp);
        return Err(format!("替换目标文件失败: {err}"));
    }
    Ok(())
}

fn kind_subdir<'a>(kind: &str, cfg: &'a VaultExportConfig) -> &'a str {
    if cfg.layout == "flat" {
        return "";
    }
    match kind {
        "article" => {
            if cfg.articles_dir.is_empty() { "Articles" } else { &cfg.articles_dir }
        }
        "briefing" => {
            if cfg.briefings_dir.is_empty() { "Briefings" } else { &cfg.briefings_dir }
        }
        "topic" => {
            if cfg.topics_dir.is_empty() { "Topics" } else { &cfg.topics_dir }
        }
        "dossier" => cfg
            .dossiers_dir
            .as_deref()
            .filter(|s| !s.is_empty())
            .unwrap_or("Dossiers"),
        "highlights" => "Highlights",
        _ => "",
    }
}

/// Export a Markdown document into the user's configured Vault directory.
pub fn export_markdown_to_vault(
    request: &VaultExportRequest,
    cfg: &VaultExportConfig,
) -> VaultExportResult {
    if cfg.directory.trim().is_empty() {
        return VaultExportResult {
            ok: false,
            canceled: None,
            file_path: None,
            relative_path: None,
            action: None,
            error: Some("尚未绑定本地笔记库文件夹，请先在设置中选择目录".to_string()),
        };
    }
    let subdir = kind_subdir(&request.kind, cfg);
    let base_name = request
        .suggested_filename
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&request.title);
    let (mut target_path, mut rel_path) = match resolve_safe_vault_path(&cfg.directory, subdir, base_name) {
        Ok(pair) => pair,
        Err(err) => {
            return VaultExportResult {
                ok: false,
                canceled: None,
                file_path: None,
                relative_path: None,
                action: None,
                error: Some(err),
            };
        }
    };

    let mut action = "created";
    if target_path.exists() {
        let owned = cfg.conflict_policy != "suffix"
            && fs::read_to_string(&target_path)
                .ok()
                .and_then(|existing| extract_frontmatter_glassnews_id(&existing))
                .is_some_and(|id| !request.glassnews_id.is_empty() && id == request.glassnews_id);
        if owned {
            action = "updated";
        } else {
            let mut picked = None;
            for n in 2..=200 {
                let candidate_base = format!("{base_name}-{n}");
                if let Ok((p, r)) = resolve_safe_vault_path(&cfg.directory, subdir, &candidate_base) {
                    if !p.exists() {
                        picked = Some((p, r));
                        break;
                    }
                }
            }
            match picked {
                Some((p, r)) => {
                    target_path = p;
                    rel_path = r;
                    action = "suffixed";
                }
                None => {
                    return VaultExportResult {
                        ok: false,
                        canceled: None,
                        file_path: None,
                        relative_path: None,
                        action: None,
                        error: Some("同名笔记过多，无法生成可用后缀文件名".to_string()),
                    };
                }
            }
        }
    }

    if let Err(err) = save_text_file_atomic(&target_path, &request.markdown) {
        return VaultExportResult {
            ok: false,
            canceled: None,
            file_path: None,
            relative_path: None,
            action: None,
            error: Some(err),
        };
    }

    VaultExportResult {
        ok: true,
        canceled: Some(false),
        file_path: Some(target_path.to_string_lossy().into_owned()),
        relative_path: Some(rel_path),
        action: Some(action.to_string()),
        error: None,
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn guards_windows_reserved_names_path_traversal_and_ownership() {
        assert_eq!(sanitize_windows_filename("CON", "note"), "_CON");
        assert_eq!(sanitize_windows_filename("nul.md", "note"), "_nul");
        assert!(sanitize_vault_subdir("../escape").is_none());
        assert!(sanitize_vault_subdir(r"C:\Windows").is_none());

        let dir = tempfile::tempdir().unwrap();
        let cfg = VaultExportConfig {
            directory: dir.path().to_string_lossy().into_owned(),
            ..Default::default()
        };
        let md = "---\nglassnews_id: \"dos_1\"\n---\n# Hello\n";
        let r1 = export_markdown_to_vault(
            &VaultExportRequest {
                kind: "dossier".to_string(),
                glassnews_id: "dos_1".to_string(),
                title: "测试选题".to_string(),
                markdown: md.to_string(),
                suggested_filename: None,
            },
            &cfg,
        );
        assert!(r1.ok);
        assert_eq!(r1.action.as_deref(), Some("created"));

        // Same glassnews_id updates in place.
        let r2 = export_markdown_to_vault(
            &VaultExportRequest {
                kind: "dossier".to_string(),
                glassnews_id: "dos_1".to_string(),
                title: "测试选题".to_string(),
                markdown: format!("{md}updated"),
                suggested_filename: None,
            },
            &cfg,
        );
        assert!(r2.ok);
        assert_eq!(r2.action.as_deref(), Some("updated"));

        // Different glassnews_id gets suffixed (never overwrites user's unrelated note).
        let r3 = export_markdown_to_vault(
            &VaultExportRequest {
                kind: "dossier".to_string(),
                glassnews_id: "dos_2".to_string(),
                title: "测试选题".to_string(),
                markdown: "# Other".to_string(),
                suggested_filename: None,
            },
            &cfg,
        );
        assert!(r3.ok);
        assert_eq!(r3.action.as_deref(), Some("suffixed"));
    }
}
