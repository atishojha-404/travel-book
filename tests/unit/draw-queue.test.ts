// @vitest-environment happy-dom
// Drawing a few per frame: everything comes, whatever is thrown.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DrawQueue, TRIES } from '../../src/ui/drawQueue'

let frames: FrameRequestCallback[] = [], now = 0
/** One frame, `ms` after the one before. */
const frame = (ms = 16) => { now += ms; const all = frames; frames = []; all.forEach((f) => f(now)) }
beforeEach(() => {
  frames = []; now = 0
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('DrawQueue', () => {
  it('draws the nearest first, never many in a frame, and then rests', () => {
    const q = new DrawQueue(), drawn: number[] = [], perFrame: number[] = []
    q.middle = 50
    for (let i = 0; i < 100; i++) { const key = {}; q.add(key, { index: () => i, draw: () => { drawn.push(i); q.done(key) } }) }
    for (let k = 0; k < 60 && frames.length; k++) { const was = drawn.length; frame(); perFrame.push(drawn.length - was) }
    expect(drawn[0]).toBe(50)
    expect(new Set(drawn).size).toBe(100)
    expect(Math.max(...perFrame)).toBeLessThanOrEqual(12)
    expect(frames).toHaveLength(0)
  })
  it('fewer while frames are slow', () => {
    const q = new DrawQueue(); let drawn = 0
    for (let i = 0; i < 100; i++) { const key = {}; q.add(key, { index: () => i, draw: () => { drawn++; q.done(key) } }) }
    for (let k = 0; k < 6; k++) frame(80)
    const was = drawn; frame(80)
    expect(drawn - was).toBe(1)
  })
  it('one that throws stops no other, and is tried again until it comes', () => {
    const q = new DrawQueue(), drawn = new Set<number>(); let bad = 0
    for (let i = 0; i < 80; i++) { const key = {}; q.add(key, { index: () => i, draw: () => { if (i % 7 === 0 && bad++ < 20) throw new Error('no'); drawn.add(i); q.done(key) } }) }
    for (let k = 0; k < 400 && frames.length; k++) frame()
    expect(drawn.size).toBe(80)
  })
  it('one asked for that never came is asked for again, and given up in the end', () => {
    const q = new DrawQueue(); let asked = 0
    q.add({}, { index: () => 0, draw: () => { asked++ } })
    for (let k = 0; k < 1000 && frames.length; k++) frame()
    expect(asked).toBe(TRIES)
    expect(frames).toHaveLength(0)
  })
  it('one that is gone is not drawn', () => {
    const q = new DrawQueue(), key = {}, draw = vi.fn()
    q.add(key, { index: () => 0, draw }); q.done(key); frame()
    expect(draw).not.toHaveBeenCalled()
  })
})
