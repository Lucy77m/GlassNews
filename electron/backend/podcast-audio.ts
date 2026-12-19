import type { DatabaseSync } from 'node:sqlite'
import {
  parseItunesDuration,
  validatePodcastAudio,
  type PodcastAudioCandidate,
  type PodcastAudioValidated,
} from '../../src/core/podcast-audio-pure'

export {
  parseItunesDuration,
  validatePodcastAudio,
  type PodcastAudioCandidate,
  type PodcastAudioValidated,
}

export function applySourceAudioColumns(
  db: DatabaseSync,
  sourceId: string,
  audio: PodcastAudioValidated | null,
): void {
  if (!audio) return
  try {
    db.prepare(
      'UPDATE sources SET audio_url = ?, audio_mime = ?, audio_duration_sec = ? WHERE id = ?',
    ).run(audio.audioUrl, audio.audioMime, audio.audioDurationSec, sourceId)
  } catch {
    // 兼容未迁移到 v20 的最小测试库
  }
}
