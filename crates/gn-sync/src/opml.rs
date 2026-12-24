//! OPML 2.0 nested folder tree parser and exporter (`feed_groups` + `feeds`).

use std::collections::HashMap;

use gn_db::repo::feeds_sync::{
    assign_feed_to_group, list_feed_group_members, list_feed_groups, list_feeds, upsert_feed,
    upsert_feed_group,
};
use gn_domain::parse_public_url_syntax;
use quick_xml::events::{BytesDecl, BytesEnd, BytesStart, Event};
use quick_xml::{Reader, Writer};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpmlFeedNode {
    pub kind: String,
    pub title: String,
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub html_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpmlFolderNode {
    pub kind: String,
    pub title: String,
    pub children: Vec<OpmlTreeNode>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum OpmlTreeNode {
    Folder(OpmlFolderNode),
    Feed(OpmlFeedNode),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpmlParseTreeResult {
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date_created: Option<String>,
    pub folders: Vec<OpmlFolderNode>,
    pub feeds: Vec<OpmlFeedNode>,
    pub total_feeds: usize,
    pub skipped: usize,
}

fn attr_value(e: &BytesStart<'_>, names: &[&str]) -> Option<String> {
    for attr in e.attributes().flatten() {
        let key: &str = attr.key.as_ref();
        if names.iter().any(|n| key.eq_ignore_ascii_case(n)) {
            if let Ok(val) = attr.normalized_value(quick_xml::XmlVersion::default()) {
                let s = val.trim().to_string();
                if !s.is_empty() {
                    return Some(s);
                }
            }
        }
    }
    None
}

/// Parse an OPML 2.0 XML document into a nested folder + feed tree.
///
/// Rejects non-public/unsafe URLs (`javascript:`, `file:`, loopback, private IPs).
pub fn parse_opml_tree(xml: &str) -> Result<OpmlParseTreeResult, String> {
    if xml.len() > 5 * 1024 * 1024 {
        return Err("OPML_TOO_LARGE".to_string());
    }
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);

    let mut title = "GlassNews Subscriptions".to_string();
    let mut in_title = false;
    let mut in_body = false;
    let mut stack: Vec<OpmlFolderNode> = Vec::new();
    let mut root_folders: Vec<OpmlFolderNode> = Vec::new();
    let mut root_feeds: Vec<OpmlFeedNode> = Vec::new();
    let mut total_feeds = 0_usize;
    let mut skipped = 0_usize;

    let push_feed = |feed: OpmlFeedNode,
                         stack: &mut [OpmlFolderNode],
                         root_feeds: &mut Vec<OpmlFeedNode>| {
        if let Some(parent) = stack.last_mut() {
            parent.children.push(OpmlTreeNode::Feed(feed));
        } else {
            root_feeds.push(feed);
        }
    };

    loop {
        match reader.read_event() {
            Ok(Event::Start(ref e)) => {
                let name = e.name().as_ref().to_ascii_lowercase();
                if name == "title" && !in_body {
                    in_title = true;
                } else if name == "body" {
                    in_body = true;
                } else if name == "outline" && in_body {
                    let xml_url = attr_value(e, &["xmlUrl", "url"]);
                    let label = attr_value(e, &["title", "text"]).unwrap_or_default();
                    if let Some(url_raw) = xml_url {
                        if parse_public_url_syntax(&url_raw).is_ok() {
                            let feed = OpmlFeedNode {
                                kind: "feed".to_string(),
                                title: if label.is_empty() {
                                    url_raw.clone()
                                } else {
                                    label
                                },
                                url: url_raw,
                                html_url: attr_value(e, &["htmlUrl"]),
                                category: attr_value(e, &["category"]),
                                description: attr_value(e, &["description"]),
                            };
                            push_feed(feed, &mut stack, &mut root_feeds);
                            total_feeds += 1;
                            // Push a dummy marker so matching End event pops cleanly if self-nested.
                            stack.push(OpmlFolderNode {
                                kind: "__leaf__".to_string(),
                                title: String::new(),
                                children: Vec::new(),
                            });
                        } else {
                            skipped += 1;
                            stack.push(OpmlFolderNode {
                                kind: "__leaf__".to_string(),
                                title: String::new(),
                                children: Vec::new(),
                            });
                        }
                    } else {
                        let folder_title = if label.is_empty() {
                            "未命名分组".to_string()
                        } else {
                            label
                        };
                        stack.push(OpmlFolderNode {
                            kind: "folder".to_string(),
                            title: folder_title,
                            children: Vec::new(),
                        });
                    }
                }
            }
            Ok(Event::Empty(ref e)) => {
                let name = e.name().as_ref().to_ascii_lowercase();
                if name == "outline" && in_body {
                    if let Some(url_raw) = attr_value(e, &["xmlUrl", "url"]) {
                        if parse_public_url_syntax(&url_raw).is_ok() {
                            let label = attr_value(e, &["title", "text"]).unwrap_or_default();
                            let feed = OpmlFeedNode {
                                kind: "feed".to_string(),
                                title: if label.is_empty() {
                                    url_raw.clone()
                                } else {
                                    label
                                },
                                url: url_raw,
                                html_url: attr_value(e, &["htmlUrl"]),
                                category: attr_value(e, &["category"]),
                                description: attr_value(e, &["description"]),
                            };
                            push_feed(feed, &mut stack, &mut root_feeds);
                            total_feeds += 1;
                        } else {
                            skipped += 1;
                        }
                    }
                }
            }
            Ok(Event::Text(e)) if in_title => {
                let t = e.xml_content(quick_xml::XmlVersion::default());
                let clean = t.trim();
                if !clean.is_empty() {
                    title = clean.to_string();
                }
            }
            Ok(Event::End(ref e)) => {
                let name = e.name().as_ref().to_ascii_lowercase();
                if name == "title" {
                    in_title = false;
                } else if name == "body" {
                    in_body = false;
                } else if name == "outline" && in_body {
                    if let Some(popped) = stack.pop() {
                        if popped.kind == "folder" {
                            if let Some(parent) = stack.last_mut() {
                                parent.children.push(OpmlTreeNode::Folder(popped));
                            } else {
                                root_folders.push(popped);
                            }
                        }
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(err) => return Err(format!("OPML_PARSE_ERROR: {err}")),
            _ => {}
        }
    }

    Ok(OpmlParseTreeResult {
        title,
        date_created: None,
        folders: root_folders,
        feeds: root_feeds,
        total_feeds,
        skipped,
    })
}

fn import_folder_recursive(
    conn: &Connection,
    folder: &OpmlFolderNode,
    parent_id: Option<&str>,
    sort_order: i64,
    now_ms: i64,
    folder_count: &mut usize,
    feed_count: &mut usize,
) -> Result<(), String> {
    let group = upsert_feed_group(conn, None, &folder.title, parent_id, sort_order, "opml", now_ms)
        .map_err(|e| e.to_string())?;
    *folder_count += 1;
    for (idx, child) in folder.children.iter().enumerate() {
        match child {
            OpmlTreeNode::Folder(sub) => {
                import_folder_recursive(
                    conn,
                    sub,
                    Some(&group.id),
                    i64::try_from(idx).unwrap_or(0),
                    now_ms,
                    folder_count,
                    feed_count,
                )?;
            }
            OpmlTreeNode::Feed(feed) => {
                let row = upsert_feed(
                    conn,
                    &feed.url,
                    &feed.title,
                    feed.html_url.as_deref(),
                    "global",
                    feed.category.as_deref().unwrap_or("hot"),
                    true,
                    now_ms,
                )
                .map_err(|e| e.to_string())?;
                assign_feed_to_group(conn, &group.id, &row.id, &feed.title, now_ms)
                    .map_err(|e| e.to_string())?;
                *feed_count += 1;
            }
        }
    }
    Ok(())
}

/// Import an OPML 2.0 XML tree into `feeds`, `feed_groups`, and `feed_group_members`.
pub fn import_opml_tree_to_db(
    conn: &Connection,
    xml: &str,
    now_ms: i64,
) -> Result<(usize, usize), String> {
    let parsed = parse_opml_tree(xml)?;
    let mut folder_count = 0_usize;
    let mut feed_count = 0_usize;
    for (idx, folder) in parsed.folders.iter().enumerate() {
        import_folder_recursive(
            conn,
            folder,
            None,
            i64::try_from(idx).unwrap_or(0),
            now_ms,
            &mut folder_count,
            &mut feed_count,
        )?;
    }
    for feed in &parsed.feeds {
        let _ = upsert_feed(
            conn,
            &feed.url,
            &feed.title,
            feed.html_url.as_deref(),
            "global",
            feed.category.as_deref().unwrap_or("hot"),
            true,
            now_ms,
        )
        .map_err(|e| e.to_string())?;
        feed_count += 1;
    }
    Ok((feed_count, folder_count))
}

fn write_group_outline(
    writer: &mut Writer<Vec<u8>>,
    group_id: &str,
    groups_by_id: &HashMap<String, gn_db::repo::feeds_sync::FeedGroupRow>,
    children_map: &HashMap<Option<String>, Vec<String>>,
    members_map: &HashMap<String, Vec<gn_db::repo::feeds_sync::FeedGroupMemberRow>>,
) -> Result<(), String> {
    let Some(group) = groups_by_id.get(group_id) else {
        return Ok(());
    };
    let mut outline = BytesStart::new("outline");
    outline.push_attribute(("text", group.name.as_str()));
    outline.push_attribute(("title", group.name.as_str()));
    writer
        .write_event(Event::Start(outline))
        .map_err(|e| e.to_string())?;

    if let Some(sub_ids) = children_map.get(&Some(group_id.to_string())) {
        for sub_id in sub_ids {
            write_group_outline(writer, sub_id, groups_by_id, children_map, members_map)?;
        }
    }
    if let Some(members) = members_map.get(group_id) {
        for m in members {
            let mut f = BytesStart::new("outline");
            f.push_attribute(("type", "rss"));
            let title = if m.feed_title.is_empty() {
                m.feed_url.as_str()
            } else {
                m.feed_title.as_str()
            };
            f.push_attribute(("text", title));
            f.push_attribute(("title", title));
            f.push_attribute(("xmlUrl", m.feed_url.as_str()));
            writer
                .write_event(Event::Empty(f))
                .map_err(|e| e.to_string())?;
        }
    }

    writer
        .write_event(Event::End(BytesEnd::new("outline")))
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Export all `feed_groups` and `feeds` as a valid OPML 2.0 XML document.
pub fn export_opml_tree_from_db(conn: &Connection) -> Result<String, String> {
    let groups = list_feed_groups(conn).map_err(|e| e.to_string())?;
    let members = list_feed_group_members(conn).map_err(|e| e.to_string())?;
    let feeds = list_feeds(conn).map_err(|e| e.to_string())?;

    let mut groups_by_id = HashMap::new();
    let mut children_map: HashMap<Option<String>, Vec<String>> = HashMap::new();
    for g in groups {
        children_map
            .entry(g.parent_id.clone())
            .or_default()
            .push(g.id.clone());
        groups_by_id.insert(g.id.clone(), g);
    }

    let mut members_map: HashMap<String, Vec<gn_db::repo::feeds_sync::FeedGroupMemberRow>> =
        HashMap::new();
    let mut grouped_feed_ids = std::collections::HashSet::new();
    for m in members {
        grouped_feed_ids.insert(m.feed_id.clone());
        members_map.entry(m.group_id.clone()).or_default().push(m);
    }

    let mut writer = Writer::new_with_indent(Vec::new(), b' ', 2);
    writer
        .write_event(Event::Decl(BytesDecl::new("1.0", Some("UTF-8"), None)))
        .map_err(|e| e.to_string())?;

    let mut opml = BytesStart::new("opml");
    opml.push_attribute(("version", "2.0"));
    writer
        .write_event(Event::Start(opml))
        .map_err(|e| e.to_string())?;

    writer
        .write_event(Event::Start(BytesStart::new("head")))
        .map_err(|e| e.to_string())?;
    writer
        .write_event(Event::Start(BytesStart::new("title")))
        .map_err(|e| e.to_string())?;
    writer
        .write_event(Event::Text(quick_xml::events::BytesText::new(
            "GlassNews Subscriptions",
        )))
        .map_err(|e| e.to_string())?;
    writer
        .write_event(Event::End(BytesEnd::new("title")))
        .map_err(|e| e.to_string())?;
    writer
        .write_event(Event::End(BytesEnd::new("head")))
        .map_err(|e| e.to_string())?;

    writer
        .write_event(Event::Start(BytesStart::new("body")))
        .map_err(|e| e.to_string())?;

    if let Some(roots) = children_map.get(&None) {
        for gid in roots {
            write_group_outline(&mut writer, gid, &groups_by_id, &children_map, &members_map)?;
        }
    }
    for feed in feeds {
        if grouped_feed_ids.contains(&feed.id) {
            continue;
        }
        let mut f = BytesStart::new("outline");
        f.push_attribute(("type", "rss"));
        f.push_attribute(("text", feed.title.as_str()));
        f.push_attribute(("title", feed.title.as_str()));
        f.push_attribute(("xmlUrl", feed.url.as_str()));
        if let Some(ref html_url) = feed.site_url {
            f.push_attribute(("htmlUrl", html_url.as_str()));
        }
        writer
            .write_event(Event::Empty(f))
            .map_err(|e| e.to_string())?;
    }

    writer
        .write_event(Event::End(BytesEnd::new("body")))
        .map_err(|e| e.to_string())?;
    writer
        .write_event(Event::End(BytesEnd::new("opml")))
        .map_err(|e| e.to_string())?;

    String::from_utf8(writer.into_inner()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use gn_db::GlassNewsDb;

    #[test]
    fn parses_nested_opml_tree_and_roundtrips_through_db() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
        <opml version="2.0">
          <head><title>My Feeds</title></head>
          <body>
            <outline text="Tech" title="Tech">
              <outline text="Rust" title="Rust">
                <outline type="rss" text="Rust Blog" xmlUrl="https://blog.rust-lang.org/feed.xml" htmlUrl="https://blog.rust-lang.org"/>
              </outline>
              <outline type="rss" text="Bad Local" xmlUrl="http://127.0.0.1/evil.xml"/>
            </outline>
            <outline type="rss" text="Top Feed" xmlUrl="https://news.example.com/rss.xml"/>
          </body>
        </opml>"#;

        let parsed = parse_opml_tree(xml).unwrap();
        assert_eq!(parsed.title, "My Feeds");
        assert_eq!(parsed.total_feeds, 2);
        assert_eq!(parsed.skipped, 1);
        assert_eq!(parsed.folders.len(), 1);
        assert_eq!(parsed.feeds.len(), 1);

        let dir = tempfile::tempdir().unwrap();
        let db = GlassNewsDb::open_writer(dir.path().join("opml.db")).unwrap();
        let (feeds_imported, folders_imported) =
            import_opml_tree_to_db(db.conn(), xml, 1_797_757_200_000).unwrap();
        assert_eq!(feeds_imported, 2);
        assert_eq!(folders_imported, 2);

        let exported = export_opml_tree_from_db(db.conn()).unwrap();
        assert!(exported.contains("https://blog.rust-lang.org/feed.xml"));
        assert!(exported.contains("https://news.example.com/rss.xml"));
        assert!(!exported.contains("127.0.0.1"));
        let reparsed = parse_opml_tree(&exported).unwrap();
        assert_eq!(reparsed.total_feeds, 2);
    }
}
