use rusqlite::{params, Connection};

use crate::error::DbError;

/// Document to index for FTS5 search.
#[derive(Debug, Clone, PartialEq)]
pub struct SearchDoc {
    pub doc_id: String,
    pub kind: String,
    pub entity_id: String,
    pub title: String,
    pub body: String,
    pub tags: String,
    pub translation_text: String,
    pub platform: Option<String>,
    pub source_label: Option<String>,
    pub url: Option<String>,
    pub published_at_ms: Option<i64>,
    pub updated_at_ms: i64,
}

/// Search hit joined from FTS5 and `search_index_docs`.
#[derive(Debug, Clone, PartialEq)]
pub struct SearchHit {
    pub doc_id: String,
    pub kind: String,
    pub entity_id: String,
    pub title: String,
    pub body: String,
    pub url: Option<String>,
    pub published_at_ms: Option<i64>,
}

/// Rich search hit including platform, source label, and updated timestamp.
#[derive(Debug, Clone, PartialEq)]
pub struct SearchHitDetail {
    pub doc_id: String,
    pub kind: String,
    pub entity_id: String,
    pub title: String,
    pub body: String,
    pub platform: Option<String>,
    pub source_label: Option<String>,
    pub url: Option<String>,
    pub published_at_ms: Option<i64>,
    pub updated_at_ms: i64,
    pub mode: &'static str,
}

fn upsert_search_doc_inner(conn: &Connection, doc: &SearchDoc) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO search_index_docs (
            doc_id, kind, entity_id, title, body, tags, translation_text,
            platform, source_label, url, published_at_ms, updated_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
        ON CONFLICT(doc_id) DO UPDATE SET
            kind = excluded.kind,
            entity_id = excluded.entity_id,
            title = excluded.title,
            body = excluded.body,
            tags = excluded.tags,
            translation_text = excluded.translation_text,
            platform = excluded.platform,
            source_label = excluded.source_label,
            url = excluded.url,
            published_at_ms = excluded.published_at_ms,
            updated_at_ms = excluded.updated_at_ms",
        params![
            doc.doc_id,
            doc.kind,
            doc.entity_id,
            doc.title,
            doc.body,
            doc.tags,
            doc.translation_text,
            doc.platform,
            doc.source_label,
            doc.url,
            doc.published_at_ms,
            doc.updated_at_ms,
        ],
    )?;
    conn.execute(
        "DELETE FROM search_index_fts WHERE doc_id = ?1",
        [&doc.doc_id],
    )?;
    conn.execute(
        "INSERT INTO search_index_fts (doc_id, title, body, tags) VALUES (?1, ?2, ?3, ?4)",
        params![doc.doc_id, doc.title, doc.body, doc.tags],
    )?;
    Ok(())
}

/// Insert or replace a search document and keep `search_index_fts` in sync.
pub fn upsert_search_doc(conn: &Connection, doc: &SearchDoc) -> Result<(), DbError> {
    if conn.is_autocommit() {
        let tx = conn.unchecked_transaction()?;
        upsert_search_doc_inner(&tx, doc)?;
        tx.commit()?;
    } else {
        upsert_search_doc_inner(conn, doc)?;
    }
    Ok(())
}

/// Remove a search document and its FTS row; returns whether it existed.
pub fn delete_search_doc(conn: &Connection, doc_id: &str) -> Result<bool, DbError> {
    if conn.is_autocommit() {
        let tx = conn.unchecked_transaction()?;
        tx.execute("DELETE FROM search_index_fts WHERE doc_id = ?1", [doc_id])?;
        let changed = tx.execute("DELETE FROM search_index_docs WHERE doc_id = ?1", [doc_id])?;
        tx.commit()?;
        Ok(changed > 0)
    } else {
        conn.execute("DELETE FROM search_index_fts WHERE doc_id = ?1", [doc_id])?;
        let changed = conn.execute("DELETE FROM search_index_docs WHERE doc_id = ?1", [doc_id])?;
        Ok(changed > 0)
    }
}

fn escape_like(query: &str) -> String {
    let mut escaped = String::with_capacity(query.len() + 8);
    for ch in query.chars() {
        match ch {
            '%' | '_' | '\\' => {
                escaped.push('\\');
                escaped.push(ch);
            }
            _ => escaped.push(ch),
        }
    }
    escaped
}

fn quote_fts_term(term: &str) -> String {
    let mut quoted = String::with_capacity(term.len() + 2);
    quoted.push('"');
    for ch in term.chars() {
        if ch == '"' {
            quoted.push('"');
        }
        quoted.push(ch);
    }
    quoted.push('"');
    quoted
}

fn map_hit(row: &rusqlite::Row<'_>) -> Result<SearchHit, rusqlite::Error> {
    Ok(SearchHit {
        doc_id: row.get(0)?,
        kind: row.get(1)?,
        entity_id: row.get(2)?,
        title: row.get(3)?,
        body: row.get(4)?,
        url: row.get(5)?,
        published_at_ms: row.get(6)?,
    })
}

/// Search indexed documents.
///
/// Queries whose every whitespace term has at least 3 characters use the FTS5
/// trigram index (each term is quoted, so user input can never inject FTS5
/// syntax); shorter terms fall back to escaped `LIKE` predicates AND-ed across
/// terms so 2-character queries such as "AI" or "芯片" still work.
pub fn search_library(
    conn: &Connection,
    query: &str,
    limit: usize,
) -> Result<Vec<SearchHit>, DbError> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let limit = i64::try_from(limit).unwrap_or(i64::MAX);
    let terms: Vec<&str> = trimmed
        .split_whitespace()
        .filter(|term| !term.is_empty())
        .collect();
    if terms.is_empty() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();

    if terms.iter().all(|term| term.chars().count() >= 3) {
        let match_expr = terms
            .iter()
            .map(|term| quote_fts_term(term))
            .collect::<Vec<_>>()
            .join(" AND ");
        let mut stmt = conn.prepare(
            "SELECT d.doc_id, d.kind, d.entity_id, d.title, d.body, d.url, d.published_at_ms
             FROM search_index_fts
             JOIN search_index_docs d ON d.doc_id = search_index_fts.doc_id
             WHERE search_index_fts MATCH ?1
             ORDER BY rank
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![match_expr, limit], map_hit)?;
        for row in rows {
            out.push(row?);
        }
        return Ok(out);
    }

    let mut values: Vec<rusqlite::types::Value> = Vec::with_capacity(terms.len() + 1);
    let mut clauses = Vec::with_capacity(terms.len());
    for (index, term) in terms.iter().enumerate() {
        let placeholder = index + 1;
        clauses.push(format!(
            "(title LIKE ?{placeholder} ESCAPE '\\' OR body LIKE ?{placeholder} ESCAPE '\\' OR tags LIKE ?{placeholder} ESCAPE '\\')"
        ));
        values.push(rusqlite::types::Value::Text(format!(
            "%{}%",
            escape_like(term)
        )));
    }
    values.push(rusqlite::types::Value::Integer(limit));
    let sql = format!(
        "SELECT doc_id, kind, entity_id, title, body, url, published_at_ms
         FROM search_index_docs
         WHERE {}
         ORDER BY updated_at_ms DESC
         LIMIT ?{}",
        clauses.join(" AND "),
        terms.len() + 1
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(values.iter()), map_hit)?;
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

fn map_hit_detail(
    mode: &'static str,
) -> impl Fn(&rusqlite::Row<'_>) -> Result<SearchHitDetail, rusqlite::Error> {
    move |row| {
        Ok(SearchHitDetail {
            doc_id: row.get(0)?,
            kind: row.get(1)?,
            entity_id: row.get(2)?,
            title: row.get(3)?,
            body: row.get(4)?,
            platform: row.get(5)?,
            source_label: row.get(6)?,
            url: row.get(7)?,
            published_at_ms: row.get(8)?,
            updated_at_ms: row.get(9)?,
            mode,
        })
    }
}

/// Search indexed documents with optional kind/platform/since filters and rich metadata.
pub fn search_library_detailed(
    conn: &Connection,
    query: &str,
    kind_filter: Option<&str>,
    platform_filter: Option<&str>,
    since_ms: Option<i64>,
    limit: usize,
) -> Result<(Vec<SearchHitDetail>, &'static str), DbError> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok((Vec::new(), "empty"));
    }
    let limit = i64::try_from(limit).unwrap_or(i64::MAX);
    let terms: Vec<&str> = trimmed
        .split_whitespace()
        .filter(|term| !term.is_empty())
        .collect();
    if terms.is_empty() {
        return Ok((Vec::new(), "empty"));
    }

    let mut out = Vec::new();
    let mut extra_clauses: Vec<String> = Vec::new();
    let mut values: Vec<rusqlite::types::Value> = Vec::new();

    if terms.iter().all(|term| term.chars().count() >= 3) {
        let match_expr = terms
            .iter()
            .map(|term| quote_fts_term(term))
            .collect::<Vec<_>>()
            .join(" AND ");
        values.push(rusqlite::types::Value::Text(match_expr));
        extra_clauses.push("search_index_fts MATCH ?1".to_string());

        if let Some(k) = kind_filter.map(str::trim).filter(|s| !s.is_empty()) {
            values.push(rusqlite::types::Value::Text(k.to_string()));
            extra_clauses.push(format!("d.kind = ?{}", values.len()));
        }
        if let Some(p) = platform_filter.map(str::trim).filter(|s| !s.is_empty()) {
            values.push(rusqlite::types::Value::Text(p.to_string()));
            extra_clauses.push(format!("d.platform = ?{}", values.len()));
        }
        if let Some(since) = since_ms {
            values.push(rusqlite::types::Value::Integer(since));
            extra_clauses.push(format!(
                "COALESCE(d.published_at_ms, d.updated_at_ms) >= ?{}",
                values.len()
            ));
        }
        values.push(rusqlite::types::Value::Integer(limit));
        let limit_idx = values.len();

        let sql = format!(
            "SELECT d.doc_id, d.kind, d.entity_id, d.title, d.body, d.platform, d.source_label,
                    d.url, d.published_at_ms, d.updated_at_ms
             FROM search_index_fts
             JOIN search_index_docs d ON d.doc_id = search_index_fts.doc_id
             WHERE {}
             ORDER BY rank
             LIMIT ?{limit_idx}",
            extra_clauses.join(" AND ")
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(
            rusqlite::params_from_iter(values.iter()),
            map_hit_detail("fts5"),
        )?;
        for row in rows {
            out.push(row?);
        }
        return Ok((out, "fts5"));
    }

    for term in &terms {
        values.push(rusqlite::types::Value::Text(format!(
            "%{}%",
            escape_like(term)
        )));
        let idx = values.len();
        extra_clauses.push(format!(
            "(title LIKE ?{idx} ESCAPE '\\' OR body LIKE ?{idx} ESCAPE '\\' OR tags LIKE ?{idx} ESCAPE '\\')"
        ));
    }
    if let Some(k) = kind_filter.map(str::trim).filter(|s| !s.is_empty()) {
        values.push(rusqlite::types::Value::Text(k.to_string()));
        extra_clauses.push(format!("kind = ?{}", values.len()));
    }
    if let Some(p) = platform_filter.map(str::trim).filter(|s| !s.is_empty()) {
        values.push(rusqlite::types::Value::Text(p.to_string()));
        extra_clauses.push(format!("platform = ?{}", values.len()));
    }
    if let Some(since) = since_ms {
        values.push(rusqlite::types::Value::Integer(since));
        extra_clauses.push(format!(
            "COALESCE(published_at_ms, updated_at_ms) >= ?{}",
            values.len()
        ));
    }
    values.push(rusqlite::types::Value::Integer(limit));
    let limit_idx = values.len();

    let sql = format!(
        "SELECT doc_id, kind, entity_id, title, body, platform, source_label,
                url, published_at_ms, updated_at_ms
         FROM search_index_docs
         WHERE {}
         ORDER BY updated_at_ms DESC
         LIMIT ?{limit_idx}",
        extra_clauses.join(" AND ")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(
        rusqlite::params_from_iter(values.iter()),
        map_hit_detail("like"),
    )?;
    for row in rows {
        out.push(row?);
    }
    Ok((out, "like"))
}

/// Count total indexed documents in `search_index_docs`.
pub fn count_search_docs(conn: &Connection) -> Result<i64, DbError> {
    let count = conn.query_row("SELECT count(*) FROM search_index_docs", [], |row| {
        row.get(0)
    })?;
    Ok(count)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::conn::GlassNewsDb;

    fn doc(id: &str, title: &str, body: &str) -> SearchDoc {
        SearchDoc {
            doc_id: id.to_string(),
            kind: "source".to_string(),
            entity_id: format!("entity-{id}"),
            title: title.to_string(),
            body: body.to_string(),
            tags: "科技 AI".to_string(),
            translation_text: String::new(),
            platform: Some("cls".to_string()),
            source_label: Some("财联社".to_string()),
            url: Some(format!("https://example.com/{id}")),
            published_at_ms: Some(1_764_000_000_000),
            updated_at_ms: 1_765_000_000_000,
        }
    }

    #[test]
    fn upserts_searches_and_deletes_fts_documents() {
        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("db.sqlite")).unwrap();

        upsert_search_doc(
            db.conn(),
            &doc("d1", "国产 AI 芯片发布新进展", "模型推理性能显著提升，产业链持续关注"),
        )
        .unwrap();
        upsert_search_doc(
            db.conn(),
            &doc("d2", "央行发布季度报告", "流动性保持合理充裕，市场预期稳定"),
        )
        .unwrap();

        let hits = search_library(db.conn(), "芯片", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].doc_id, "d1");

        // Short 2-char query falls back to LIKE.
        let hits_short = search_library(db.conn(), "AI", 10).unwrap();
        assert!(hits_short.iter().any(|hit| hit.doc_id == "d1"));

        // Multi-term quoted FTS query.
        let hits_multi = search_library(db.conn(), "推理 性能", 10).unwrap();
        assert_eq!(hits_multi.len(), 1);

        // FTS5 syntax characters in user input must not cause an error.
        let malformed = search_library(db.conn(), "\" OR 1=1 --", 10);
        assert!(malformed.is_ok());

        // Upsert replaces existing FTS row (no duplicate hits).
        upsert_search_doc(db.conn(), &doc("d1", "完全不同的标题内容", "新的正文内容")).unwrap();
        let hits_new = search_library(db.conn(), "完全不同", 10).unwrap();
        assert_eq!(hits_new.len(), 1);
        assert_eq!(hits_new[0].doc_id, "d1");

        assert!(delete_search_doc(db.conn(), "d1").unwrap());
        assert!(!delete_search_doc(db.conn(), "d1").unwrap());
        assert!(search_library(db.conn(), "完全不同", 10).unwrap().is_empty());
    }
}
