import { topicSummary } from './topic-summary'
import { decodeDisplayEntities } from '@/lib/editorial-display'

const IGNORED = /[\p{P}\p{Z}\p{S}\s]/u
const LEADING_MARKS = /^[\p{P}\p{Z}\p{S}\s]+/u
/** Board names, uploader names and heat figures that some sources store in place of a summary. */
const SOURCE_NOTE = /^(?:up主|作者|来源)|(?:热搜|热点|热榜|步行街|热度|播放|浏览|评论|阅读|点赞)|^[\d.,\s]+[万亿kwm+]*$/iu
const NOTE_LENGTH = 24

/** Cuts the headline off the front, whatever brackets or marks the source put around it. */
function afterHeadline(text: string, headline: string): string {
  const title = [...headline.normalize('NFKC').toLowerCase()].filter((char) => !IGNORED.test(char))
  let matched = 0
  let offset = 0
  for (const char of text) {
    if (matched === title.length) break
    offset += char.length
    for (const part of char.normalize('NFKC').toLowerCase()) {
      if (IGNORED.test(part)) continue
      if (part !== title[matched]) return text
      matched++
    }
  }
  return matched === title.length ? text.slice(offset).replace(LEADING_MARKS, '') : text
}

/** Chinese says a full sentence in about 20 characters; spaced scripts need about twice that. */
function isSentence(text: string): boolean {
  const dense = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0
  return dense >= 10 ? text.length >= 20 : text.length >= 40
}

/** The lead story's summary exactly as stored, or null. Nothing is written to fill the gap. */
export function frontPageDeck(headline: string, summary?: string | null): string | null {
  const parts = decodeDisplayEntities(summary ?? '').split(' · ')
  while (parts.length && parts[0].length <= NOTE_LENGTH && SOURCE_NOTE.test(parts[0].trim())) parts.shift()
  const rest = afterHeadline(parts.join(' · ').trim(), decodeDisplayEntities(headline)).trim()
  return isSentence(rest) ? topicSummary(headline, rest) : null
}
