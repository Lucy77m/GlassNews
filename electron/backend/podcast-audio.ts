import type { DatabaseSync } from 'node:sqlite'
import { AUDIO_EXT_ALLOWLIST, AUDIO_MIME_ALLOWLIST } from '../../src/contracts/r21'
import { isSafePodcastAudioUrl } from './url-safety'

export interface PodcastAudioCandidate {
  url?: string
  mime?: string
  durationSec?: number
}

export interface PodcastAudioValidated {
  audioUrl: string
  audioMime: string
  audioDurationSec: number
}

const MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
}

/**
 * 播客音频附件白名单校验（R21）：
 * - 仅允许 `https://` 公网 URL（禁止私网、回环与本地协议）；
 * - 仅允许合法 `audio/*` MIME 或 `.mp3/.m4a/.ogg/.opus/.wav/.aac` 扩展名；
 * - 时长缺失或非法时记 0。
 */
export function validatePodcastAudio(candidate: PodcastAudioCandidate): PodcastAudioValidated | null {
  const rawUrl = String(candidate.url ?? '').trim()
  if (!rawUrl || !isSafePodcastAudioUrl(rawUrl)) return null
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return null
  }
  const ext = (parsed.pathname.match(/\.[a-z0-9]+$/i)?.[0] ?? '').toLowerCase()
  const rawMime = String(candidate.mime ?? '').split(';')[0].trim().toLowerCase()
  const mimeAllowed = rawMime.startsWith('audio/') && AUDIO_MIME_ALLOWLIST.includes(rawMime)
  const extAllowed = AUDIO_EXT_ALLOWLIST.includes(ext)
  if (!mimeAllowed && !extAllowed) return null
  const audioMime = mimeAllowed ? rawMime : (MIME_BY_EXT[ext] ?? 'audio/mpeg')
  const rawDuration = Number(candidate.durationSec)
  const audioDurationSec =
    Number.isFinite(rawDuration) && rawDuration > 0 ? Math.min(7 * 86_400, Math.round(rawDuration)) : 0
  return { audioUrl: parsed.toString(), audioMime, audioDurationSec }
}

export function parseItunesDuration(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Math.round(raw)
  const text = String(raw ?? '').trim()
  if (!text) return 0
  if (/^\d+(\.\d+)?$/.test(text)) return Math.round(Number(text))
  const parts = text.split(':').map((p) => Number(p))
  if (parts.length >= 2 && parts.length <= 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    return Math.round(parts.reduce((acc, part) => acc * 60 + part, 0))
  }
  return 0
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
