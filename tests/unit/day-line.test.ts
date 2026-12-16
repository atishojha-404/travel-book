import { describe, expect, it } from 'vitest'
import { dayLine, highestAlt } from '../../src/core/dayLine'
import type { MediaItem } from '../../src/core/media'

describe('dayLine', () => {
  it('is the date alone without a notable altitude', () => {
    expect(dayLine('2026-10-14', null)).toBe('Wed 14 Oct 2026')
    expect(dayLine('2026-10-14', 999)).toBe('Wed 14 Oct 2026')
  })

  it('adds the altitude from 1,000 m, rounded to 10 and grouped', () => {
    expect(dayLine('2026-10-14', 4384)).toBe('Wed 14 Oct 2026 · up to 4,380 m')
    expect(dayLine('2026-10-14', 1000)).toBe('Wed 14 Oct 2026 · up to 1,000 m')
  })

  it('names the weekday from the calendar date', () => {
    expect(dayLine('2024-11-03', null)).toBe('Sun 3 Nov 2024')
    expect(dayLine('2024-02-29', null)).toBe('Thu 29 Feb 2024')
  })
})

describe('highestAlt', () => {
  it('is the largest altitude, or null when none has one', () => {
    expect(highestAlt([{ alt: 10 }, {}, { alt: 3440 }] as MediaItem[])).toBe(3440)
    expect(highestAlt([{}] as MediaItem[])).toBeNull()
    expect(highestAlt([])).toBeNull()
  })
})
