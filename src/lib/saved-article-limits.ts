/** Limits for what a reader adds to a saved article. Shared by the editor and every write. */
export const SAVED_NOTE_MAX = 2000
export const SAVED_TAG_MAX = 24
export const SAVED_TAGS_MAX = 12

/** Cuts without leaving half an emoji behind. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text
  const splitsPair = /[\uD800-\uDBFF]/.test(text[max - 1])
  return text.slice(0, splitsPair ? max - 1 : max)
}

export const limitSavedNote = (note: string): string => cut(note.trim(), SAVED_NOTE_MAX)

export const limitSavedTags = (tags: readonly string[]): string[] =>
  [...new Set(tags.map((tag) => cut(tag.trim(), SAVED_TAG_MAX)).filter(Boolean))].slice(0, SAVED_TAGS_MAX)

/** What became of an edit. Only `saved` has reached the disk. */
export type SavedMetaResult = 'saved' | 'failed' | 'read-only'
export type SaveSavedMeta = (url: string, patch: { tags?: string[]; note?: string }) => Promise<SavedMetaResult> | void
