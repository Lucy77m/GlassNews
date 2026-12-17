import type { DatabaseSync } from 'node:sqlite'
import type {
  ArticleBlock,
  ArticleContentSource,
  ArticleDocument,
} from '../../src/contracts/backend'
import type { DbRow } from './database'

/**
 * 正文缓存持久化：article_cache 读写与 sources.article_cached 标记维护。
 */

export function documentFromCacheRow(row: DbRow): ArticleDocument {
  return {
    urlHash: String(row.url_hash),
    url: String(row.url),
    status: String(row.status) as ArticleDocument['status'],
    contentSource: row.content_source
      ? (String(row.content_source) as ArticleContentSource)
      : undefined,
    title: String(row.title),
    byline: row.byline ? String(row.byline) : undefined,
    siteName: row.site_name ? String(row.site_name) : undefined,
    publishedAt: row.published_at ? String(row.published_at) : undefined,
    blocks: JSON.parse(String(row.blocks_json)) as ArticleBlock[],
    plainText: String(row.plain_text),
    fallbackExcerpt: row.excerpt ? String(row.excerpt) : undefined,
    error: row.error_message ? String(row.error_message) : undefined,
    fetchedAt: String(row.fetched_at),
  }
}

export function saveArticleCache(database: DatabaseSync, doc: ArticleDocument): void {
  database
    .prepare(
      `INSERT INTO article_cache
        (url_hash, url, title, byline, site_name, published_at, blocks_json, plain_text, excerpt, status, content_source, error_message, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(url_hash) DO UPDATE SET
         url = excluded.url,
         title = excluded.title,
         byline = excluded.byline,
         site_name = excluded.site_name,
         published_at = excluded.published_at,
         blocks_json = excluded.blocks_json,
         plain_text = excluded.plain_text,
         excerpt = excluded.excerpt,
         status = excluded.status,
         content_source = excluded.content_source,
         error_message = excluded.error_message,
         refresh_error = NULL, fetched_at = excluded.fetched_at`,
    )
    .run(
      doc.urlHash,
      doc.url,
      doc.title,
      doc.byline ?? null,
      doc.siteName ?? null,
      doc.publishedAt ?? null,
      JSON.stringify(doc.blocks),
      doc.plainText,
      doc.fallbackExcerpt ?? null,
      doc.status,
      doc.contentSource ?? null,
      doc.error ?? null,
      doc.fetchedAt,
    )

  if (doc.status === 'ok') {
    database.prepare('UPDATE sources SET article_cached = 1 WHERE url = ?').run(doc.url)
  }
}

