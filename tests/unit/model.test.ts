import { expect, test } from 'vitest'
import { newBook, uid } from '../../src/core/model'

test('newBook defaults', () =>
  expect(newBook('T', 'A')).toMatchObject({
    version: 1, theme: 'diary', bleed: 3, safe: 5, gutterSafe: 15, trim: { preset: '8in' },
  }))
test('newBook starts empty with title and author', () =>
  expect(newBook('Trip', 'Me')).toMatchObject({
    title: 'Trip', author: 'Me', dateRange: null, photos: [], picks: [], crew: [], pages: [],
    cameraOffsetsMin: {}, userStickers: [],
  }))
test('uid is unique and non-empty', () => {
  const ids = new Set(Array.from({ length: 100 }, uid))
  expect(ids.size).toBe(100)
  expect([...ids].every((i) => i.length > 0)).toBe(true)
})
