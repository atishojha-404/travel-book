// Which tape on the front cover is the app's: it goes and moves with the cover photo, and one of the person's own never does.
import { describe, expect, it } from 'vitest'
import { moveElements, orderElements, removeElements } from '../../src/core/arrange'
import { copyElements, pasted, pasteElements } from '../../src/core/clipboard'
import { autoLayout } from '../../src/core/layout/autoLayout'
import { setCoverDesign } from '../../src/core/look'
import type { MediaItem } from '../../src/core/media'
import { newBook, type Book, type Element } from '../../src/core/model'
import { addElement, moveElement, removeElement, updateElement } from '../../src/core/ops'
import { fromJson, toJson } from '../../src/core/serialize'

const items: MediaItem[] = Array.from({ length: 8 }, (_, i) => ({
  id: `p${i}`, relPath: `p${i}.jpg`, size: 1, kind: 'jpg' as const, takenAt: `2024-11-0${5 + Math.floor(i / 4)}T1${i}:00:00`, camera: 'cam', orientation: 1, width: 4000, height: 3000,
}))
const kraft = (): Book => setCoverDesign('kraft', { items })(autoLayout({ ...newBook('Goa', 'Anita'), photos: items.map((i) => ({ id: i.id, relPath: i.relPath, size: 1, takenAt: i.takenAt })), picks: items.map((i) => i.id) }, items))
const cover = (b: Book) => b.pages.find((p) => p.kind === 'cover')!
const ids = (b: Book) => cover(b).elements.map((e) => e.id)
const tapes = (b: Book) => cover(b).elements.filter((e) => e.type === 'tape')
const hero = (b: Book) => cover(b).elements.find((e) => e.type === 'photo' && e.role === 'cover-hero')!
const to = (design: 'split' | 'cloth' | 'photo' | 'plain', b: Book) => setCoverDesign(design, { items })(b)
const st: Element = { id: 's', type: 'sticker', stickerId: 'tw:1f3d4', rotation: 0, box: { x: 60, y: 60, w: 90, h: 90 } }
/** With a sticker brought between the photo and its tape. */
function between(b0: Book): Book {
  let b = addElement(cover(b0).id, st)(b0)
  for (let i = 0; i < 9 && ids(b).indexOf('s') > ids(b).indexOf(tapes(b)[0].id); i++) b = orderElements(cover(b).id, ['s'], 'backward')(b)
  // Passing the tape and not the photo.
  expect(ids(b).indexOf('s')).toBe(ids(b).indexOf(hero(b).id) + 1)
  return b
}
const own = (b: Book, id = 'own'): Element => { const t = tapes(b)[0]; return { ...t, id, rotation: -6, box: { x: t.box.x + 4, y: t.box.y + 5, w: 36, h: 7 } } as Element }

/** The app's tape has gone with its photo, and is where a book nobody touched has it in another design with one. */
function follows(b: Book, why: string) {
  const id = tapes(b)[0].id
  expect(ids(to('split', b)), why).not.toContain(id)
  const there = tapes(to('cloth', b)), plain = tapes(to('cloth', kraft()))
  expect(there.map((e) => e.box), why).toEqual(plain.map((e) => e.box))
}

describe('the cover photo\'s tape', () => {
  it('goes and moves with a photo moved a little by hand, with something between the two', () => {
    const b = between(kraft()), page = cover(b).id
    follows(moveElements(page, [hero(b).id], 2, 3)(b), 'moved')
    follows(moveElement(page, hero(b).id, 2, 3)(b), 'moved by key')
    follows(updateElement(page, hero(b).id, { box: { ...hero(b).box, x: hero(b).box.x + 2, w: hero(b).box.w - 4 } })(b), 'dragged and resized')
    follows(updateElement(page, tapes(b)[0].id, { rotation: 9 })(b), 'its tape turned')
  })
  it('does so when the photo was moved first, and when the tape was brought to the front', () => {
    const b0 = kraft(), page = cover(b0).id, moved = moveElements(page, [hero(b0).id], 2, 3)(b0)
    follows(between(moved), 'then ordered')
    follows(orderElements(page, [tapes(moved)[0].id], 'front')(moved), 'tape in front')
  })
  it('does so after the book is saved and opened, and in a book reordered before the app noted it', () => {
    const b0 = between(kraft()), reopened = (b: Book) => fromJson(toJson(b))
    follows(reopened(moveElements(cover(b0).id, [hero(b0).id], 2, 3)(b0)), 'opened')
    const older = { ...b0, pages: b0.pages.map((p) => ({ ...p, elements: p.elements.map((e) => { const { tapeId: _t, ...rest } = e as Element & { tapeId?: string }; void _t; return rest as Element }) })) }
    follows(moveElements(cover(older).id, [hero(older).id], 2, 3)(reopened(older)), 'older')
  })
  it('does so when the photo or its tape was cut and put back', () => {
    const b0 = kraft(), page = cover(b0).id
    for (const e of [hero(b0), tapes(b0)[0]]) {
      const clip = copyElements(b0, page, [e.id], true)!, cut = removeElements(page, [e.id])(b0)
      const back = pasteElements(page, pasted(cut, clip, page) as Element[])(cut)
      expect(ids(back).at(-1)).toBe(e.id)
      follows(moveElements(page, [hero(back).id], 2, 3)(back), e.type)
    }
  })
  it('is not one the person put between the two, or on the photo after deleting the app\'s', () => {
    const b0 = kraft(), page = cover(b0).id, t = tapes(b0)[0].id
    let b = addElement(page, own(b0))(b0)
    while (ids(b).indexOf('own') > ids(b).indexOf(t)) b = orderElements(page, ['own'], 'backward')(b)
    for (const at of [b, moveElements(page, [hero(b).id], 2, 3)(b)]) {
      expect(ids(to('split', at))).toContain('own'); expect(ids(to('split', at))).not.toContain(t)
    }
    for (const gone of [removeElement(page, t)(b0), removeElements(page, [t])(b0)]) {
      let mine = addElement(page, own(b0))(gone)
      while (ids(mine).indexOf('own') > ids(mine).indexOf(hero(mine).id) + 1) mine = orderElements(page, ['own'], 'backward')(mine)
      for (const design of ['split', 'photo', 'plain', 'cloth'] as const) expect(tapes(to(design, mine)).find((e) => e.id === 'own')?.box, design).toEqual(own(b0).box)
    }
  })
  it('is not a copy of it, wherever that lies', () => {
    const b0 = between(kraft()), page = cover(b0).id, clip = copyElements(b0, page, [tapes(b0)[0].id])!
    const [copy] = pasted(b0, clip, page) as Element[], b = moveElements(page, [hero(b0).id], 2, 3)(pasteElements(page, [copy])(b0))
    expect(tapes(to('split', b)).map((e) => e.id)).toEqual([copy.id])
  })
  it('is the one made later, where an older copy of the app left a note of one that is gone', () => {
    const b0 = kraft(), page = cover(b0).id
    const stale = { ...b0, pages: b0.pages.map((p) => ({ ...p, elements: p.elements.map((e) => (e.id === hero(b0).id ? { ...e, tapeId: 'gone' } as Element : e)) })) }
    follows(moveElements(page, [hero(stale).id], 2, 3)(stale), 'moved')
  })
  it('is noted only where its place no longer tells it, and a damaged note is dropped', () => {
    const b = kraft(), page = cover(b).id
    expect(hero(moveElements(page, [hero(b).id], 2, 3)(b))).not.toHaveProperty('tapeId')
    const noted = between(b)
    expect(hero(noted)).toHaveProperty('tapeId', tapes(b)[0].id)
    expect(cover(to('split', noted)).elements.some((e) => 'tapeId' in e)).toBe(false)
    const clip = copyElements(noted, page, [hero(noted).id])!
    expect((pasted(noted, clip, page) as Element[])[0]).not.toHaveProperty('tapeId')
    const raw = JSON.parse(toJson(noted)) as { pages: { elements: Record<string, unknown>[] }[] }
    for (const e of raw.pages[0].elements) if ('tapeId' in e) e.tapeId = 7
    expect(hero(fromJson(JSON.stringify(raw)))).not.toHaveProperty('tapeId')
  })
})
