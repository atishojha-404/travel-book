import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { doneSummary, formatTimeLeft, overallPercent, throttled, timeLeft, type OpenProgress } from '../../src/core/progress'

const p = (o: Partial<OpenProgress>): OpenProgress => ({ phase: 'reading', done: 0, total: 0, phaseStartedAt: 0, failures: 0, ...o })

describe('overallPercent', () => {
  test('listing with unknown total is indeterminate', () => expect(overallPercent(p({ phase: 'listing', total: null }))).toBeNull())
  test('reading 50/100 is 5 + 7.5', () => expect(overallPercent(p({ done: 50, total: 100 }))).toBe(12.5))
  test('comparing photos keeps to where reading begins', () => expect([overallPercent(p({ phase: 'comparing', done: 90, total: 100 })), overallPercent(p({ done: 0, total: 100 }))]).toEqual([5, 5]))
  test('an empty finished phase counts as complete', () => expect(overallPercent(p({ phase: 'thumbnails', done: 0, total: 0 }))).toBe(100))
  test('thumbnails start at the 20 already earned by listing and reading', () => {
    expect(overallPercent(p({ phase: 'thumbnails', done: 0, total: 100 }))).toBe(20)
    expect(overallPercent(p({ phase: 'thumbnails', done: 50, total: 100 }))).toBe(60)
    expect(overallPercent(p({ phase: 'thumbnails', done: 100, total: 100 }))).toBe(100)
    expect(overallPercent(p({ phase: 'thumbnails', done: 7, total: null }))).toBe(20)
  })
  test('more done than total never passes the end of the phase', () => expect(overallPercent(p({ phase: 'thumbnails', done: 120, total: 100 }))).toBe(100))
  test('done is 100', () => expect(overallPercent(p({ phase: 'done' }))).toBe(100))
})

describe('timeLeft', () => {
  test('null below 5 items', () => expect(timeLeft(p({ done: 4, total: 100, phaseStartedAt: 0 }), 10000)).toBeNull())
  test('null before 3 s elapsed', () => expect(timeLeft(p({ done: 10, total: 100, phaseStartedAt: 0 }), 2000)).toBeNull())
  test('null when total unknown', () => expect(timeLeft(p({ done: 10, total: null }), 10000)).toBeNull())
  test('5 items is enough, 4 is not', () => {
    expect(timeLeft(p({ done: 5, total: 105, phaseStartedAt: 0 }), 3000)).toBeCloseTo(60)
    expect(timeLeft(p({ done: 4, total: 105, phaseStartedAt: 0 }), 3000)).toBeNull()
  })
  test('3000 ms is enough, 2999 is not', () => {
    expect(timeLeft(p({ done: 10, total: 110, phaseStartedAt: 0 }), 3000)).not.toBeNull()
    expect(timeLeft(p({ done: 10, total: 110, phaseStartedAt: 0 }), 2999)).toBeNull()
  })
  test('is zero once everything is done', () => expect(timeLeft(p({ done: 10, total: 10, phaseStartedAt: 0 }), 5000)).toBe(0))
  test('uses the rate since the phase started', () => expect(timeLeft(p({ done: 10, total: 110, phaseStartedAt: 0 }), 10000)).toBe(100))
})

test('formatTimeLeft', () => {
  expect(formatTimeLeft(0)).toBe('less than a minute')
  expect(formatTimeLeft(30)).toBe('less than a minute')
  expect(formatTimeLeft(59)).toBe('less than a minute')
  expect(formatTimeLeft(60)).toBe('about 1 min')
  expect(formatTimeLeft(89)).toBe('about 1 min')
  expect(formatTimeLeft(90)).toBe('about 2 min')
  expect(formatTimeLeft(3600)).toBe('about 60 min')
  expect(formatTimeLeft(75)).toBe('about 1 min')
  expect(formatTimeLeft(250)).toBe('about 4 min')
})

describe('throttled', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1000) })
  afterEach(() => vi.useRealTimers())

  test('three pushes in the window deliver the first, then the last after ms', () => {
    const got: number[] = []
    const t = throttled<number>((v) => got.push(v), 100)
    t.push(1); t.push(2); t.push(3)
    expect(got).toEqual([1])
    vi.advanceTimersByTime(100)
    expect(got).toEqual([1, 3])
  })

  test('a second window delivers its first push at once, then the latest after ms', () => {
    const got: number[] = []
    const t = throttled<number>((v) => got.push(v), 100)
    t.push(1)
    vi.advanceTimersByTime(100)
    t.push(2) // the window has passed: delivered straight away
    expect(got).toEqual([1, 2])
    t.push(3); t.push(4)
    expect(got).toEqual([1, 2])
    vi.advanceTimersByTime(100)
    expect(got).toEqual([1, 2, 4])
  })

  test('flush delivers the pending value at once', () => {
    const got: number[] = []
    const t = throttled<number>((v) => got.push(v), 100)
    t.push(1); t.push(2)
    t.flush()
    expect(got).toEqual([1, 2])
    vi.advanceTimersByTime(500)
    expect(got).toEqual([1, 2])
  })
})

test('doneSummary pins the finished status text', () => {
  expect(doneSummary(8, 0)).toBe('8 files read')
  expect(doneSummary(1, 0)).toBe('1 file read')
  expect(doneSummary(8, 2)).toBe('8 files, 2 could not be read')
  expect(doneSummary(1021, 0)).toBe('1,021 files read')
})
