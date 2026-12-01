import { describe, expect, it } from 'vitest'

import { applyKeepRanges, applySceneSplits, keepRangesWithout } from './autoEdit'
import type { TimelineProject } from './types'

/** 10s interview at timeline 2s, a music bed after it, and two auto captions. */
function project(): TimelineProject {
  return {
    version: 1,
    meta: { id: 'p', name: 'p', updatedAt: '', duration: 20, fps: 30, width: 1920, height: 1080 },
    timeline: {
      tracks: [
        { id: 'track-video', name: 'Video', kind: 'video' },
        { id: 'track-subtitle', name: 'Subtitle', kind: 'subtitle' },
      ],
      clips: [
        { id: 'v', trackId: 'track-video', type: 'video', start: 2, duration: 10, asset: 'a' },
        { id: 'after', trackId: 'track-video', type: 'image', start: 12, duration: 3, asset: 'img' },
        { id: 'autocap-v-1', trackId: 'track-subtitle', type: 'subtitle', start: 2.5, duration: 1, text: '첫 말' },
        { id: 'autocap-v-2', trackId: 'track-subtitle', type: 'subtitle', start: 5, duration: 1, text: '잘린 말' },
        { id: 'autocap-v-3', trackId: 'track-subtitle', type: 'subtitle', start: 9, duration: 1.5, text: '끝 말' },
      ],
    },
    assets: [],
  }
}

const byId = (p: TimelineProject, id: string) => p.timeline.clips.find((clip) => clip.id === id)

describe('applyKeepRanges (silence cut)', () => {
  it('packs the kept ranges, ripples later clips and moves captions with their words', () => {
    // Keep media 0–2 and 6–10: 2s + 4s kept, 4s of silence removed.
    const result = applyKeepRanges(project(), 'v', [
      { start: 0, end: 2 },
      { start: 6, end: 10 },
    ])
    expect(result.pieces).toBe(2)
    expect(result.removedSeconds).toBe(4)
    expect(byId(result.project, 'v')).toMatchObject({ start: 2, duration: 2, sourceStart: 0 })
    expect(byId(result.project, 'v_cut2')).toMatchObject({ start: 4, duration: 4, sourceStart: 6 })
    expect(byId(result.project, 'after')?.start).toBe(8)
    // Caption at media 0.5 stays; media 3 was cut away; media 7 → timeline 4 + 1 = 5.
    expect(byId(result.project, 'autocap-v-1')).toMatchObject({ start: 2.5, duration: 1 })
    expect(byId(result.project, 'autocap-v-2')).toBeUndefined()
    expect(byId(result.project, 'autocap-v-3')).toMatchObject({ start: 5, duration: 1.5 })
  })

  it('respects an existing in-point and speed', () => {
    const base = project()
    base.timeline.clips[0] = { ...base.timeline.clips[0], sourceStart: 4, speed: 2, duration: 3 }
    // Visible media: 4–10. Keep 5–7 → 1 timeline second at 2x.
    const result = applyKeepRanges(base, 'v', [
      { start: 0, end: 2 },
      { start: 5, end: 7 },
    ])
    expect(byId(result.project, 'v')).toMatchObject({ start: 2, duration: 1, sourceStart: 5 })
    expect(result.removedSeconds).toBe(2)
  })

  it('refuses to cut everything', () => {
    expect(() => applyKeepRanges(project(), 'v', [{ start: 30, end: 31 }])).toThrow('남길 구간')
  })
})

describe('applySceneSplits', () => {
  it('splits at shot changes inside the clip without removing time', () => {
    const result = applySceneSplits(project(), 'v', [
      { start: 0, end: 3 },
      { start: 3, end: 7.5 },
      { start: 7.5, end: 12 },
    ])
    expect(result.pieces).toBe(3)
    const pieces = result.project.timeline.clips.filter((clip) => clip.trackId === 'track-video' && clip.type === 'video')
    expect(pieces.map((clip) => [clip.id, clip.start, clip.duration, clip.sourceStart])).toEqual([
      ['v', 2, 3, 0],
      ['v_scene2', 5, 4.5, 3],
      ['v_scene3', 9.5, 2.5, 7.5],
    ])
    expect(byId(result.project, 'after')?.start).toBe(12)
  })
})

describe('repeated auto edits', () => {
  it('never creates duplicate clip ids when the same clip is cut twice', () => {
    const once = applySceneSplits(project(), 'v', [
      { start: 0, end: 3 },
      { start: 3, end: 10 },
    ]).project
    const twice = applySceneSplits(once, 'v', [
      { start: 0, end: 1 },
      { start: 1, end: 3 },
    ]).project
    const cut = applyKeepRanges(twice, 'v', [
      { start: 0, end: 0.4 },
      { start: 0.6, end: 1 },
    ]).project
    const again = applyKeepRanges(cut, 'v', [
      { start: 0, end: 0.1 },
      { start: 0.2, end: 0.4 },
    ]).project
    for (const result of [twice, again]) {
      const ids = result.timeline.clips.map((clip) => clip.id)
      expect(new Set(ids).size).toBe(ids.length)
    }
  })
})

describe('silence cut ripples every track', () => {
  function multiTrack(): TimelineProject {
    const base = project()
    base.timeline.tracks.push({ id: 'track-music', name: 'Music', kind: 'music' }, { id: 'track-images', name: 'Images', kind: 'image' })
    base.timeline.clips.push(
      // Second mic recorded with the video: must be cut at the same moments.
      { id: 'mic', trackId: 'track-music', type: 'audio', start: 2, duration: 10, asset: 'm' },
      // Logo that starts inside the removed stretch: moves to the gap start and shrinks.
      { id: 'logo', trackId: 'track-images', type: 'image', start: 5, duration: 5, asset: 'l' },
      // Manual caption fully inside the removed stretch: disappears with it.
      { id: 'manual', trackId: 'track-subtitle', type: 'subtitle', start: 6, duration: 1, text: '잘림' },
      { id: 'locked', trackId: 'track-images', type: 'image', start: 13, duration: 1, asset: 'l', locked: true },
    )
    return base
  }

  it('cuts other media in sync, shifts the rest, drops what was fully removed, keeps locked clips', () => {
    // Keep media 0–2 and 6–10 → timeline 4–8 removed.
    const result = applyKeepRanges(multiTrack(), 'v', [
      { start: 0, end: 2 },
      { start: 6, end: 10 },
    ]).project
    const mic = result.timeline.clips.filter((clip) => clip.id.startsWith('mic')).sort((a, b) => a.start - b.start)
    expect(mic.map((clip) => [clip.start, clip.duration, clip.sourceStart ?? 0])).toEqual([
      [2, 2, 0],
      [4, 4, 6],
    ])
    expect(byId(result, 'logo')).toMatchObject({ start: 4, duration: 2 })
    expect(byId(result, 'manual')).toBeUndefined()
    expect(byId(result, 'locked')).toMatchObject({ start: 13, duration: 1 })
    const ids = result.timeline.clips.map((clip) => clip.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('turns word/filler cuts into keep ranges', () => {
    expect(keepRangesWithout([{ start: 1, end: 1.5 }, { start: 3, end: 3.2 }], 5, 0)).toEqual([
      { start: 0, end: 1 },
      { start: 1.5, end: 3 },
      { start: 3.2, end: 5 },
    ])
    expect(keepRangesWithout([], 2)).toEqual([{ start: 0, end: 2 }])
  })
})
