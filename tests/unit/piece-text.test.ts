import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { fitSlot, type PieceFonts } from '../../src/core/pieceText'
import type { Part } from '../../src/core/pieces'
import { mmToPt } from '../../src/core/units'

const buf = (path: string) => { const b = readFileSync(path); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
const fonts: PieceFonts = {
  caveat: buf('public/fonts/Caveat-VariableFont_wght.ttf'),
  kalam: buf('public/fonts/Kalam-Regular.ttf'),
}
type Slot = Extract<Part, { shape: 'slot' }>
const slot = (over: Partial<Slot> = {}): Slot =>
  ({ shape: 'slot', box: { x: 0, y: 0, w: 40, h: 12 }, text: 'Pokhara', font: 'caveat', sizeMm: 5, maxLines: 2, align: 'left', color: '#000', ...over })

describe('fitSlot', () => {
  test('a short place fits at 100% on one line', () => {
    const f = fitSlot(slot(), fonts)!
    expect(f.lines).toHaveLength(1)
    expect(f.sizePt).toBeCloseTo(mmToPt(5), 6)
    expect(f.lines[0].d).not.toBe('')
  })

  test('a 300-character place is cut with an ellipsis inside the slot', () => {
    const s = slot({ text: 'Kathmandu '.repeat(30).trim() })
    const f = fitSlot(s, fonts)!
    expect(f.lines.length).toBeLessThanOrEqual(2)
    expect(f.sizePt).toBeCloseTo(mmToPt(5) * 0.7, 6)
    const last = f.lines[f.lines.length - 1]
    expect(last.width).toBeLessThanOrEqual(mmToPt(40) + 1e-6)
    expect(f.lines.length * f.lineHeightPt).toBeLessThanOrEqual(mmToPt(12) + 1e-6)
  })

  test('the cut line really ends in an ellipsis', () => {
    const plain = fitSlot(slot({ text: 'Kathmandu '.repeat(30).trim() }), fonts)!
    const ell = fitSlot(slot({ text: 'Kathmandu '.repeat(30).trim() + '…' }), fonts)!
    expect(plain.lines[1].d).toBe(ell.lines[1].d)
  })

  test('a 2-line slot only tall enough for one line at 70% gives 1 line ending in an ellipsis', () => {
    const s = slot({ box: { x: 0, y: 0, w: 40, h: 5 }, text: 'Kathmandu '.repeat(30).trim() })
    const f = fitSlot(s, fonts)!
    expect(f.lines).toHaveLength(1)
    expect(f.lines[0].width).toBeLessThanOrEqual(mmToPt(40) + 1e-6)
    expect(f.lines[0].d).not.toBe('')
  })

  test('a single word wider than the slot is ellipsized when maxLines is 1', () => {
    const f = fitSlot(slot({ maxLines: 1, text: 'Supercalifragilisticexpialidocious'.repeat(3) }), fonts)!
    expect(f.lines).toHaveLength(1)
    expect(f.lines[0].width).toBeLessThanOrEqual(mmToPt(40) + 1e-6)
  })

  test('the message wraps to at most 4 lines', () => {
    const f = fitSlot(slot({ box: { x: 0, y: 0, w: 60, h: 24 }, maxLines: 4, text: 'Having a wonderful time, the mountains are beautiful and the tea is hot. Wish you were here with us!' }), fonts)!
    expect(f.lines.length).toBeGreaterThan(1)
    expect(f.lines.length).toBeLessThanOrEqual(4)
  })

  test('Devanagari draws through the Kalam fallback', () => {
    const f = fitSlot(slot({ text: 'पोखरा' }), fonts)!
    expect(f.lines[0].d).not.toBe('')
  })

  test('lines are vertically centred in the box', () => {
    const f = fitSlot(slot(), fonts)!
    expect(f.top).toBeCloseTo((12 - (f.lines.length * f.lineHeightPt) / mmToPt(1)) / 2, 6)
  })

  test('missing font gives null', () => {
    expect(fitSlot(slot({ font: 'nunito' }), fonts)).toBeNull()
  })

  test('empty text gives no lines', () => {
    expect(fitSlot(slot({ text: '' }), fonts)!.lines).toEqual([])
  })

  test('deterministic', () => {
    const s = slot({ text: 'Kathmandu '.repeat(30).trim() })
    expect(fitSlot(s, fonts)).toEqual(fitSlot(s, fonts))
  })
})
