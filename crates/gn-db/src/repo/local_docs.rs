use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::error::DbError;
use crate::repo::search::{delete_search_doc, upsert_search_doc, SearchDoc};

/// Maximum accepted raw size for local imported documents (5 MiB).
pub const MAX_LOCAL_DOC_BYTES: usize = 5 * 1024 * 1024;

/// Local imported document metadata.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalImportedDocMeta {
    pub id: String,
    pub doc_url: String,
    pub file_name: String,
    pub format: String,
    pub title: String,
    pub byte_size: i64,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

/// Full local imported document including `blocks_json` and `plain_text`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalImportedDocRow {
    pub meta: LocalImportedDocMeta,
    pub blocks_json: String,
    pub plain_text: String,
}

fn infer_format(file_name: &str) -> Result<&'static str, DbError> {
    let lower = file_name.trim().to_ascii_lowercase();
    if lower.ends_with(".md") || lower.ends_with(".markdown") {
        Ok("md")
    } else if lower.ends_with(".html") || lower.ends_with(".htm") {
        Ok("html")
    } else if lower.ends_with(".txt") {
        Ok("txt")
    } else {
        Err(DbError::Unavailable(
            "only .md, .html, and .txt files are supported".to_string(),
        ))
    }
}

fn strip_html_tags(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut in_tag = false;
    for ch in raw.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out
}

/// Parse `.md` / `.html` / `.txt` into safe `ArticleBlock[]` JSON and plain text.
pub fn parse_local_doc_content(
    file_name: &str,
    format: &str,
    content: &str,
) -> (String, String, String) {
    let normalized = content.replace("\r\n", "\n").replace('\r', "\n");
    let text_source = if format == "html" {
        strip_html_tags(&normalized)
    } else {
        normalized
    };

    let mut title: Option<String> = None;
    let mut blocks: Vec<serde_json::Value> = Vec::new();
    let mut plain_lines: Vec<String> = Vec::new();
    let mut in_code = false;
    let mut code_buf: Vec<String> = Vec::new();
    let mut list_buf: Vec<String> = Vec::new();

    let flush_list = |list_buf: &mut Vec<String>, blocks: &mut Vec<serde_json::Value>| {
        if !list_buf.is_empty() {
            blocks.push(serde_json::json!({
                "type": "list",
                "ordered": false,
                "items": std::mem::take(list_buf),
            }));
        }
    };

    for line in text_source.lines() {
        let trimmed = line.trim();
        if format == "md" && trimmed.starts_with("```") {
            flush_list(&mut list_buf, &mut blocks);
            if in_code {
                let code_text = code_buf.join("\n");
                if !code_text.is_empty() {
                    blocks.push(serde_json::json!({ "type": "code", "text": code_text }));
                    plain_lines.push(code_text);
                }
                code_buf.clear();
                in_code = false;
            } else {
                in_code = true;
            }
            continue;
        }
        if in_code {
            code_buf.push(line.to_string());
            continue;
        }
        if trimmed.is_empty() {
            flush_list(&mut list_buf, &mut blocks);
            continue;
        }
        if format == "md" {
            if let Some(rest) = trimmed.strip_prefix("# ") {
                flush_list(&mut list_buf, &mut blocks);
                let text = rest.trim().to_string();
                if title.is_none() && !text.is_empty() {
                    title = Some(text.clone());
                }
                if !text.is_empty() {
                    blocks.push(serde_json::json!({ "type": "heading", "level": 2, "text": text }));
                    plain_lines.push(text);
                }
                continue;
            }
            if let Some(rest) = trimmed
                .strip_prefix("## ")
                .or_else(|| trimmed.strip_prefix("### "))
            {
                flush_list(&mut list_buf, &mut blocks);
                let level = if trimmed.starts_with("### ") { 3 } else { 2 };
                let text = rest.trim().to_string();
                if !text.is_empty() {
                    blocks.push(serde_json::json!({ "type": "heading", "level": level, "text": text }));
                    plain_lines.push(text);
                }
                continue;
            }
            if let Some(rest) = trimmed.strip_prefix("> ") {
                flush_list(&mut list_buf, &mut blocks);
                let text = rest.trim().to_string();
                if !text.is_empty() {
                    blocks.push(serde_json::json!({ "type": "blockquote", "text": text }));
                    plain_lines.push(text);
                }
                continue;
            }
            if let Some(rest) = trimmed
                .strip_prefix("- ")
                .or_else(|| trimmed.strip_prefix("* "))
            {
                let text = rest.trim().to_string();
                if !text.is_empty() {
                    plain_lines.push(text.clone());
                    list_buf.push(text);
                }
                continue;
            }
        }
        flush_list(&mut list_buf, &mut blocks);
        blocks.push(serde_json::json!({ "type": "paragraph", "text": trimmed }));
        plain_lines.push(trimmed.to_string());
    }
    flush_list(&mut list_buf, &mut blocks);

    let fallback_title = file_name
        .trim()
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("Local Document")
        .trim_end_matches(".md")
        .trim_end_matches(".markdown")
        .trim_end_matches(".html")
        .trim_end_matches(".htm")
        .trim_end_matches(".txt")
        .to_string();
    let final_title = title
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| {
            if fallback_title.is_empty() {
                "Local Document".to_string()
            } else {
                fallback_title
            }
        });
    let blocks_json = serde_json::to_string(&blocks).unwrap_or_else(|_| "[]".to_string());
    let plain_text = plain_lines.join("\n\n");
    (final_title, blocks_json, plain_text)
}

/// Import a local `.md` / `.html` / `.txt` document (retention-protected).
pub fn import_local_doc(
    conn: &Connection,
    file_name: &str,
    content: &str,
    now_ms: i64,
) -> Result<LocalImportedDocMeta, DbError> {
    if content.len() > MAX_LOCAL_DOC_BYTES {
        return Err(DbError::Unavailable(
            "local document exceeds 5 MiB limit".to_string(),
        ));
    }
    let format = infer_format(file_name)?;
    let clean_name = file_name
        .trim()
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("document.txt")
        .chars()
        .take(180)
        .collect::<String>();
    let (title, blocks_json, plain_text) = parse_local_doc_content(&clean_name, format, content);
    let id = format!("doc_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let doc_url = format!("glassnews-local://doc/{id}");
    let byte_size = i64::try_from(content.len()).unwrap_or(0);
    conn.execute(
        "INSERT INTO local_imported_docs (
            id, doc_url, file_name, format, title, blocks_json, plain_text,
            byte_size, created_at_ms, updated_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
        params![
            id,
            doc_url,
            clean_name,
            format,
            title,
            blocks_json,
            plain_text,
            byte_size,
            now_ms,
        ],
    )?;
    let _ = upsert_search_doc(
        conn,
        &SearchDoc {
            doc_id: format!("local_doc:{id}"),
            kind: "local_doc".to_string(),
            entity_id: id.clone(),
            title: title.clone(),
            body: plain_text.chars().take(8000).collect(),
            tags: format!("local_doc {format} {clean_name}"),
            translation_text: String::new(),
            platform: Some("local".to_string()),
            source_label: Some(clean_name.clone()),
            url: Some(doc_url.clone()),
            published_at_ms: None,
            updated_at_ms: now_ms,
        },
    );
    Ok(LocalImportedDocMeta {
        id,
        doc_url,
        file_name: clean_name,
        format: format.to_string(),
        title,
        byte_size,
        created_at_ms: now_ms,
        updated_at_ms: now_ms,
    })
}

/// List all local imported documents (newest first).
pub fn list_local_docs(conn: &Connection) -> Result<Vec<LocalImportedDocMeta>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT id, doc_url, file_name, format, title, byte_size, created_at_ms, updated_at_ms
         FROM local_imported_docs ORDER BY updated_at_ms DESC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(LocalImportedDocMeta {
            id: row.get(0)?,
            doc_url: row.get(1)?,
            file_name: row.get(2)?,
            format: row.get(3)?,
            title: row.get(4)?,
            byte_size: row.get(5)?,
            created_at_ms: row.get(6)?,
            updated_at_ms: row.get(7)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// Get a local imported document by id or `doc_url`.
pub fn get_local_doc(conn: &Connection, id_or_url: &str) -> Result<Option<LocalImportedDocRow>, DbError> {
    let row = conn
        .query_row(
            "SELECT id, doc_url, file_name, format, title, byte_size, created_at_ms, updated_at_ms,
                    blocks_json, plain_text
             FROM local_imported_docs WHERE id = ?1 OR doc_url = ?1",
            [id_or_url],
            |row| {
                Ok(LocalImportedDocRow {
                    meta: LocalImportedDocMeta {
                        id: row.get(0)?,
                        doc_url: row.get(1)?,
                        file_name: row.get(2)?,
                        format: row.get(3)?,
                        title: row.get(4)?,
                        byte_size: row.get(5)?,
                        created_at_ms: row.get(6)?,
                        updated_at_ms: row.get(7)?,
                    },
                    blocks_json: row.get(8)?,
                    plain_text: row.get(9)?,
                })
            },
        )
        .optional()?;
    Ok(row)
}

/// Delete a local imported document and remove it from FTS5.
pub fn delete_local_doc(conn: &Connection, id: &str) -> Result<bool, DbError> {
    let changed = conn.execute("DELETE FROM local_imported_docs WHERE id = ?1", [id])?;
    if changed > 0 {
        let _ = delete_search_doc(conn, &format!("local_doc:{id}"));
    }
    Ok(changed > 0)
}
