export function isSingleHotboard(rows: readonly { platform: string; articleCached?: boolean; sourceLabel?: string }[]) {
  const row = rows[0]
  return rows.length === 1 && !row.articleCached &&
    (/^(weibo|douyin|baidu|toutiao|tieba|googletrends)$/.test(row.platform) || /^Google Trends/.test(row.sourceLabel ?? ''))
}

export function editorialWeight(rows: Parameters<typeof isSingleHotboard>[0], prefer = false) {
  return isSingleHotboard(rows) ? (prefer ? 0.52 : 0.78) : 1
}
