import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { formatTimeLeft, overallPercent, throttled, timeLeft, type OpenProgress } from '../../src/core/progress'

const p = (o: Partial<OpenProgress>): OpenProgress => ({ phase: 'reading', done: 0, total: 0, phaseStartedAt: 0, failures: 0, ...o })

describe('overallPercent', () => {
  test('listing with unknown total is indeterminate', () => expect(overallPercent(p({ phase: 'listing', total: null }))).toBeNull())
  test('reading 50/100 is 5 + 7.5', () => expect(overallPercent(p({ done: 50, total: 100 }))).toBe(12.5))
  test('an empty finished phase counts as complete', () => expect(overallPercent(p({ phase: 'thumbnails', done: 0, total: 0 }))).toBe(100))
  test('done is 100', () => expect(overallPercent(p({ phase: 'done' }))).toBe(100))
})

describe('timeLeft', () => {
  test('null below 5 items', () => expect(timeLeft(p({ done: 4, total: 100, phaseStartedAt: 0 }), 10000)).toBeNull())
  test('null before 3 s elapsed', () => expect(timeLeft(p({ done: 10, total: 100, phaseStartedAt: 0 }), 2000)).toBeNull())
  test('null when total unknown', () => expect(timeLeft(p({ done: 10, total: null }), 10000)).toBeNull())
  test('uses the rate since the phase started', () => expect(timeLeft(p({ done: 10, total: 110, phaseStartedAt: 0 }), 10000)).toBe(100))
})

test('formatTimeLeft', () => {
  expect(formatTimeLeft(30)).toBe('less than a minute')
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
