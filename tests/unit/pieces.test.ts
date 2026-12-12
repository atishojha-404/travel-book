import { describe, expect, it } from 'vitest'
import { shortDate } from '../../src/core/dates'
import { newBook, PIECE_KINDS, type Book, type Page } from '../../src/core/model'
import { MOOD, newPiece, PIECE_FIELDS, PIECE_LABEL, PIECE_SIZE, WEATHER } from '../../src/core/pieces'
import { STYLES } from '../../src/core/styles'

const book = (over: Partial<Book> = {}): Book => ({ ...newBook('Goa 2024', 'Atish'), dateRange: ['2024-11-02', '2024-11-04'], ...over })
const page = (over: Partial<Page> = {}): Page => ({ id: 'p', kind: 'content', background: 'plain', elements: [], ...over })
const centre = { x: 50, y: 60 }

describe('newPiece', () => {
  it('boarding pass on day 2 uses that day\'s date and the author', () => {
    const el = newPiece('boarding', book(), page({ day: 2 }), centre)
    expect(el.fields.date).toBe(shortDate('2024-11-03'))
    expect(el.fields.name).toBe('Atish')
    expect(el.fields).toMatchObject({ from: 'KTM', to: 'PKR', flight: 'YT 671', seat: '12A' })
  })
  it('day arithmetic rolls over month ends', () => {
    expect(newPiece('ticket', book({ dateRange: ['2024-11-29', '2024-12-03'] }), page({ day: 4 }), centre).fields.date).toBe(shortDate('2024-12-02'))
  })
  it('a page that is not a day page uses the first date; no trip dates leave it empty (absent)', () => {
    expect(newPiece('ticket', book(), page(), centre).fields.date).toBe(shortDate('2024-11-02'))
    expect('date' in newPiece('ticket', book({ dateRange: null }), page({ day: 2 }), centre).fields).toBe(false)
  })
  it('is centred, at the default size, unrotated, with the accent', () => {
    for (const kind of PIECE_KINDS) {
      const el = newPiece(kind, book({ theme: 'vintage' }), page(), centre)
      const { w, h } = PIECE_SIZE[kind]
      expect(el.box).toEqual({ x: centre.x - w / 2, y: centre.y - h / 2, w, h })
      expect(el.rotation).toBe(0)
      expect(el.color).toBe(STYLES.vintage.stamp[0])
      expect(el.type).toBe('piece')
    }
  })
  it('fields only hold keys of the kind, and no empty values', () => {
    for (const kind of PIECE_KINDS) {
      const el = newPiece(kind, book({ title: '', author: '', dateRange: null }), page(), centre)
      const keys = PIECE_FIELDS[kind].map((f) => f.key)
      for (const [k, v] of Object.entries(el.fields)) { expect(keys).toContain(k); expect(v).not.toBe('') }
    }
  })
  it('postcard and tag use the title; day card has weather and mood only', () => {
    expect(newPiece('postcard', book(), page(), centre).fields).toEqual({ place: 'Goa 2024', message: 'Wish you were here!', to: 'Everyone at home' })
    expect(newPiece('tag', book(), page(), centre).fields).toEqual({ name: 'Atish', from: 'Home', to: 'Goa 2024' })
    const day = newPiece('day', book(), page(), centre)
    expect(day.fields).toEqual({ weather: 'sunny', mood: 'happy' })
    expect('place' in day.fields).toBe(false)
  })
  it('gives unique ids', () => {
    expect(newPiece('day', book(), page(), centre).id).not.toBe(newPiece('day', book(), page(), centre).id)
  })
})

describe('piece constants', () => {
  it('labels, weather and mood', () => {
    expect(PIECE_KINDS.map((k) => PIECE_LABEL[k])).toEqual(['Ticket', 'Boarding pass', 'Postcard', 'Luggage tag', 'Day details'])
    expect(WEATHER.map((w) => w.twemoji)).toEqual(['2600', '26c5', '2601', '1f327', '2744', '1f32c'])
    expect(MOOD.map((m) => m.id)).toEqual(['happy', 'loved', 'tired', 'party', 'exhausted', 'thoughtful'])
  })
})
