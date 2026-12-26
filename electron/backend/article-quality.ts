import type { ExtractedArticlePayload } from './article-blocks'

export type Candidate = ExtractedArticlePayload & {
  contentSource: 'custom_selector' | 'site_recipe' | 'readability' | 'json_ld' | 'state_json'
}
const priority = { custom_selector: 100, site_recipe: 55, readability: 0, json_ld: 10, state_json: 5 }

export function quality(candidate: Candidate, title: string, linkedChars: number) {
  const text = candidate.plainText.replace(/\s/g, '')
  const noise = /cookies?|隐私政策|同意并继续|人机验证|验证码|verifyyouarehuman|enablejavascript|acceptall|privacychoices/i.test(text)
  if (text.length < 30 || (noise && text.length < 320)) return -Infinity
  const paragraphs = candidate.blocks.filter(b => b.type === 'paragraph' && b.text.length >= 25).length
  const density = Math.min(1, linkedChars / text.length)
  const relevant = title && (text.includes(title.replace(/\s/g, '')) || candidate.title.includes(title))
  return Math.sqrt(text.length) * 8 + Math.min(80, paragraphs) * 6
    + priority[candidate.contentSource] + (relevant ? 20 : 0)
    - density * (300 + Math.sqrt(text.length) * 8) - (noise ? 140 : 0)
}
