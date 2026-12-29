import { describe, expect, test } from 'vitest'
import { applyCrew, defaultFaceCrop, faceSquare, setBookInfo, setCopyNameOnCover } from '../../src/core/crew'
import { autoLayout } from '../../src/core/layout/autoLayout'
import type { MediaItem } from '../../src/core/media'
import { formatOffset, parseOffset } from '../../src/core/media'
import { newBook, type Book, type CrewMember, type Element } from '../../src/core/model'
import { History, setCameraOffset } from '../../src/core/ops'

const items: MediaItem[] = Array.from({ length: 6 }, (_, i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-0${5 + Math.floor(i / 3)}T1${i}:00:00`,
  camera: 'cam', orientation: 1, width: 4000, height: 3000,
}))
function built(crew: CrewMember[] = [], author = 'Anita'): Book {
  const b = { ...newBook('Goa', author), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: items.map((i) => i.id), crew }
  return autoLayout(b, items)
}
const m = (id: string, name: string, extra: Partial<CrewMember> = {}): CrewMember => ({ id, name, ...extra })
const texts = (els: Element[]) => els.filter((e): e is Extract<Element, { type: 'text' }> => e.type === 'text')
const kind = (b: Book, k: string) => b.pages.find((p) => p.kind === k)!

describe('applyCrew', () => {
  test('updates the crew page and keeps the other pages and page ids untouched', () => {
    const b = built()
    const next = applyCrew([m('1', 'Asha'), m('2', 'सुमन')])(b)
    expect(next.crew.map((c) => c.name)).toEqual(['Asha', 'सुमन'])
    expect(texts(kind(next, 'crew').elements).filter((e) => e.role === 'crew-name').map((e) => e.text)).toEqual(['Asha', 'सुमन'])
    expect(kind(next, 'crew').id).toBe(kind(b, 'crew').id)
    expect(next.pages.length).toBe(b.pages.length)
    // The back changes too: its untouched blurb now names the crew.
    for (let i = 0; i < b.pages.length; i++) if (b.pages[i].kind !== 'crew' && b.pages[i].kind !== 'back') expect(next.pages[i]).toBe(b.pages[i])
    expect(texts(kind(next, 'back').elements).find((e) => e.role === 'back-blurb')!.text).toContain('Two friends, one trip.')
  })

  test('keeps elements the user added to the crew page; regenerated ones are replaced, not duplicated', () => {
    const b0 = built([m('1', 'Asha')])
    const sticker: Element = { id: 'mine', type: 'sticker', stickerId: 'tw:1f3d4', rotation: 0, box: { x: 5, y: 5, w: 20, h: 20 } }
    const crewId = kind(b0, 'crew').id
    const b = { ...b0, pages: b0.pages.map((p) => (p.id === crewId ? { ...p, elements: [...p.elements, sticker] } : p)) }
    const next = applyCrew([m('1', 'Asha'), m('2', 'Ben')])(b)
    const els = kind(next, 'crew').elements
    expect(els.find((e) => e.id === 'mine')).toBe(sticker)
    expect(texts(els).filter((e) => e.role === 'crew-name').length).toBe(2)
    expect(texts(els).filter((e) => e.role === 'title').length).toBe(1)
    expect(els.filter((e) => e.type === 'stamp').length).toBe(1)
  })

  test('a note edit changes the crew but not the crew page (no churn on every keystroke)', () => {
    const b = built([m('1', 'Asha')])
    const next = applyCrew([m('1', 'Asha', { note: 'Thanks for Goa' })])(b)
    expect(next.crew[0].note).toBe('Thanks for Goa')
    expect(next.pages).toBe(b.pages)
  })

  test('face and crop changes show on the crew page', () => {
    const b = built([m('1', 'Asha')])
    const next = applyCrew([m('1', 'Asha', { facePhotoId: 'p2', faceCrop: { x: 0.1, y: 0, w: 0.75, h: 1 } })])(b)
    const face = kind(next, 'crew').elements.find((e) => e.type === 'photo' && e.role === 'crew-face')
    expect(face).toMatchObject({ photoId: 'p2', crop: { x: 0.1, y: 0, w: 0.75, h: 1 } })
  })

  test('works before the book is built (no pages): only the crew is set', () => {
    const b = newBook('T', 'A')
    expect(applyCrew([m('1', 'Asha')])(b)).toEqual({ ...b, crew: [m('1', 'Asha')] })
  })

  test('is one undo step and never re-runs autoLayout (other page elements keep their ids)', () => {
    const h = new History(built())
    const before = h.current
    h.apply(applyCrew([m('1', 'Asha')]))
    expect(h.current.pages.filter((p) => p.kind === 'content')).toEqual(before.pages.filter((p) => p.kind === 'content'))
    h.undo()
    expect(h.current).toBe(before)
  })

  test('17 people: all stay in the crew, the crew page shows 16', () => {
    const crew = Array.from({ length: 17 }, (_, i) => m(`${i}`, `P${i}`))
    const next = applyCrew(crew)(built())
    expect(next.crew.length).toBe(17)
    expect(texts(kind(next, 'crew').elements).filter((e) => e.role === 'crew-name').length).toBe(16)
  })
})

describe('setBookInfo', () => {
  test('title updates the cover title; author regenerates the dedication signature', () => {
    const b = built()
    const next = setBookInfo({ title: 'Goa 2025', author: 'Ravi' })(b)
    expect(next.title).toBe('Goa 2025')
    expect(texts(kind(next, 'cover').elements).find((e) => e.role === 'title')?.text).toBe('Goa 2025')
    expect(texts(kind(next, 'dedication').elements).find((e) => e.role === 'dedication-signature')?.text).toBe('— Ravi')
    expect(kind(next, 'dedication').id).toBe(kind(b, 'dedication').id)
  })
  test('clearing the author removes the signature', () => {
    const next = setBookInfo({ author: '' })(built())
    expect(texts(kind(next, 'dedication').elements).some((e) => e.role === 'dedication-signature')).toBe(false)
  })
  test('same values return the same book (no-op, nothing to undo)', () => {
    const b = built()
    expect(setBookInfo({ title: 'Goa', author: 'Anita' })(b)).toBe(b)
  })
})

describe('face crop', () => {
  test('default is the centred square of the shorter side', () => {
    expect(defaultFaceCrop(4000, 3000)).toEqual({ x: 0.125, y: 0, w: 0.75, h: 1 })
    const p = defaultFaceCrop(3000, 4000)
    expect(p.x).toBe(0); expect(p.w).toBe(1); expect(p.y).toBeCloseTo(0.125); expect(p.h).toBeCloseTo(0.75)
    expect(defaultFaceCrop(0, 0)).toEqual({ x: 0, y: 0, w: 1, h: 1 })
  })
  test('faceSquare is square in pixels, scales with size and is clamped inside the image', () => {
    const c = faceSquare(4000, 3000, 0.5, 0.5, 0.5)
    expect(c.w * 4000).toBeCloseTo(c.h * 3000)
    expect(c.h).toBeCloseTo(0.5)
    const edge = faceSquare(4000, 3000, 0, 1, 0.5)
    expect(edge.x).toBe(0); expect(edge.y + edge.h).toBeCloseTo(1)
    const big = faceSquare(4000, 3000, 0.5, 0.5, 5)
    expect(big.h).toBeCloseTo(1)
  })
})

describe('camera offsets', () => {
  test('parse and format +-h:mm', () => {
    expect(parseOffset('+1:30')).toBe(90)
    expect(parseOffset('-0:45')).toBe(-45)
    expect(parseOffset('2')).toBe(120)
    expect(parseOffset('')).toBe(0)
    expect(parseOffset('abc')).toBeNull()
    expect(parseOffset('1:75')).toBeNull()
    expect(parseOffset('+26304:00')).toBe(26304 * 60)
    expect(parseOffset('-192:30')).toBe(-(192 * 60 + 30))
    expect(parseOffset(formatOffset(-26304 * 60 - 5))).toBe(-26304 * 60 - 5)
    expect(parseOffset('1234567')).toBeNull()
    expect(formatOffset(90)).toBe('+1:30')
    expect(formatOffset(-45)).toBe('-0:45')
    expect(formatOffset(0)).toBe('+0:00')
  })
  test('setCameraOffset stores minutes, zero removes the entry', () => {
    const b = setCameraOffset('cam', 90)(newBook('T', 'A'))
    expect(b.cameraOffsetsMin).toEqual({ cam: 90 })
    expect(setCameraOffset('cam', 0)(b).cameraOffsetsMin).toEqual({})
  })
})

describe('personal copies', () => {
  test('setting a cover photo changes the crew but not the crew page', () => {
    const b = built([m('1', 'Asha')])
    const next = applyCrew([m('1', 'Asha', { coverPhotoId: 'p1' })])(b)
    expect(next.pages).toBe(b.pages)
    expect(next.crew[0].coverPhotoId).toBe('p1')
  })

  test('setCopyNameOnCover: off writes false, on removes the field, same value returns the same book', () => {
    const b = built()
    expect(setCopyNameOnCover(true)(b)).toBe(b)
    const off = setCopyNameOnCover(false)(b)
    expect(off.copyNameOnCover).toBe(false)
    expect(setCopyNameOnCover(false)(off)).toBe(off)
    const on = setCopyNameOnCover(true)(off)
    expect('copyNameOnCover' in on).toBe(false)
  })
})
