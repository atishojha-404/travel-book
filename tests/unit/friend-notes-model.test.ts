import { describe, expect, it } from 'vitest'
import { newBook, type Book, type Element } from '../../src/core/model'
import { updateElement } from '../../src/core/ops'
import { fromJson, toJson } from '../../src/core/serialize'
import { STYLES, roleDefault } from '../../src/core/styles'

type TextEl = Extract<Element, { type: 'text' }>
const note = (extra: Partial<TextEl> = {}): TextEl => ({
  id: 'e1', type: 'text', box: { x: 10, y: 10, w: 50, h: 20 }, rotation: 0, text: 'Hi\n— Priya',
  font: 'caveat', sizePt: 14, color: '#222222', align: 'left', role: 'friend-note', noteBy: 'm1', ...extra,
})
const bookWith = (el: Element): Book => {
  const b = newBook('T', 'A')
  return { ...b, pages: [{ id: 'p1', kind: 'content', background: 'lined', elements: [el], day: 1 }] }
}
const textOf = (b: Book): TextEl => b.pages[0].elements[0] as TextEl

describe('friends notes model', () => {
  it('round-trips both roles and noteBy', () => {
    const b = bookWith(note())
    const heading = { ...note({ id: 'e2', role: 'friends-heading' }), noteBy: undefined } as TextEl
    delete heading.noteBy
    b.pages[0].elements.push(heading)
    const back = fromJson(toJson(b))
    expect(back.pages[0].elements[0]).toMatchObject({ role: 'friend-note', noteBy: 'm1' })
    expect(back.pages[0].elements[1]).toMatchObject({ role: 'friends-heading' })
    expect('noteBy' in back.pages[0].elements[1]).toBe(false)
  })
  it('drops a non-string noteBy on load', () => {
    const raw = JSON.parse(toJson(bookWith(note())))
    raw.pages[0].elements[0].noteBy = 7
    const el = textOf(fromJson(JSON.stringify(raw)))
    expect(el.role).toBe('friend-note')
    expect('noteBy' in el).toBe(false)
  })
  it('gives friend-note the body font and friends-heading the heading font', () => {
    expect(roleDefault('diary', 'kraft', 'friend-note', 'inside').font).toBe(STYLES.diary.bodyFont)
    expect(roleDefault('diary', 'kraft', 'friends-heading', 'inside').font).toBe(STYLES.diary.headingFont)
  })
  it('makes a note the owner\'s when its text is edited', () => {
    const next = updateElement('p1', 'e1', { text: 'Changed' })(bookWith(note()))
    expect('noteBy' in textOf(next)).toBe(false)
    expect(textOf(next).text).toBe('Changed')
  })
  it('keeps noteBy when only the box or colour changes', () => {
    const b = bookWith(note())
    expect(textOf(updateElement('p1', 'e1', { box: { x: 0, y: 0, w: 5, h: 5 } })(b)).noteBy).toBe('m1')
    expect(textOf(updateElement('p1', 'e1', { color: '#ffffff' })(b)).noteBy).toBe('m1')
  })
})
