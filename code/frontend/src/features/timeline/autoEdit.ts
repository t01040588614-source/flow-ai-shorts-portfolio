import { clipSourceStart, clipSpeed } from './clipPlayback'
import type { TimelineClip, TimelineProject } from './types'
import { editError } from './i18n/editErrors'

/** A range in the media file's own time (seconds). */
export type MediaRange = { start: number; end: number }

const MIN_PIECE_SECONDS = 0.05
const round = (value: number) => Math.round(value * 1000) / 1000

type Piece = { mediaStart: number; mediaEnd: number }

/** The part of the file this clip actually shows. */
function visibleWindow(clip: TimelineClip): Piece {
  const mediaStart = clipSourceStart(clip)
  return { mediaStart, mediaEnd: mediaStart + clip.duration * clipSpeed(clip) }
}

/** The first piece keeps the clip id; the rest get ids no other clip uses (cutting twice is fine). */
function clipPieces(project: TimelineProject, clip: TimelineClip, pieces: Piece[], idSuffix: string): TimelineClip[] {
  const speed = clipSpeed(clip)
  const used = new Set(project.timeline.clips.map((item) => item.id))
  let counter = 1
  const nextId = () => {
    let id = `${clip.id}${idSuffix}${++counter}`
    while (used.has(id)) {
      id = `${clip.id}${idSuffix}${++counter}`
    }
    used.add(id)
    return id
  }
  let cursor = clip.start
  return pieces.map((piece, index) => {
    const duration = round((piece.mediaEnd - piece.mediaStart) / speed)
    const next: TimelineClip = {
      ...clip,
      id: index === 0 ? clip.id : nextId(),
      start: round(cursor),
      duration,
      sourceStart: round(piece.mediaStart),
    }
    cursor += duration
    return next
  })
}

type Interval = { start: number; end: number }

const MEDIA_TYPES = new Set(['video', 'audio', 'narration', 'music', 'sfx'])

/** Timeline time after the removed intervals are closed up. */
function closeGaps(removed: Interval[]) {
  return (time: number): number => {
    let shift = 0
    for (const gap of removed) {
      if (time <= gap.start) {
        break
      }
      shift += Math.min(time, gap.end) - gap.start
    }
    return time - shift
  }
}

/** Parts of [start, end) that survive the removed intervals. */
function survivingParts(start: number, end: number, removed: Interval[]): Interval[] {
  const parts: Interval[] = []
  let cursor = start
  for (const gap of removed) {
    if (gap.end <= cursor || gap.start >= end) {
      continue
    }
    if (gap.start > cursor) {
      parts.push({ start: cursor, end: gap.start })
    }
    cursor = Math.max(cursor, gap.end)
  }
  if (cursor < end) {
    parts.push({ start: cursor, end })
  }
  return parts.filter((part) => part.end - part.start >= MIN_PIECE_SECONDS)
}

/**
 * Ripple every other clip through the removed timeline intervals. Audio/video clips are cut
 * at the same moments so they stay in sync; other clips (image, text, effect) move and shrink.
 * Locked clips are left exactly where they are.
 */
function rippleOtherClips(clips: TimelineClip[], removed: Interval[], used: Set<string>): TimelineClip[] {
  const shift = closeGaps(removed)
  const out: TimelineClip[] = []
  for (const item of clips) {
    if (item.locked) {
      out.push(item)
      continue
    }
    const end = item.start + item.duration
    const parts = survivingParts(item.start, end, removed)
    if (parts.length === 0) {
      continue
    }
    if (!MEDIA_TYPES.has(item.type)) {
      const newStart = shift(item.start)
      out.push({ ...item, start: round(newStart), duration: round(shift(end) - newStart) })
      continue
    }
    const speed = clipSpeed(item)
    parts.forEach((part, index) => {
      let id = item.id
      if (index > 0) {
        let n = 2
        while (used.has(`${item.id}_cut${n}`)) n += 1
        id = `${item.id}_cut${n}`
        used.add(id)
      }
      const piece: TimelineClip = { ...item, id, start: round(shift(part.start)), duration: round(part.end - part.start) }
      if (part.start > item.start) {
        piece.sourceStart = round(clipSourceStart(item) + (part.start - item.start) * speed)
      }
      out.push(piece)
    })
  }
  return out
}

/**
 * Silence cut: keep only `keep` ranges of the clip, packed back to back. Every other track
 * closes up by the same removed time (captions follow their words; see rippleOtherClips).
 */
export function applyKeepRanges(
  project: TimelineProject,
  clipId: string,
  keep: MediaRange[],
): { project: TimelineProject; pieces: number; removedSeconds: number } {
  const clip = project.timeline.clips.find((item) => item.id === clipId)
  if (!clip) {
    throw new Error(editError('trimNoClip'))
  }
  const window = visibleWindow(clip)
  const kept: Piece[] = keep
    .map((range) => ({
      mediaStart: Math.max(window.mediaStart, range.start),
      mediaEnd: Math.min(window.mediaEnd, range.end),
    }))
    .filter((piece) => piece.mediaEnd - piece.mediaStart >= MIN_PIECE_SECONDS)
    .sort((a, b) => a.mediaStart - b.mediaStart)
  if (kept.length === 0) {
    throw new Error(editError('nothingToKeep'))
  }

  // Removed parts of the clip, in the clip's original timeline time.
  const speed = clipSpeed(clip)
  const toTimeline = (media: number) => clip.start + (media - window.mediaStart) / speed
  const removed: Interval[] = []
  let cursor = window.mediaStart
  for (const piece of kept) {
    if (piece.mediaStart - cursor > 1e-6) {
      removed.push({ start: toTimeline(cursor), end: toTimeline(piece.mediaStart) })
    }
    cursor = Math.max(cursor, piece.mediaEnd)
  }
  if (window.mediaEnd - cursor > 1e-6) {
    removed.push({ start: toTimeline(cursor), end: toTimeline(window.mediaEnd) })
  }

  const pieces = clipPieces(project, clip, kept, '_cut')
  const used = new Set([...project.timeline.clips.map((item) => item.id), ...pieces.map((item) => item.id)])
  const others = rippleOtherClips(
    project.timeline.clips.filter((item) => item.id !== clipId),
    removed,
    used,
  )
  const removedSeconds = round(removed.reduce((sum, gap) => sum + gap.end - gap.start, 0))

  return {
    project: { ...project, timeline: { ...project.timeline, clips: [...others, ...pieces] } },
    pieces: pieces.length,
    removedSeconds,
  }
}

/** Keep ranges of a file of `duration` seconds with `cut` ranges taken out (word cuts, fillers). */
export function keepRangesWithout(cut: MediaRange[], duration: number, padding = 0.02): MediaRange[] {
  const sorted = [...cut].sort((a, b) => a.start - b.start)
  const keep: MediaRange[] = []
  let cursor = 0
  for (const range of sorted) {
    const start = Math.max(0, range.start + padding)
    const end = Math.min(duration, range.end - padding)
    if (end <= start) {
      continue
    }
    if (start > cursor) {
      keep.push({ start: cursor, end: start })
    }
    cursor = Math.max(cursor, end)
  }
  if (cursor < duration) {
    keep.push({ start: cursor, end: duration })
  }
  return keep
}

/** Parts present in both keep lists — e.g. not silent AND not a filler word. */
export function intersectRanges(a: MediaRange[], b: MediaRange[]): MediaRange[] {
  const left = [...a].sort((x, y) => x.start - y.start)
  const right = [...b].sort((x, y) => x.start - y.start)
  const out: MediaRange[] = []
  let i = 0
  let j = 0
  while (i < left.length && j < right.length) {
    const start = Math.max(left[i].start, right[j].start)
    const end = Math.min(left[i].end, right[j].end)
    if (end > start) {
      out.push({ start, end })
    }
    if (left[i].end < right[j].end) {
      i += 1
    } else {
      j += 1
    }
  }
  return out
}

/** Scene split: cut the clip at every shot change inside it. Nothing is removed. */
export function applySceneSplits(
  project: TimelineProject,
  clipId: string,
  scenes: MediaRange[],
): { project: TimelineProject; pieces: number } {
  const clip = project.timeline.clips.find((item) => item.id === clipId)
  if (!clip) {
    throw new Error(editError('trimNoClip'))
  }
  const window = visibleWindow(clip)
  const cuts = scenes
    .map((scene) => scene.start)
    .filter((time) => time > window.mediaStart + MIN_PIECE_SECONDS && time < window.mediaEnd - MIN_PIECE_SECONDS)
    .sort((a, b) => a - b)
  const bounds = [window.mediaStart, ...cuts, window.mediaEnd]
  const pieces = clipPieces(
    project,
    clip,
    bounds.slice(0, -1).map((mediaStart, index) => ({ mediaStart, mediaEnd: bounds[index + 1] })),
    '_scene',
  )
  const others = project.timeline.clips.filter((item) => item.id !== clipId)
  return {
    project: { ...project, timeline: { ...project.timeline, clips: [...others, ...pieces] } },
    pieces: pieces.length,
  }
}
